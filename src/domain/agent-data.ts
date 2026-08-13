// 标准审阅数据到业务模型的纯计算运行时。

export type DataCell = string | number | null | undefined;
export type DataRecord = Record<string, DataCell>;

export interface StandardDataTable {
  tableId?: string;
  businessTableId?: string;
  records: DataRecord[];
  [key: string]: unknown;
}

export interface StandardDataset {
  target: string;
  files: unknown[];
  tables: StandardDataTable[];
  [key: string]: unknown;
}

export interface AgentDataBuildOptions {
  today?: string | number | Date;
}

export interface ForecastEvent {
  id: string;
  date: string;
  category: 'operating' | 'investing' | 'financing';
  type: string;
  name: string;
  amount: number;
  source: string;
  priority?: string;
}

interface RepaymentModelRow {
  id: string;
  date: string;
  type: string;
  principal: number;
  interest: number;
  other: number;
  total: number;
  source: string;
  status: string;
  loanId?: string;
  sourceRecord?: DataRecord;
}

interface BankExposureRow {
  bank: string;
  used: number;
  remain: number;
  limit: number;
}

const LEGACY_DATASET_KEY = 'bon_review_confirmed_dataset_v1';
const DATASET_KEY_PREFIX = 'bon_review_confirmed_dataset_v2_';

function asArray<T>(value: unknown): T[] {
  return Array.isArray(value) ? value as T[] : [];
}

function toNumber(value: unknown, fallback = 0): number {
  if (typeof value === 'number') return Number.isFinite(value) ? value : fallback;
  const normalized = String(value ?? '')
    .replace(/[,，\s]/g, '')
    .replace(/[￥¥]/g, '')
    .trim();
  if (!normalized) return fallback;
  const number = Number(normalized.replace(/[^\d.+-]/g, ''));
  return Number.isFinite(number) ? number : fallback;
}

// 页面金额统一以“万元”展示：显式元/万元/亿元会换算；无单位时按万元处理。
function toWan(value: unknown, fallback = 0): number {
  if (typeof value === 'number') return Number.isFinite(value) ? value : fallback;
  const text = String(value ?? '').trim();
  const number = toNumber(text, fallback);
  if (/亿元?/.test(text)) return number * 10000;
  if (/万元?/.test(text)) return number;
  if (/元/.test(text)) return number / 10000;
  return number;
}

// 标准 percentage 字段在页面模型中使用百分数，例如 3.45 表示 3.45%。
function toPercent(value: unknown, fallback = 0): number {
  const text = String(value ?? '').trim();
  const number = toNumber(text, fallback);
  if (!text.includes('%') && Math.abs(number) > 0 && Math.abs(number) <= 1) return number * 100;
  return number;
}

