// 标准审阅数据到业务模型的纯计算运行时。

import { loadReviewDataset } from '../services/storage/review-dataset-store';
import { dateKeyStrict, isRecord, stringValue, toNumber } from '../utils/coerce';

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
  /** 来源表名（来源穿透），如「应收账款账龄明细表」「各部门费用预算汇总表」等。 */
  sourceTable?: string;
  /** 是否可调整（刚性/可调支出标记）。true=可调整（非刚性），false=刚性，undefined=未知。 */
  adjustable?: boolean;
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

function asArray<T>(value: unknown): T[] {
  return Array.isArray(value) ? value as T[] : [];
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

// 内部计算/存储统一以“元”为单位（forecast 链路专用）：显式万元/亿元会换算成元；无单位按元处理。
// 供 buildForecastModel 及资金预测链路使用，避免污染既有 toWan 的“万元”语义。
function toYuan(value: unknown, fallback = 0): number {
  const text = String(value ?? '').trim();
  const number = toNumber(text, fallback);
  if (/亿元?/.test(text)) return number * 1e8;
  if (/万元?/.test(text)) return number * 1e4;
  if (/元/.test(text)) return number;
  // 无单位：视为元
  return number;
}

// 标准 percentage 字段在页面模型中使用百分数，例如 3.45 表示 3.45%。
function toPercent(value: unknown, fallback = 0): number {
  const text = String(value ?? '').trim();
  const number = toNumber(text, fallback);
  if (!text.includes('%') && Math.abs(number) > 0 && Math.abs(number) <= 1) return number * 100;
  return number;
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

/**
 * 读确认数据集（统一链路：SnapshotCache 优先 → localStorage/IDB 兜底，与各场景 session 同源）。
 * 业务数据读取统一经 review-dataset-store，本函数不再直接触碰存储介质。
 */
function getDataset(target: string): StandardDataset | null {
  if (!target) return null;
  const dataset = loadReviewDataset(target);
  return dataset ? normalizeDataset(dataset, target) : null;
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
  // 7-sheet 模版拆分后，外币贷款单独成表（tableId=forex，列与模板外币贷款 sheet 对齐）；
  // 与 financingLedger 贷款行合并后统一进入 ledger，保留 financingType/category 分类字段。
  const financingRecords = [
    ...tableRecords(dataset, 'financingLedger'),
    ...tableRecords(dataset, 'forex')
  ].filter(record => hasRecordValue(record, [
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
    start: dateKeyStrict(record.startDate),
    maturity: dateKeyStrict(record.maturityDate),
    next: dateKeyStrict(record.nextRepayDate || record.maturityDate),
    guarantee: record.guaranteeType || '未提供',
    ccy: record.currency || 'CNY',
    status: record.financingStatus || '存续',
    // 显式保留每行原始业务分类（融资类别/业务类型/票证类别），供台账拆分与产品台账分组
    // 直接消费，不依赖 source 快照完整性：外币贷款/进口押汇/国际证按此归入外币分组。
    financingType: stringValue(record.financingType) || '',
    bizType: stringValue(record.bizType) || '',
    instrumentType: stringValue(record.instrumentType) || '',
    category: stringValue(record.category)
      || stringValue(record.financingType)
      || stringValue(record.instrumentType)
      || '',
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
      start: dateKeyStrict(record.creditStart),
      end: dateKeyStrict(record.creditEnd),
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
      id: stringValue(record.financingBusinessNo) || `REPAY-${index + 1}`,
      date: dateKeyStrict(record.repaymentDate),
      type: stringValue(record.repaymentType) || '其他',
      principal,
      interest,
      other,
      total: principal + interest + other,
      source: stringValue(record.repaySource),
      status: stringValue(record.fundingStatus) || '未确认',
      loanId: stringValue(record.financingBusinessNo),
      sourceRecord: { ...record }
    };
  }).filter(record => record.date || record.total);

  // 融资台账没有单独还款计划时，使用下期还款日生成可追踪的本金节点。
  if (!repayments.length) {
    ledger.forEach(record => {
      if (!record.next) return;
      repayments.push({
        id: stringValue(record.id),
        date: record.next,
        type: '本金',
        principal: record.amount,
        interest: 0,
        other: 0,
        total: record.amount,
        source: stringValue(record.bank),
        status: '未确认'
      });
    });
  }

  const instruments = instrumentRecords.map((record, index) => ({
    id: record.instrumentNo || `INSTRUMENT-${index + 1}`,
    date: dateKeyStrict(record.maturityDate),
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
    start: dateKeyStrict(record.startDate),
    maturity: dateKeyStrict(record.maturityDate),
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
    const bank = stringValue(record.bank);
    bankMap.set(bank, { bank, used: record.used, remain: record.remain, limit: record.limit });
  });
  ledger.forEach(record => {
    const bank = stringValue(record.bank);
    if (!bankMap.has(bank)) bankMap.set(bank, { bank, used: 0, remain: 0, limit: 0 });
    const item = bankMap.get(bank);
    if (item && !item.used) item.used += record.amount;
  });

  const entityMap = new Map<string, number>();
  ledger.forEach(record => {
    const entity = stringValue(record.entity);
    entityMap.set(entity, (entityMap.get(entity) || 0) + record.amount);
  });
  bonds.forEach(record => {
    const issuer = stringValue(record.issuer);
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

// 字段兼容：优先读语义 key；无映射的客户数据（field_N）按既定列位回退取值。
// fieldIndexes 为“该语义字段在客户表里对应的 field_N 位置”，columnIndex 从 1 开始。
function fieldOf(
  record: Record<string, unknown>,
  semanticKey: string,
  fieldIndex?: number
): unknown {
  const direct = record[semanticKey];
  if (direct !== undefined && direct !== null && String(direct).trim() !== '') return direct;
  if (fieldIndex) {
    const fallback = record[`field_${fieldIndex}`];
    if (fallback !== undefined && fallback !== null && String(fallback).trim() !== '') return fallback;
  }
  return '';
}

// 现金流事件的“类别/方向”判定：优先 flowType 语义，否则按客户“现金流事件汇总”列位（field_3=类别，field_2=方向，field_5=金额）推断。
function cashflowCategory(record: Record<string, unknown>): ForecastEvent['category'] {
  const flowType = String(fieldOf(record, 'flowType', 3));
  if (/投资/.test(flowType)) return 'investing';
  if (/筹资|融资/.test(flowType)) return 'financing';
  const direction = String(fieldOf(record, 'flowDirection', 2));
  const isInvest = /投资/.test(direction) || /投资/.test(flowType);
  const isFinance = /筹资|融资/.test(direction) || /筹资|融资/.test(flowType);
  if (isInvest) return 'investing';
  if (isFinance) return 'financing';
  return 'operating';
}

function cashflowSign(record: Record<string, unknown>): 1 | -1 {
  const direction = String(fieldOf(record, 'flowDirection', 2));
  if (/流入|收入|回款|收款/.test(direction)) return 1;
  if (/流出|支出|付款|还本|还息/.test(direction)) return -1;
  const amount = Number(String(record.amount ?? record.field_5 ?? '').replace(/[^\d.+-]/g, ''));
  return Number.isFinite(amount) && amount < 0 ? -1 : 1;
}

// 读取客户在“13周水位测算/测试说明”表里写死的键值对配置（field_1=中文键、field_2=值）。
// 这些是客户预设的验收基准（起始可用资金/安全线/预测起始日），必须原样采用，不计算也不伪造。
function parseForecastConfig(cashflow: DataRecord[]): {
  openingCash: number;
  safeLine: number;
  startDate: string;
  availableCredit: number;
  billAssets: number;
  cycleDays: number;
} {
  const result = { openingCash: 0, safeLine: 0, startDate: '', availableCredit: 0, billAssets: 0, cycleDays: 0 };
  (cashflow || []).forEach(record => {
    // 键值对表：第 1 列是“键”，可能是 field_1（未映射）或 entityName/date 等（已被映射）；第 2 列统一是值（field_2 或 value）。
    const key = stringValue(record.field_1 ?? record.entityName ?? record.date ?? record.key ?? '');
    const value = stringValue(record.field_2 ?? record.value ?? '');
    if (!/^[\u4e00-\u9fa5]+$/.test(key)) return;
    if (key === '起始可用资金' || key === '账面现金余额') result.openingCash = toYuan(value);
    if (key === '安全线') result.safeLine = toYuan(value);
    if (key === '已批未提授信' || key === '已批未用授信额度') result.availableCredit = toYuan(value);
    if (key === '票据资产存量' || key === '可贴现票据余额') result.billAssets = toYuan(value);
    if (key === '预测起始日' || key === '起始日') result.startDate = dateKeyStrict(value);
    if (key === '预测周期天数' || key === '周期天数') result.cycleDays = toNumber(value, 84);
  });
  return result;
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

  // 读取客户在“13周水位测算 / 测试说明”表里写死的场景配置（键值对）。这些是验收基准，不伪造。
  const config = parseForecastConfig(cashflow);

  // 科目余额表字段兼容 field_N（客户列位：会计期间=1、科目名称=3、期末余额=7、现金流用途标记=9、备注=10），
  // 与 receivablePlan/billAsset 等表的 field_N 列位兜底口径一致：语义 key 优先，未映射列按列位回退。
  const latestBalanceDate = balances.map(record => dateKeyStrict(fieldOf(record, 'balanceDate', 1))).filter(Boolean).sort().pop() || '';
  const latestBalances = latestBalanceDate
    ? balances.filter(record => dateKeyStrict(fieldOf(record, 'balanceDate', 1)) === latestBalanceDate)
    : balances;
  // 起始可用资金：优先用客户配置，否则退化为现金类科目账面余额口径。
  let bankBalance = 0;
  if (config.openingCash) {
    bankBalance = config.openingCash;
  } else {
    bankBalance = latestBalances.reduce((total, record) => {
      const name = String(fieldOf(record, 'accountName', 3) || '');
      const usage = String(fieldOf(record, 'usageMark', 9) || fieldOf(record, 'remark', 10) || '');
      const availableBalance = fieldOf(record, 'availableBalance', 0);
      if (availableBalance !== '' && availableBalance != null) {
        if (/受限|保证金|冻结/.test(usage)) return total;
        return total + toYuan(availableBalance);
      }
      if (/受限|保证金|冻结/.test(usage)) return total;
      if (/其他货币资金|受限/.test(name)) return total;
      const isCashSubject = /^(银行存款|库存现金|现金|货币资金)/.test(name);
      if (!isCashSubject) return total;
      return total + Math.max(0, toYuan(fieldOf(record, 'bookBalance', 7)) - toYuan(fieldOf(record, 'restrictedFund', 0)));
    }, 0);
  }

  // 授信可用（已批未提）：优先客户配置（测试说明/13周水位“已批未提授信”），否则授信表算。
  const availableCredit = config.availableCredit
    || credits.reduce((total, record) => {
      const approved = String(fieldOf(record, 'approvedUndrawn', 5) ?? '').trim();
      if (/^[\d.]+$/.test(approved) && !approved.includes('可用额度')) return total + toYuan(approved);
      const limitRaw = String(fieldOf(record, 'creditLimit', 3) ?? '').trim();
      if (!/^[\d.]+$/.test(limitRaw) || limitRaw.includes('授信总额度')) return total;
      const limit = toYuan(limitRaw);
      const usedRaw = String(fieldOf(record, 'creditUsed', 4) ?? '').trim();
      const used = /^[\d.]+$/.test(usedRaw) ? toYuan(usedRaw) : 0;
      return total + Math.max(0, limit - used);
    }, 0);
  // 票据资产：优先客户配置（“票据资产存量”），否则票据表 field_5 票面金额累加。
  const billAssets = config.billAssets
    || bills.reduce((total, record) => {
      const face = String(fieldOf(record, 'billAmount', 5) ?? '').trim();
      const amountRaw = /^[\d.]+$/.test(face) ? face : String(fieldOf(record, 'discountableBalance', 13) ?? '').trim();
      if (!/^[\d.]+$/.test(amountRaw) || amountRaw.includes('票面金额')) return total;
      return total + toYuan(amountRaw);
    }, 0);

  const events: ForecastEvent[] = [];
  // 现金流事件以“现金流事件汇总”为权威源（客户数据中该表已是完整的 经营/投资/筹资 现金流，
  // 并与 13 周水位表的每日净额一一对应）。应收/应付台账仅作底表，不应作为独立事件源重复计入。
  // 现金流数据源只取真正的“现金流/活动”表（field_2=方向、field_3=经营/投资/筹资活动），
  // 排除费用预算、理财未到期、13周水位等被归入 cashflowEvent 但非现金流事件源的子表。
  const cashflowEvents = cashflow.filter(record => {
    const cat = String(fieldOf(record, 'flowType', 3));
    const dir = String(fieldOf(record, 'flowDirection', 2));
    // 只能识别出“经营/投资/筹资 …活动”类别，或“流入/流出”方向的行才算现金流事件。
    // 水位测算表（每日滚动余额区）的列头（经营流入/投资流出等）也会命中“流入/流出”，
    // 但其第 2 列是数值而非方向文字——要求方向列必须是纯文字才可判定，防止水位行被误当事件。
    const dirIsText = /流入|流出/.test(dir) && !/^-?[\d.,]+$/.test(dir);
    return /活动/.test(cat) || dirIsText;
  });
  cashflowEvents.forEach((record, index) => {
    // 兼容 field_N：类别(3)、方向(2)、金额(5)、事项(4)、日期(1)、来源表(6)、来源编号(7)、可调整(8)、依据/备注(9)
    const flowText = String(fieldOf(record, 'flowType', 3));
    const dateRaw = fieldOf(record, 'expectedDate', 1) || fieldOf(record, 'date', 1);
    const amountRaw = fieldOf(record, 'amount', 5);
    const sign = cashflowSign(record);
    const category = cashflowCategory(record);
    const sourceTableRaw = stringValue(fieldOf(record, 'sourceTable', 6));
    const evidenceRaw = stringValue(fieldOf(record, 'evidence', 9));
    const sourceNoRaw = stringValue(fieldOf(record, 'sourceNo', 7));
    const adjustableRaw = fieldOf(record, 'adjustable', 8);
    events.push({
      id: sourceNoRaw || `FLOW-${index + 1}`,
      date: dateKeyStrict(dateRaw),
      category,
      type: stringValue(flowText) || (sign > 0 ? '经营流入' : '经营流出'),
      name: stringValue(fieldOf(record, 'detailItem', 4)) || '预测事项',
      amount: sign * Math.abs(toYuan(amountRaw)),
      source: evidenceRaw || sourceNoRaw || '预测底表',
      sourceTable: sourceTableRaw || undefined,
      adjustable: adjustableRaw != null ? (String(adjustableRaw) === '是' || adjustableRaw === true) : undefined
    });
  });

  // “当月” = 预测起始日所在月（数据基准月），而非科目余额最新日。客户 13 周水位表预测起始日=2026-08-13。
  const forecastStart = config.startDate || (latestBalanceDate || '');
  const referenceDate = forecastStart ? new Date(`${forecastStart}T00:00:00`) : today;
  const currentMonth = `${referenceDate.getFullYear()}-${String(referenceDate.getMonth() + 1).padStart(2, '0')}`;
  const monthlyReceivable = receivables
    .filter(record => dateKeyStrict(fieldOf(record, 'expectedReceiveDate', 10)).startsWith(currentMonth))
    .reduce((total, record) => total + toYuan(fieldOf(record, 'receivableAmount', 6)), 0);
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
    safeLine: config.safeLine || (bankBalance > 0 ? Math.max(1000, Math.round(bankBalance * 0.1)) : 0),
    cycleDays: config.cycleDays || 0,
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
  const companyName = (record: DataRecord): string => stringValue(record.companyName || record.entityName || '集团合计');
  const expenses = (record: DataRecord): number => ['adminExpense', 'salesExpense', 'rdExpense', 'financeExpense']
    .reduce((total, key) => total + toWan(record[key]), 0);
  const totalCost = (record: DataRecord): number => toWan(record.operatingCost) + expenses(record);

  const costTrend = visiblePeriods.map(period => {
    const periodSubjects = recordsAt(subjects, period);
    let fixed = sum(periodSubjects.filter(record => /固定/.test(stringValue(record.costBehavior))), record => toWan(record.periodAmount));
    let variable = sum(periodSubjects.filter(record => /变动/.test(stringValue(record.costBehavior))), record => toWan(record.periodAmount));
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


export const agentData = {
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
  dateKeyStrict,
  periodKey
};