function dateKey(value: unknown): string {
  if (!value) return '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(String(value))) return String(value);
  const date = value instanceof Date
    ? new Date(value)
    : new Date(String(value).replace(/[./年]/g, '-').replace(/月/g, '-').replace(/日/g, ''));
  if (Number.isNaN(date.getTime())) return String(value).slice(0, 10);
  const pad = (number: number): string => String(number).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function addDays(value: string | number | Date, days: number): Date {
  const date = new Date(value);
  date.setHours(0, 0, 0, 0);
  date.setDate(date.getDate() + days);
  return date;
}

function normalizeDataset(value: unknown, target = ''): StandardDataset | null {
  if (!isRecord(value)) return null;
  const datasetTarget = typeof value.target === 'string' ? value.target : '';
  if (target && datasetTarget !== target) return null;
  const tables = asArray<unknown>(value.tables)
    .map(normalizeDataTable)
    .filter((table): table is StandardDataTable => Boolean(table));
  return {
    ...value,
    target: datasetTarget,
    files: asArray<unknown>(value.files),
    tables
  };
}

function normalizeDataTable(value: unknown): StandardDataTable | null {
  if (!isRecord(value)) return null;
  return {
    ...value,
    tableId: typeof value.tableId === 'string' ? value.tableId : undefined,
    businessTableId: typeof value.businessTableId === 'string' ? value.businessTableId : undefined,
    records: asArray<unknown>(value.records)
      .map(normalizeDataRecord)
      .filter((record): record is DataRecord => Boolean(record))
  };
}

function normalizeDataRecord(value: unknown): DataRecord | null {
  if (!isRecord(value)) return null;
  const result: DataRecord = {};
  Object.entries(value).forEach(([key, cell]) => {
    if (typeof cell === 'string' || typeof cell === 'number' || cell == null) {
      result[key] = cell;
    } else if (typeof cell === 'boolean') {
      result[key] = String(cell);
    }
  });
  return result;
}

function getDataset(target: string, storage: Storage = window.localStorage): StandardDataset | null {
  if (!target) return null;
  const keys = [`${DATASET_KEY_PREFIX}${target}`, LEGACY_DATASET_KEY];
  for (const key of keys) {
    try {
      const raw = storage.getItem(key);
      if (!raw) continue;
      const dataset = normalizeDataset(JSON.parse(raw) as unknown, target);
      if (dataset) return dataset;
    } catch { /* 忽略损坏的旧缓存，继续尝试兼容键 */ }
  }
  return null;
}

/** 历史演示数据不属于业务上传结果，生产页面只能把它当作无数据处理。 */
function isSyntheticDataset(value: unknown): boolean {
  if (!isRecord(value)) return false;
  if (value.__mockData === true || value.__demoData === true) return true;
  const files = Array.isArray(value.files) ? value.files : [];
  return files.length > 0 && files.every(file => (
    isRecord(file) && String(file.name || file.fileName || '').startsWith('mock-')
  ));
}

function tableRecords(dataset: unknown, tableId: string): DataRecord[] {
  const normalized = normalizeDataset(dataset);
  if (!normalized) return [];
  return normalized.tables
    .filter(table => table.tableId === tableId || table.businessTableId === tableId)
    .flatMap(table => table.records);
}

function hasRecords(dataset: unknown): boolean {
  return Boolean(normalizeDataset(dataset)?.tables.some(table => table.records.length > 0));
}

function hasValue(value: unknown): boolean {
  if (value == null) return false;
  const text = String(value).trim();
  return Boolean(text) && !['--', '—', '未提供', '未识别银行', '未识别主体'].includes(text);
}

function hasRecordValue(record: DataRecord, keys: string[] = []): boolean {
  return keys.some(key => hasValue(record[key]));
}

function sum<T>(records: readonly T[], getter: (record: T) => number): number {
  return records.reduce((total, record) => total + Number(getter(record) || 0), 0);
}

function buildFinancingModel(dataset: unknown, options: AgentDataBuildOptions = {}) {
  if (!normalizeDataset(dataset, 'financing') || !hasRecords(dataset)) return null;
  const today = new Date(options.today || new Date());
  today.setHours(0, 0, 0, 0);

  // Excel 空行、模板尾部空白行也会被序列化成 records；先过滤无业务字段的记录，
  // 避免融资看板出现多条“未识别银行 / 0”的假数据。
  const financingRecords = tableRecords(dataset, 'financingLedger').filter(record => hasRecordValue(record, [
    'financingBusinessNo', 'contractNo', 'finEntity', 'loanBank', 'financingType',
    'loanAmount', 'outstandingBalance', 'interestRate', 'startDate', 'maturityDate',
    'nextRepayDate', 'guaranteeType', 'currency'
  ]));
  const creditRecords = tableRecords(dataset, 'creditFacility').filter(record => {
    const bank = hasValue(record.creditBank);
    const amount = ['creditLimit', 'creditUsed', 'creditRemain'].some(key => Math.abs(toWan(record[key])) > 0);
    const contract = hasValue(record.creditContract);
    const date = hasValue(record.creditStart) || hasValue(record.creditEnd);
    // 授信模式/单位等上下文默认值不能单独证明存在一条授信记录。
    return bank || amount || contract || date;
  });
  const repaymentRecords = tableRecords(dataset, 'repaymentSchedule').filter(record => hasRecordValue(record, [
    'loanBank', 'contractNo', 'repaymentDate', 'principalAmount', 'interestAmount',
    'otherDueAmount', 'financingBusinessNo', 'repaymentType', 'repaySource', 'fundingStatus'
  ]));
  const instrumentRecords = tableRecords(dataset, 'instrumentLedger').filter(record => hasRecordValue(record, [
    'instrumentNo', 'finEntity', 'instrumentType', 'creditor', 'currency', 'businessAmount',
    'exposureAmount', 'maturityDate', 'businessStatus'
  ]));
  const bondRecords = tableRecords(dataset, 'bondLedger').filter(record => hasRecordValue(record, [
    'bondIssuer', 'finEntity', 'bondShortName', 'contractNo', 'financingType',
    'creditorUnderwriter', 'businessAmount', 'outstandingBalance', 'interestRate',
    'startDate', 'maturityDate', 'businessStatus', 'financingStatus'
  ]));

  if (![financingRecords, creditRecords, repaymentRecords, instrumentRecords, bondRecords]
    .some(records => records.length)) return null;

  const ledger = financingRecords.map((record, index) => ({
    id: record.financingBusinessNo || record.contractNo || `FIN-${index + 1}`,
    entity: record.finEntity || '未识别主体',
    bank: record.loanBank || '未识别银行',
    amount: toWan(record.outstandingBalance || record.loanAmount),
    originalAmount: toWan(record.loanAmount || record.outstandingBalance),
    rate: toPercent(record.interestRate),
    start: dateKey(record.startDate),
    maturity: dateKey(record.maturityDate),
    next: dateKey(record.nextRepayDate || record.maturityDate),
    guarantee: record.guaranteeType || '未提供',
    ccy: record.currency || 'CNY',
    status: record.financingStatus || '存续',
    source: { ...record }
  })).filter(record => record.amount || record.originalAmount || record.entity !== '未识别主体');

  const credits = creditRecords.map((record, index) => {
    const limit = toWan(record.creditLimit);
    const used = toWan(record.creditUsed);
    const remain = record.creditRemain === '' || record.creditRemain == null
      ? Math.max(0, limit - used)
      : toWan(record.creditRemain);
    return {
      id: `CREDIT-${index + 1}`,
      bank: record.creditBank || '未识别银行',
      start: dateKey(record.creditStart),
      end: dateKey(record.creditEnd),
      limit,
      used,
      remain,
      currency: record.currency || 'CNY',
      source: { ...record }
    };
  });

  const repayments: RepaymentModelRow[] = repaymentRecords.map((record, index) => {
    const principal = toWan(record.principalAmount);
    const interest = toWan(record.interestAmount);
    const other = toWan(record.otherDueAmount);
    return {
      id: textValue(record.financingBusinessNo) || `REPAY-${index + 1}`,
      date: dateKey(record.repaymentDate),
      type: textValue(record.repaymentType) || '其他',
      principal,
      interest,
      other,
      total: principal + interest + other,
      source: textValue(record.repaySource),
      status: textValue(record.fundingStatus) || '未确认',
      loanId: textValue(record.financingBusinessNo),
      sourceRecord: { ...record }
    };
  }).filter(record => record.date || record.total);

  // 融资台账没有单独还款计划时，使用下期还款日生成可追踪的本金节点。
  if (!repayments.length) {
    ledger.forEach(record => {
      if (!record.next) return;
      repayments.push({
        id: textValue(record.id),
        date: record.next,
        type: '本金',
        principal: record.amount,
        interest: 0,
        other: 0,
        total: record.amount,
        source: textValue(record.bank),
        status: '未确认'
      });
    });
  }

  const instruments = instrumentRecords.map((record, index) => ({
    id: record.instrumentNo || `INSTRUMENT-${index + 1}`,
    date: dateKey(record.maturityDate),
    type: record.instrumentType || '票据/信用证',
    amount: toWan(record.businessAmount),
    currency: record.currency || 'CNY',
    source: { ...record }
  }));
  const bonds = bondRecords.map((record, index) => ({
    id: record.contractNo || record.bondShortName || `BOND-${index + 1}`,
    issuer: record.bondIssuer || record.finEntity || '未识别发行人',
    category: record.financingType || '债券融资',
    creditor: record.creditorUnderwriter || record.creditorUnderwriterInstitution || '未识别债权人',
    currentRate: toPercent(record.currentInterestRate || record.interestRate),
    rate: toPercent(record.interestRate),
    amount: toWan(record.businessAmount),
    currency: record.currency || 'CNY',
    amountBase: toWan(record.businessAmountBase || record.businessAmount),
    balance: toWan(record.outstandingBalance || record.businessAmount),
    balanceBase: toWan(record.outstandingBalanceBase || record.outstandingBalance || record.businessAmount),
    paidInterest: toWan(record.paidInterest),
    paidPrincipal: toWan(record.paidPrincipal),
    payableInterest: toWan(record.payableInterest),
    guarantee: record.guaranteeType || '未提供',
    start: dateKey(record.startDate),
    maturity: dateKey(record.maturityDate),
    repaymentMethod: record.repaymentMethod || '',
    interestPaymentMethod: record.interestPaymentMethod || '',
    interestSettlementDay: record.interestSettlementDay || '',
    status: record.businessStatus || record.financingStatus || '存续',
    dayCountBasis: record.dayCountBasis || '',
    interestCalculationMethod: record.interestCalculationMethod || '',
    source: { ...record }
  }));

  const totalOutstanding = sum(ledger, record => record.amount);
  const weightedCostRate = totalOutstanding
    ? sum(ledger, record => record.amount * record.rate) / totalOutstanding
    : 0;
  const totalCredit = sum(credits, record => record.limit);
  const currentMonth = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}`;
  const currentMonthDue = repayments
    .filter(record => record.date.startsWith(currentMonth))
    .reduce((total, record) => total + record.total, 0)
    + instruments.filter(record => record.date.startsWith(currentMonth)).reduce((total, record) => total + record.amount, 0);

  const futureRepayments = repayments
    .filter(record => !record.date || new Date(record.date) >= today)
    .sort((left, right) => left.date.localeCompare(right.date));
  const nextRepayment = futureRepayments[0] || repayments.sort((left, right) => left.date.localeCompare(right.date))[0] || null;
  const withinDays = (date: string, days: number): boolean => {
    const value = new Date(date);
    return !Number.isNaN(value.getTime()) && value >= today && value <= addDays(today, days);
  };
  const duePrincipal90 = sum(repayments.filter(record => withinDays(record.date, 90)), record => record.principal);
  const dueInterest30 = sum(repayments.filter(record => withinDays(record.date, 30)), record => record.interest);
  const otherDue = [
    ...repayments.filter(record => withinDays(record.date, 90) && record.other > 0).map(record => ({ date: record.date, type: record.type, amount: record.other, id: record.id })),
    ...instruments.filter(record => withinDays(record.date, 90)).map(record => ({ date: record.date, type: record.type, amount: record.amount, id: record.id }))
  ].sort((left, right) => left.date.localeCompare(right.date));

  const bankMap = new Map<string, BankExposureRow>();
  credits.forEach(record => {
    const bank = textValue(record.bank);
    bankMap.set(bank, { bank, used: record.used, remain: record.remain, limit: record.limit });
  });
  ledger.forEach(record => {
    const bank = textValue(record.bank);
    if (!bankMap.has(bank)) bankMap.set(bank, { bank, used: 0, remain: 0, limit: 0 });
    const item = bankMap.get(bank);
    if (item && !item.used) item.used += record.amount;
  });

  const entityMap = new Map<string, number>();
  ledger.forEach(record => {
    const entity = textValue(record.entity);
    entityMap.set(entity, (entityMap.get(entity) || 0) + record.amount);
  });
  bonds.forEach(record => {
    const issuer = textValue(record.issuer);
    entityMap.set(issuer, (entityMap.get(issuer) || 0) + record.balance);
  });

  return {
    source: 'review-dataset',
    dataset,
    ledger,
    credits,
    repayments,
    instruments,
    bonds,
    kpis: { totalOutstanding, weightedCostRate, totalCredit, currentMonthDue },
    alerts: {
      nextDate: nextRepayment?.date || '',
      duePrincipal90,
      dueInterest30,
      otherDueCount: otherDue.length
    },
    bankExposure: [...bankMap.values()].sort((left, right) => (right.used + right.remain) - (left.used + left.remain)),
    entityDistribution: [...entityMap.entries()].map(([entity, amount]) => ({ entity, amount })).sort((left, right) => right.amount - left.amount),
    otherDue
  };
}

function flowMeta(flowType: unknown = ''): { category: ForecastEvent['category']; sign: 1 | -1 } {
  const text = String(flowType);
  const incoming = /流入|收入|回款|收款|融资提款/.test(text);
  const category: ForecastEvent['category'] = /投资/.test(text)
    ? 'investing'
    : /筹资|融资/.test(text)
      ? 'financing'
      : 'operating';
  return { category, sign: incoming ? 1 : -1 };
}

function buildForecastModel(dataset: unknown, options: AgentDataBuildOptions = {}) {
  if (!normalizeDataset(dataset, 'forecast') || !hasRecords(dataset)) return null;
  const today = new Date(options.today || new Date());
  today.setHours(0, 0, 0, 0);

  const balances = tableRecords(dataset, 'bankBalance');
  const receivables = tableRecords(dataset, 'receivablePlan');
  const payables = tableRecords(dataset, 'payablePlan');
  const bills = tableRecords(dataset, 'billAsset');
  const credits = tableRecords(dataset, 'forecastCredit');
  const cashflow = tableRecords(dataset, 'cashflowEvent');

  const latestBalanceDate = balances.map(record => dateKey(record.balanceDate)).filter(Boolean).sort().pop() || '';
  const latestBalances = latestBalanceDate
    ? balances.filter(record => dateKey(record.balanceDate) === latestBalanceDate)
    : balances;
  const bankBalance = latestBalances.reduce((total, record) => {
    if (record.availableBalance !== '' && record.availableBalance != null) return total + toWan(record.availableBalance);
    return total + Math.max(0, toWan(record.bookBalance) - toWan(record.restrictedFund));
  }, 0);
  const availableCredit = credits.reduce((total, record) => {
    if (record.approvedUndrawn !== '' && record.approvedUndrawn != null) return total + toWan(record.approvedUndrawn);
    return total + Math.max(0, toWan(record.creditLimit) - toWan(record.creditUsed));
  }, 0);
  const billAssets = bills.reduce((total, record) => total + toWan(record.discountableBalance || record.billAmount), 0);

  const events: ForecastEvent[] = [];
  receivables.forEach((record, index) => {
    const amount = toWan(record.receivableAmount) * (record.receiveProbability === '' || record.receiveProbability == null ? 1 : toPercent(record.receiveProbability) / 100);
    events.push({
      id: textValue(record.businessNo) || `AR-${index + 1}`,
      date: dateKey(record.expectedReceiveDate),
      category: 'operating',
      type: '经营流入',
      name: textValue(record.receivableItem) || `${textValue(record.customerName) || '客户'}回款`,
      amount,
      source: textValue(record.businessNo || record.customerName) || '应收计划'
    });
  });
  payables.forEach((record, index) => {
    events.push({
      id: textValue(record.businessNo) || `AP-${index + 1}`,
      date: dateKey(record.plannedPayDate),
      category: 'operating',
      type: '经营流出',
      name: textValue(record.payableItem) || `${textValue(record.vendorName) || '供应商'}付款`,
      amount: -Math.abs(toWan(record.payableAmount)),
      source: textValue(record.businessNo || record.vendorName) || '应付计划',
      priority: textValue(record.payPriority)
    });
  });
  cashflow.forEach((record, index) => {
    const meta = flowMeta(record.flowType);
    events.push({
      id: textValue(record.sourceNo) || `FLOW-${index + 1}`,
      date: dateKey(record.expectedDate || record.date),
      category: meta.category,
      type: textValue(record.flowType) || (meta.sign > 0 ? '经营流入' : '经营流出'),
      name: textValue(record.detailItem) || '预测事项',
      amount: meta.sign * Math.abs(toWan(record.amount)),
      source: textValue(record.evidence || record.sourceNo) || '预测底表'
    });
  });

  const referenceDate = latestBalanceDate ? new Date(`${latestBalanceDate}T00:00:00`) : today;
  const currentMonth = `${referenceDate.getFullYear()}-${String(referenceDate.getMonth() + 1).padStart(2, '0')}`;
  const monthlyReceivable = receivables
    .filter(record => dateKey(record.expectedReceiveDate).startsWith(currentMonth))
    .reduce((total, record) => total + toWan(record.receivableAmount), 0);
  const totalLiquidity = bankBalance + availableCredit + billAssets;
  const bankBalanceShare = totalLiquidity > 0 ? bankBalance / totalLiquidity : null;
  const creditShare = totalLiquidity > 0 ? availableCredit / totalLiquidity : null;

  return {
    source: 'review-dataset',
    dataset,
    balanceDate: latestBalanceDate,
    bankBalance,
    availableCredit,
    monthlyReceivable,
    billAssets,
    totalLiquidity,
    bankBalanceShare,
    creditShare,
    safeLine: bankBalance > 0 ? Math.max(1000, Math.round(bankBalance * 0.1)) : 0,
    events: events.filter(event => event.date && Number.isFinite(event.amount)),
    counts: {
      bankAccounts: latestBalances.length,
      receivables: receivables.length,
      payables: payables.length,
      bills: bills.length,
      credits: credits.length,
      events: events.length
    }
  };
}

function periodKey(value: unknown): string {
  const text = String(value ?? '').trim();
  if (!text) return '';
  const compact = text.match(/^(\d{4})(\d{2})$/);
  if (compact) return `${compact[1]}-${compact[2]}`;
  const matched = text.match(/(\d{4})\D+(\d{1,2})/);
  if (matched) return `${matched[1]}-${String(matched[2]).padStart(2, '0')}`;
  return text;
}

function buildAnalysisModel(dataset: unknown) {
  if (!normalizeDataset(dataset, 'analysis') || !hasRecords(dataset)) return null;
  const income = tableRecords(dataset, 'incomeStatement');
  const subjects = tableRecords(dataset, 'subjectBalance');
  const cashFlows = tableRecords(dataset, 'cashFlowStatement');
  const balanceSheets = tableRecords(dataset, 'balanceSheet');
  const budgets = tableRecords(dataset, 'budgetTable');
  if (!income.length && !subjects.length && !cashFlows.length && !balanceSheets.length) return null;

  const allRecords = [...income, ...subjects, ...cashFlows, ...balanceSheets];
  const periods = [...new Set(allRecords.map(record => periodKey(record.period)).filter(Boolean))].sort().slice(-6);
  const visiblePeriods = periods.length ? periods : ['当前期间'];
  const recordsAt = (records: DataRecord[], period: string): DataRecord[] => period === '当前期间'
    ? records
    : records.filter(record => periodKey(record.period) === period);
  const companyName = (record: DataRecord): string => textValue(record.companyName || record.entityName || '集团合计');
  const expenses = (record: DataRecord): number => ['adminExpense', 'salesExpense', 'rdExpense', 'financeExpense']
    .reduce((total, key) => total + toWan(record[key]), 0);
  const totalCost = (record: DataRecord): number => toWan(record.operatingCost) + expenses(record);

  const costTrend = visiblePeriods.map(period => {
    const periodSubjects = recordsAt(subjects, period);
    let fixed = sum(periodSubjects.filter(record => /固定/.test(textValue(record.costBehavior))), record => toWan(record.periodAmount));
    let variable = sum(periodSubjects.filter(record => /变动/.test(textValue(record.costBehavior))), record => toWan(record.periodAmount));
    if (!fixed && !variable) {
      const periodIncome = recordsAt(income, period);
      fixed = sum(periodIncome, expenses);
      variable = sum(periodIncome, record => toWan(record.operatingCost));
    }
    return { period, fixed, variable, total: fixed + variable };
  });

  const latestPeriod = visiblePeriods[visiblePeriods.length - 1];
  const previousPeriod = visiblePeriods.length > 1 ? visiblePeriods[visiblePeriods.length - 2] : '';
  const aggregateCompanies = (
    records: DataRecord[],
    getter: (record: DataRecord) => number
  ): Map<string, number> => {
    const values = new Map<string, number>();
    records.forEach(record => {
      const company = companyName(record);
      values.set(company, (values.get(company) || 0) + getter(record));
    });
    return values;
  };
  const latestIncome = recordsAt(income, latestPeriod);
  const previousIncome = recordsAt(income, previousPeriod);
  const growth = (current: number, previous: number): number => previous
    ? ((current - previous) / Math.abs(previous)) * 100
    : 0;
  const latestCostByCompany = aggregateCompanies(latestIncome, totalCost);
  const previousCostByCompany = aggregateCompanies(previousIncome, totalCost);
  const costChanges = previousIncome.length
    ? [...new Set([...latestCostByCompany.keys(), ...previousCostByCompany.keys()])]
      .map(company => ({
        company,
        current: latestCostByCompany.get(company) || 0,
        previous: previousCostByCompany.get(company) || 0,
        delta: (latestCostByCompany.get(company) || 0) - (previousCostByCompany.get(company) || 0)
      }))
      .sort((left, right) => left.delta - right.delta)
    : [];

  const revenue = sum(latestIncome, record => toWan(record.revenue));
  const operatingCost = sum(latestIncome, record => toWan(record.operatingCost));
  const periodExpenses = sum(latestIncome, expenses);
  const expenseTotals = (records: DataRecord[]) => ({
    admin: sum(records, record => toWan(record.adminExpense)),
    sales: sum(records, record => toWan(record.salesExpense)),
    rd: sum(records, record => toWan(record.rdExpense)),
    finance: sum(records, record => toWan(record.financeExpense)),
    total: sum(records, expenses)
  });
  const latestExpenseTotals = expenseTotals(latestIncome);
  const previousExpenseTotals = expenseTotals(previousIncome);
  const costSummary = latestIncome.length ? {
    comparable: previousIncome.length > 0,
    current: latestExpenseTotals,
    previous: previousExpenseTotals,
    totalGrowth: growth(latestExpenseTotals.total, previousExpenseTotals.total),
    adminGrowth: growth(latestExpenseTotals.admin, previousExpenseTotals.admin),
    salesGrowth: growth(latestExpenseTotals.sales, previousExpenseTotals.sales),
    rdGrowth: growth(latestExpenseTotals.rd, previousExpenseTotals.rd),
    financeGrowth: growth(latestExpenseTotals.finance, previousExpenseTotals.finance)
  } : null;
  const grossProfit = revenue - operatingCost;
  const operatingProfit = grossProfit - periodExpenses;
  const reportedNetProfit = sum(latestIncome, record => toWan(record.netProfit));
  const netProfit = reportedNetProfit || operatingProfit;

  const latestRevenueByCompany = aggregateCompanies(latestIncome, record => toWan(record.revenue));
  const previousRevenueByCompany = aggregateCompanies(previousIncome, record => toWan(record.revenue));
  const latestFeesByCompany = aggregateCompanies(latestIncome, expenses);
  const previousFeesByCompany = aggregateCompanies(previousIncome, expenses);
  const scissor = previousIncome.length
    ? [...new Set([...latestRevenueByCompany.keys(), ...latestFeesByCompany.keys()])]
      .map(company => {
        const revenueGrowth = growth(latestRevenueByCompany.get(company) || 0, previousRevenueByCompany.get(company) || 0);
        const feeGrowth = growth(latestFeesByCompany.get(company) || 0, previousFeesByCompany.get(company) || 0);
        return { company, revenueGrowth, feeGrowth, gap: feeGrowth - revenueGrowth };
      })
      .sort((left, right) => right.gap - left.gap)
    : [];

  const latestCash = recordsAt(cashFlows, latestPeriod);
  const openingCash = sum(latestCash, record => toWan(record.openingCash));
  const opCashIn = sum(latestCash, record => toWan(record.opCashIn));
  const opCashOut = sum(latestCash, record => Math.abs(toWan(record.opCashOut)));
  const investingCashNet = sum(latestCash, record => toWan(record.investingCashNet));
  const financingCashNet = sum(latestCash, record => toWan(record.financingCashNet));
  const exchangeImpact = sum(latestCash, record => toWan(record.exchangeImpact));
  const reportedEndingCash = sum(latestCash, record => toWan(record.endingCash));
  const endingCash = reportedEndingCash || openingCash + opCashIn - opCashOut + investingCashNet + financingCashNet + exchangeImpact;
  const sectorContribution = [...aggregateCompanies(latestCash, record => {
    const direct = toWan(record.opCashNet);
    return direct || toWan(record.opCashIn) - Math.abs(toWan(record.opCashOut));
  }).entries()]
    .map(([company, value]) => ({ company, value }))
    .sort((left, right) => left.value - right.value);

  return {
    source: 'review-dataset',
    dataset,
    periods: visiblePeriods,
    latestPeriod,
    previousPeriod,
    costTrend: subjects.length || income.length ? costTrend : [],
    costChanges,
    costSummary,
    profitFunnel: income.length ? [
      { name: '毛利润', value: grossProfit },
      { name: '营业利润', value: operatingProfit },
      { name: '净利润', value: netProfit }
    ] : [],
    scissor: income.length ? scissor : [],
    cashWaterfall: cashFlows.length ? [
      { name: '期初余额', value: openingCash, total: true },
      { name: '经营流入', value: opCashIn },
      { name: '经营流出', value: -opCashOut },
      { name: '投资净影响', value: investingCashNet },
      { name: '筹资净影响', value: financingCashNet },
      { name: '汇率影响', value: exchangeImpact },
      { name: '期末余额', value: endingCash, total: true }
    ] : [],
    sectorContribution,
    quality: {
      cashProfitRatio: latestCash.length && netProfit
        ? (sum(latestCash, record => toWan(record.opCashNet)) / netProfit)
        : null
    },
    counts: {
      income: income.length,
      subjects: subjects.length,
      cashFlows: cashFlows.length,
      balanceSheets: balanceSheets.length,
      budgets: budgets.length
    }
  };
}


function textValue(value: unknown): string {
  return value == null ? '' : String(value);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export const agentData = {
  LEGACY_DATASET_KEY,
  DATASET_KEY_PREFIX,
  getDataset,
  isSyntheticDataset,
  normalizeDataset,
  tableRecords,
  hasRecords,
  buildFinancingModel,
  buildForecastModel,
  buildAnalysisModel,
  toWan,
  toPercent,
  toNumber,
  dateKey,
  periodKey
};
