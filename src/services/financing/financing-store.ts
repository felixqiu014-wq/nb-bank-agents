// 融资管理统一数据 Store：页面修改写入 overrides，上传快照保持只读。

import { localFinancingRepository, financingSnapshotId } from './local-financing-repository';
import type { FinancingRepository } from './financing-repository';
import type {
  FinancingAlerts,
  FinancingBankExposure,
  FinancingColumn,
  FinancingCreditSummary,
  FinancingDomainModel,
  FinancingEntityDistribution,
  FinancingInterestData,
  FinancingKpis,
  FinancingLedger,
  FinancingLedgerConfig,
  FinancingLprCurrent,
  FinancingLprState,
  FinancingRow,
  FinancingStore,
  FinancingStoreEvent,
  FinancingStoreState
} from '../../types/financing';

export interface CreateFinancingStoreOptions {
  tabs?: Record<string, FinancingLedgerConfig>;
  repository?: FinancingRepository;
  snapshotId?: string;
  model?: FinancingDomainModel | null;
  dataset?: Record<string, unknown> | null;
  lpr?: Partial<FinancingLprState>;
  sourceType?: FinancingStoreState['source']['type'];
  today?: string | number | Date;
}

interface FinancingOverrides {
  sourceConfirmedAt?: string;
  snapshotId?: string;
  ledgers?: Record<string, FinancingRow[]>;
  lpr?: Partial<FinancingLprState>;
  reportDraft?: string;
}

const OVERRIDE_KEY = 'bon_financing_overrides_v1';
const DAY_MS = 24 * 60 * 60 * 1000;
const CORE_FIELDS: Record<string, string[]> = {
  loans: ['seq', 'unit', 'bank', 'category', 'balance', 'rate', 'nextPrincipalDate', 'nextPrincipal', 'status'],
  bonds: ['seq', 'issuer', 'category', 'creditor', 'balance', 'rate', 'dueDate', 'status'],
  others: ['seq', 'unit', 'category', 'creditor', 'amount', 'exposure', 'dueDate'],
  credit: ['creditMode', 'creditEntity', 'creditBank', 'creditLimit', 'ccy', 'creditEnd', 'guarantee'],
  repayment: ['seq', 'bank', 'contractNo', 'repaymentDate', 'principal', 'interest', 'total']
};

function clone<T>(value: T): T {
  return value == null ? value : structuredClone(value);
}

function numberValue(value: unknown, fallback = 0): number {
  if (typeof value === 'number') return Number.isFinite(value) ? value : fallback;
  const valueText = String(value ?? '').replace(/[,，\s]/g, '').replace(/[￥¥]/g, '').trim();
  if (!valueText || valueText === '--') return fallback;
  const result = Number(valueText.replace(/[^\d.+-]/g, ''));
  return Number.isFinite(result) ? result : fallback;
}

function amountWan(value: unknown, fallback = 0): number {
  if (typeof value === 'number') return Number.isFinite(value) ? value : fallback;
  const valueText = String(value ?? '').trim();
  const result = numberValue(valueText, fallback);
  if (/亿元?/.test(valueText)) return result * 10000;
  if (/万元?/.test(valueText)) return result;
  if (/元/.test(valueText)) return result / 10000;
  return result;
}

function percent(value: unknown, fallback = 0): number {
  const valueText = String(value ?? '').trim();
  const result = numberValue(valueText, fallback);
  if (!valueText.includes('%') && Math.abs(result) > 0 && Math.abs(result) <= 1) return result * 100;
  return result;
}

function dateKey(value: unknown): string {
  if (!value) return '';
  const valueText = String(value).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(valueText)) return valueText;
  const date = new Date(valueText.replace(/[./年]/g, '-').replace(/月/g, '-').replace(/日/g, ''));
  if (Number.isNaN(date.getTime())) return valueText.slice(0, 10);
  const pad = (item: number): string => String(item).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function text(value: unknown, fallback = ''): string {
  const result = String(value ?? '').trim();
  return result || fallback;
}

function formatNumber(value: unknown): string {
  return Number(value || 0).toLocaleString('zh-CN');
}

function formatCell(value: unknown, column?: FinancingColumn): string {
  if (value == null || value === '' || value === '--') return '--';
  if (column?.type !== 'num') return String(value);
  const normalized = numberValue(value, Number.NaN);
  if (!Number.isFinite(normalized)) return String(value);
  return /利率|年化|LPR|率\(%\)/i.test(column.label || '')
    ? normalized.toFixed(2)
    : formatNumber(normalized);
}

function normalizeRows(
  rows: readonly FinancingRow[],
  columns: readonly FinancingColumn[],
  ledger: string
): FinancingRow[] {
  return rows.map((source, index) => {
    const row: FinancingRow = clone(source);
    row.__id = text(source.__id || source.id || source.financingBusinessNo, `${ledger}-${index + 1}`);
    columns.forEach(column => {
      if (!(column.key in row) || column.type !== 'num') return;
      row[column.key] = row[column.key] === '--' || row[column.key] === ''
        ? null
        : numberValue(row[column.key], 0);
    });
    if (ledger === 'credit') {
      if ('creditUsed' in row) row.creditUsed = row.creditUsed === '--' ? null : amountWan(row.creditUsed);
      if ('creditRemain' in row) row.creditRemain = row.creditRemain === '--' ? null : amountWan(row.creditRemain);
    }
    return row;
  });
}

function modelRows(
  model: FinancingDomainModel | null,
  tabs: Record<string, FinancingLedgerConfig>
): Record<string, FinancingRow[]> {
  const result: Record<string, FinancingRow[]> = Object.fromEntries(
    Object.keys(tabs).map(key => [key, []])
  );
  if (!model) return result;

  if (model.ledger?.length) {
    result.loans = model.ledger.map((item, index) => {
      const source = item.source || {};
      return {
        __id: text(item.id, `loan-${index + 1}`),
        seq: String(index + 1).padStart(2, '0'),
        unit: text(item.entity || source.finEntity, '--'),
        bank: text(item.bank || source.loanBank, '--'),
        contractNo: text(source.contractNo || source.financingBusinessNo || item.id, '--'),
        category: text(source.financingType || source.category, '流动资金贷款'),
        amount: item.originalAmount ?? amountWan(source.loanAmount),
        ccy: item.ccy === 'CNY' ? '人民币' : text(item.ccy || source.currency, '人民币'),
        startDate: item.start || dateKey(source.startDate) || '--',
        dueDate: item.maturity || dateKey(source.maturityDate) || '--',
        guarantee: text(item.guarantee || source.guaranteeType, '--'),
        rate: item.rate ?? percent(source.interestRate),
        paidPrincipal: amountWan(source.paidPrincipal),
        paidInterest: amountWan(source.paidInterest),
        balance: item.amount ?? amountWan(source.outstandingBalance || source.loanAmount),
        nextPrincipalDate: item.next || dateKey(source.nextRepayDate || source.maturityDate) || '--',
        nextPrincipal: amountWan(source.nextPrincipalAmount || source.nextPrincipal),
        nextInterestDate: dateKey(source.nextInterestDate) || '--',
        nextInterest: amountWan(source.nextInterestAmount || source.nextInterest),
        status: text(item.status || source.financingStatus, '正常'),
        repayMode: text(source.repayMode || source.repaymentMethod, '一次性还款'),
        interestMode: text(source.interestMode || source.interestPaymentMethod, '按季付息'),
        settleDay: text(source.settleDay, '每月21日'),
        accrualBasis: text(source.accrualBasis, 'ACT/360'),
        interestCalc: text(source.interestCalc, '算头不算尾'),
        sourceRecord: clone(source)
      };
    });
  }

  if (model.credits?.length) {
    result.credit = model.credits.map((item, index) => ({
      __id: text(item.id, `credit-${index + 1}`),
      creditMode: '集团授信',
      creditEntity: '集团总部',
      creditBank: text(item.bank, '--'),
      creditStart: item.start || '--',
      creditEnd: item.end || '--',
      creditLimit: item.limit,
      creditUsed: item.used,
      creditRemain: item.remain,
      ccy: item.currency === 'CNY' ? 'CNY' : text(item.currency, 'CNY'),
      creditContract: text(item.source?.creditContract, `授信协议-${String(index + 1).padStart(2, '0')}`),
      guarantee: text(item.source?.guaranteeType, '信用'),
      sourceRecord: clone(item.source || {})
    }));
  }

  if (model.repayments?.length) {
    result.repayment = model.repayments.map((item, index) => ({
      __id: text(item.id, `repayment-${index + 1}`),
      seq: String(index + 1).padStart(2, '0'),
      bank: text(item.source, '--'),
      contractNo: text(item.id, '--'),
      repaymentDate: item.date || '--',
      principal: item.principal,
      interest: item.interest,
      total: item.total,
      type: text(item.type, '其他'),
      loanId: text(item.loanId || item.id),
      sourceRecord: clone(item.sourceRecord || {})
    }));
  }

  if (model.bonds?.length) {
    result.bonds = model.bonds.map((item, index) => ({
      __id: text(item.id, `bond-${index + 1}`),
      seq: String(index + 1).padStart(2, '0'),
      issuer: text(item.issuer, '--'),
      category: text(item.category, '债券融资'),
      creditor: text(item.creditor, '--'),
      currentRate: item.currentRate,
      rate: item.rate,
      amount: item.amount,
      ccy: item.currency === 'CNY' ? '人民币' : text(item.currency, 'CNY'),
      amountCny: item.amountBase ?? item.amount,
      balance: item.balance,
      balanceCny: item.balanceBase ?? item.balance,
      paidInterest: item.paidInterest,
      paidPrincipal: item.paidPrincipal,
      payableInterest: item.payableInterest,
      guarantee: text(item.guarantee, '--'),
      startDate: item.start || '--',
      dueDate: item.maturity || '--',
      repayMode: text(item.repaymentMethod, '--'),
      interestMode: text(item.interestPaymentMethod, '--'),
      settleDay: text(item.interestSettlementDay, '--'),
      status: text(item.status, '存续'),
      accrualBasis: text(item.dayCountBasis, '--'),
      interestCalc: text(item.interestCalculationMethod, '--'),
      sourceRecord: clone(item.source || {})
    }));
  }

  if (model.instruments?.length) {
    result.others = model.instruments.map((item, index) => ({
      __id: text(item.id, `instrument-${index + 1}`),
      seq: String(index + 1).padStart(2, '0'),
      unit: text(item.source?.finEntity || item.source?.unit, '--'),
      category: text(item.type || item.source?.instrumentType, '票据/信用证'),
      creditor: text(item.source?.creditor || item.source?.creditorName, '--'),
      ccy: item.currency === 'CNY' ? '人民币' : text(item.currency, 'CNY'),
      amount: item.amount,
      exposure: item.source?.exposureAmount ?? item.source?.exposure ?? item.amount,
      startDate: dateKey(item.source?.startDate) || '--',
      dueDate: item.date || '--',
      fundCcy: text(item.source?.fundCcy, '--'),
      fundAccount: text(item.source?.fundAccount, '--'),
      marginCcy: text(item.source?.marginCcy, '--'),
      marginAccount: text(item.source?.marginAccount, '--'),
      sourceRecord: clone(item.source || {})
    }));
  }
  return result;
}

export function createFinancingStore(options: CreateFinancingStoreOptions = {}): FinancingStore {
  const tabs = clone(options.tabs || {});
  const repository = options.repository || localFinancingRepository;
  const model = options.model || null;
  const modelRowsByLedger = modelRows(model, tabs);
  const ledgers: Record<string, FinancingLedger> = {};

  Object.keys(tabs).forEach(key => {
    const config = tabs[key];
    const rows = modelRowsByLedger[key]?.length
      ? modelRowsByLedger[key]
      : options.sourceType === 'empty' || options.sourceType === 'review-dataset'
        ? []
        : config.rows;
    ledgers[key] = {
      label: config.label || key,
      fileName: config.fileName || config.label || key,
      columns: clone(config.columns),
      rows: normalizeRows(rows, config.columns, key)
    };
  });

  const initialLpr = options.lpr;
  const state: FinancingStoreState = {
    version: 1,
    source: {
      type: options.sourceType || (model ? 'review-dataset' : 'empty'),
      snapshotId: text(options.snapshotId)
        || (options.sourceType === 'review-dataset' ? financingSnapshotId(text(options.dataset?.confirmedAt)) : ''),
      confirmedAt: text(options.dataset?.confirmedAt),
      dataset: clone(options.dataset || null)
    },
    ledgers,
    lpr: {
      current: {
        date: initialLpr?.current?.date || '',
        y1: initialLpr?.current?.y1 || '',
        y5: initialLpr?.current?.y5 || ''
      },
      history: clone(initialLpr?.history || [])
    },
    reportDraft: ''
  };

  const overrides = state.source.type === 'review-dataset'
    ? loadOverrides(repository, state.source.snapshotId, state.source.confirmedAt)
    : {};
  applyOverrides(state, overrides);
  const listeners = new Set<(state: FinancingStoreState, event: FinancingStoreEvent) => void>();

  function notify(event: FinancingStoreEvent): void {
    listeners.forEach(listener => {
      try {
        listener(state, event);
      } catch (error) {
        console.error('[融资 Store] 监听器执行失败', error);
      }
    });
  }

  function persist(preserveReportDraft = false): void {
    if (!preserveReportDraft) state.reportDraft = '';
    if (state.source.type !== 'review-dataset' || !state.source.snapshotId) return;
    repository.saveRevision({
      revisionId: `revision-${state.source.snapshotId}-${Date.now()}`,
      snapshotId: state.source.snapshotId,
      baseRevision: 1,
      sourceConfirmedAt: state.source.confirmedAt,
      changedAt: new Date().toISOString(),
      changedBy: 'local-user',
      reason: '页面人工编辑',
      state: {
        ledgers: Object.fromEntries(
          Object.entries(state.ledgers).map(([key, ledger]) => [key, ledger.rows])
        ),
        lpr: state.lpr,
        reportDraft: state.reportDraft
      }
    });
  }

  function findRow(ledger: string, id: unknown): FinancingRow | undefined {
    return state.ledgers[ledger]?.rows.find(row => row.__id === String(id));
  }

  function columnsFor(ledger: string, view = 'all'): FinancingColumn[] {
    const current = state.ledgers[ledger];
    if (!current) return [];
    if (view !== 'core') return current.columns;
    const allowed = new Set(CORE_FIELDS[ledger] || current.columns.map(column => column.key));
    return current.columns.filter(column => allowed.has(column.key));
  }

  function getLedger(ledger: string, view = 'all'): FinancingLedger & { allColumns: FinancingColumn[] } {
    const current = state.ledgers[ledger] || {
      label: ledger,
      fileName: ledger,
      columns: [],
      rows: []
    };
    return {
      label: current.label,
      fileName: current.fileName,
      columns: columnsFor(ledger, view),
      allColumns: current.columns,
      rows: current.rows
    };
  }

  function updateField(
    ledger: string,
    id: string,
    key: string,
    value: unknown,
    updateOptions: { silent?: boolean } = {}
  ): boolean {
    const row = findRow(ledger, id);
    if (!row) return false;
    const column = state.ledgers[ledger]?.columns.find(item => item.key === key);
    row[key] = column?.type === 'num'
      ? value === '' || value === '--' ? null : numberValue(value, 0)
      : String(value ?? '').trim();
    if (ledger === 'credit' && (key === 'creditLimit' || key === 'creditUsed')) {
      row.creditRemain = Math.max(0, numberValue(row.creditLimit) - numberValue(row.creditUsed));
    }
    if (!updateOptions.silent) {
      persist();
      notify({ type: 'update', ledger, id: row.__id, key });
    }
    return true;
  }

  function overwriteRows(ledger: string, rows: FinancingRow[]): void {
    const target = state.ledgers[ledger];
    if (!target) return;
    target.rows = normalizeRows(rows, target.columns, ledger);
    persist();
    notify({ type: 'overwrite', ledger });
  }

  function addRow(ledger: string, row: FinancingRow): FinancingRow | null {
    const target = state.ledgers[ledger];
    if (!target) return null;
    const index = target.rows.length + 1;
    const normalized = normalizeRows([{
      ...row,
      __id: row.__id || `${ledger}-${Date.now()}-${index}`
    }], target.columns, ledger)[0];
    target.rows.push(normalized);
    persist();
    notify({ type: 'add', ledger, id: normalized.__id });
    return normalized;
  }

  function removeRow(ledger: string, id: string): FinancingRow | null {
    const target = state.ledgers[ledger];
    if (!target) return null;
    const index = target.rows.findIndex(row => row.__id === String(id));
    if (index < 0) return null;
    const removed = target.rows.splice(index, 1)[0];
    persist();
    notify({ type: 'remove', ledger, id: removed.__id });
    return removed;
  }

  function setLprCurrent(patch: Partial<FinancingLprCurrent>): void {
    state.lpr.current = { ...state.lpr.current, ...patch };
    persist();
    notify({ type: 'lpr-edit' });
  }

  function updateLprCurrent(
    next: Partial<FinancingLprCurrent> & { y1?: string | number; y5?: string | number }
  ): void {
    const previous = clone(state.lpr.current);
    if (previous.date || previous.y1 || previous.y5) {
      state.lpr.history.unshift([previous.date, previous.y1, previous.y5, '上一执行利率，自动归档']);
    }
    state.lpr.current = {
      date: next.date || previous.date,
      y1: `${numberValue(next.y1).toFixed(2)}%`,
      y5: `${numberValue(next.y5).toFixed(2)}%`
    };
    persist();
    notify({ type: 'lpr-update' });
  }

  function updateLprHistory(index: number, row: unknown[]): void {
    if (!state.lpr.history[index]) return;
    state.lpr.history[index] = [0, 1, 2, 3].map(position => text(row[position]));
    persist();
    notify({ type: 'lpr-history-update', index });
  }

  function getReportDraft(): string {
    return state.reportDraft;
  }

  function setReportDraft(value: string): void {
    state.reportDraft = String(value || '');
    persist(true);
    notify({ type: 'report-draft-update' });
  }

  function getToday(): Date {
    const today = new Date(options.today || new Date());
    today.setHours(0, 0, 0, 0);
    return today;
  }

  function withinDays(value: unknown, days: number): boolean {
    const today = getToday();
    const date = new Date(String(value || ''));
    if (Number.isNaN(date.getTime())) return false;
    date.setHours(0, 0, 0, 0);
    return date >= today && date <= new Date(today.getTime() + days * DAY_MS);
  }

  function loanBalance(row: FinancingRow): number {
    return numberValue(row.balance == null ? row.amount : row.balance);
  }

  function getKpis(): FinancingKpis {
    const loans = state.ledgers.loans?.rows || [];
    const credits = state.ledgers.credit?.rows || [];
    const repayments = state.ledgers.repayment?.rows || [];
    const others = state.ledgers.others?.rows || [];
    const bonds = state.ledgers.bonds?.rows || [];
    const totalOutstanding = loans.reduce((sum, row) => sum + loanBalance(row), 0);
    const weightedCostRate = totalOutstanding
      ? loans.reduce((sum, row) => sum + loanBalance(row) * percent(row.rate), 0) / totalOutstanding
      : 0;
    const totalCredit = credits.reduce((sum, row) => sum + numberValue(row.creditLimit), 0);
    const today = getToday();
    const monthKey = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}`;
    const currentMonthDue = repayments
      .filter(row => dateKey(row.repaymentDate).startsWith(monthKey))
      .reduce((sum, row) => sum + (
        row.total != null
          ? numberValue(row.total)
          : numberValue(row.principal) + numberValue(row.interest)
      ), 0)
      + others
        .filter(row => dateKey(row.dueDate).startsWith(monthKey))
        .reduce((sum, row) => sum + numberValue(row.amount), 0)
      + bonds
        .filter(row => dateKey(row.dueDate).startsWith(monthKey))
        .reduce((sum, row) => sum + numberValue(row.payableInterest || row.balance || row.amount), 0);
    return { totalOutstanding, weightedCostRate, totalCredit, currentMonthDue };
  }

  function detailRow(row: FinancingRow, kind: 'principal' | 'interest' | 'other' | 'total'): string[] {
    const loan = findRow('loans', row.loanId || row.__id) || {};
    const amount = kind === 'principal'
      ? numberValue(row.principal)
      : kind === 'interest'
        ? numberValue(row.interest)
        : kind === 'other'
          ? numberValue(row.other || row.amount)
          : numberValue(row.total || row.principal || row.interest || row.amount);
    return [
      text(loan.unit || loan.entity, '--'),
      text(loan.bank || row.bank || row.creditor, '--'),
      text(row.type || row.category, '到期事项'),
      formatNumber(amount),
      text(row.repaymentDate || row.date || row.dueDate, '--')
    ];
  }

  function getAlerts(): FinancingAlerts {
    const repayments = state.ledgers.repayment?.rows || [];
    const others = state.ledgers.others?.rows || [];
    const bonds = state.ledgers.bonds?.rows || [];
    const today = getToday();
    const validRepayments = repayments.filter(row => /^\d{4}-\d{2}-\d{2}$/.test(dateKey(row.repaymentDate)));
    const upcoming = validRepayments.filter(row => new Date(String(row.repaymentDate)) >= today);
    const future = [...(upcoming.length ? upcoming : validRepayments)]
      .sort((left, right) => dateKey(left.repaymentDate).localeCompare(dateKey(right.repaymentDate)));
    const next = future[0];
    const principalRows = validRepayments.filter(row => withinDays(row.repaymentDate, 90) && numberValue(row.principal) > 0);
    const interestRows = validRepayments.filter(row => withinDays(row.repaymentDate, 30) && numberValue(row.interest) > 0);
    const otherRows: FinancingRow[] = [
      ...others.filter(row => withinDays(row.dueDate, 90)).map(row => ({ ...row, amount: numberValue(row.amount) })),
      ...bonds.filter(row => withinDays(row.dueDate, 90)).map(row => ({
        ...row,
        amount: numberValue(row.payableInterest || row.balance || row.amount),
        type: row.category || '债券兑付'
      }))
    ].sort((left, right) => dateKey(left.dueDate).localeCompare(dateKey(right.dueDate)));
    const principal = principalRows.reduce((sum, row) => sum + numberValue(row.principal), 0);
    const interest = interestRows.reduce((sum, row) => sum + numberValue(row.interest), 0);
    return {
      totals: { principal, interest, other: otherRows.length },
      nextDate: {
        title: '下一个到期日 · 明细',
        sub: next ? `${text(next.repaymentDate)} · ${text(next.bank, '--')}` : '暂无可识别到期事项',
        rows: next ? [detailRow(next, 'total')] : []
      },
      principal: {
        title: '到期本金 · 明细',
        sub: `未来 90 天内到期本金合计 ${formatNumber(principal)} 万元`,
        rows: principalRows.slice(0, 20).map(row => detailRow(row, 'principal'))
      },
      interest: {
        title: '到期利息 · 明细',
        sub: `未来 30 天内应付利息合计 ${formatNumber(interest)} 万元`,
        rows: interestRows.slice(0, 20).map(row => detailRow(row, 'interest'))
      },
      other: {
        title: '其他到期 · 明细',
        sub: `票据 / 信用证 / 其他兑付 · 共 ${otherRows.length} 笔`,
        rows: otherRows.slice(0, 20).map(row => detailRow(row, 'other'))
      }
    };
  }

  function validInstitution(value: unknown): boolean {
    const institution = text(value);
    return Boolean(institution) && !['--', '未识别银行', '未识别机构', '未提供'].includes(institution);
  }

  function hasMeaningfulCreditRow(row: FinancingRow): boolean {
    const hasDate = [row.creditStart, row.creditEnd].some(value => {
      const date = text(value);
      return Boolean(date) && !['--', '未提供'].includes(date);
    });
    const hasAmount = [row.creditLimit, row.creditUsed, row.creditRemain]
      .some(value => numberValue(value) !== 0);
    return validInstitution(row.creditBank) || hasDate || hasAmount;
  }

  function getBankExposure(): FinancingBankExposure[] {
    const credits = (state.ledgers.credit?.rows || [])
      .filter(row => hasMeaningfulCreditRow(row) && validInstitution(row.creditBank));
    const result = new Map<string, FinancingBankExposure>();
    credits.forEach(row => {
      const bank = text(row.creditBank);
      const used = numberValue(row.creditUsed);
      const limit = numberValue(row.creditLimit);
      const remain = row.creditRemain != null && row.creditRemain !== ''
        ? numberValue(row.creditRemain)
        : Math.max(0, limit - used);
      result.set(bank, { bank, used, remain, limit });
    });
    return [...result.values()].sort((left, right) => (
      right.used + right.remain - left.used - left.remain
    ));
  }

  function getEntityDistribution(): FinancingEntityDistribution[] {
    const result = new Map<string, number>();
    (state.ledgers.loans?.rows || []).forEach(row => {
      const entity = text(row.unit, '--');
      result.set(entity, (result.get(entity) || 0) + loanBalance(row));
    });
    (state.ledgers.bonds?.rows || []).forEach(row => {
      const entity = text(row.issuer, '--');
      result.set(entity, (result.get(entity) || 0) + numberValue(row.balance || row.amount));
    });
    return [...result.entries()]
      .map(([entity, amount]) => ({ entity, amount }))
      .sort((left, right) => right.amount - left.amount);
  }

  function getInterest(period = 'month'): FinancingInterestData {
    const factor = ({ month: 1, quarter: 3, half: 6, year: 12 } as Record<string, number>)[period] || 1;
    const count = ({ month: 6, quarter: 4, half: 3, year: 3 } as Record<string, number>)[period] || 6;
    const labels = ({
      month: ['本月', '+1月', '+2月', '+3月', '+4月', '+5月'],
      quarter: ['本季', '+1季', '+2季', '+3季'],
      half: ['上半年', '下半年', '+1年上半年'],
      year: ['本年', '+1年', '+2年']
    } as Record<string, string[]>)[period] || [];
    const bankValues: Record<string, number> = {};
    (state.ledgers.loans?.rows || [])
      .filter(row => validInstitution(row.bank) && loanBalance(row) !== 0)
      .forEach(row => {
        const bank = text(row.bank);
        const monthly = loanBalance(row) * percent(row.rate) / 100 / 12;
        bankValues[bank] = (bankValues[bank] || 0) + monthly;
      });
    const banks = Object.fromEntries(
      Object.entries(bankValues)
        .sort((left, right) => right[1] - left[1])
        .map(([bank, value]) => [
          bank,
          Array<number>(count).fill(Number((value * factor).toFixed(2)))
        ])
    );
    const total = Object.values(bankValues).reduce((sum, value) => sum + value, 0) * factor;
    return {
      x: labels.slice(0, count),
      total: Array<number>(count).fill(Number(total.toFixed(2))),
      banks
    };
  }

  function getCreditSummary(): FinancingCreditSummary {
    const rows = (state.ledgers.credit?.rows || []).filter(hasMeaningfulCreditRow);
    const total = rows.reduce((sum, row) => sum + numberValue(row.creditLimit), 0);
    const used = rows.reduce((sum, row) => sum + numberValue(row.creditUsed), 0);
    const remain = rows.reduce((sum, row) => sum + (
      row.creditRemain == null
        ? Math.max(0, numberValue(row.creditLimit) - numberValue(row.creditUsed))
        : numberValue(row.creditRemain)
    ), 0);
    return { count: rows.length, total, used, remain, rows };
  }

  function refreshFromModel(
    nextModel: FinancingDomainModel | null,
    nextDataset: Record<string, unknown> | null = null,
    nextSourceType: FinancingStoreState['source']['type'] = nextModel ? 'review-dataset' : 'empty',
    nextLpr?: Partial<FinancingLprState>,
    nextSnapshotId = ''
  ): void {
    // 上传确认回流：用新模型原地重建各台账，保留页面已持有的列配置。
    const nextRowsByLedger = modelRows(nextModel, tabs);
    Object.keys(tabs).forEach(key => {
      const config = tabs[key];
      const current = state.ledgers[key];
      const columns = current?.columns || clone(config.columns);
      state.ledgers[key] = {
        label: current?.label || config.label || key,
        fileName: current?.fileName || config.fileName || config.label || key,
        columns,
        rows: normalizeRows(nextRowsByLedger[key] || [], columns, key)
      };
    });
    state.source = {
      type: nextSourceType,
      snapshotId: nextSnapshotId
        || (nextSourceType === 'review-dataset' ? financingSnapshotId(text(nextDataset?.confirmedAt)) : ''),
      confirmedAt: text(nextDataset?.confirmedAt),
      dataset: clone(nextDataset)
    };
    if (nextLpr?.current) state.lpr.current = clone(nextLpr.current);
    if (nextLpr?.history) state.lpr.history = clone(nextLpr.history);
    state.reportDraft = '';
    // 同一次确认数据的手动覆盖（台账修改、LPR 修改、报告草稿）继续生效。
    applyOverrides(state, nextSourceType === 'review-dataset'
      ? loadOverrides(repository, state.source.snapshotId, state.source.confirmedAt)
      : {});
    notify({ type: 'refresh' });
  }

  function subscribe(
    listener: (state: FinancingStoreState, event: FinancingStoreEvent) => void
  ): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
  }

  return {
    getState: () => state,
    getLedger,
    getKpis,
    getAlerts,
    getBankExposure,
    getEntityDistribution,
    getInterest,
    getCreditSummary,
    getLpr: () => state.lpr,
    formatCell,
    updateField,
    overwriteRows,
    addRow,
    removeRow,
    setLprCurrent,
    updateLprCurrent,
    updateLprHistory,
    getReportDraft,
    setReportDraft,
    refreshFromModel,
    subscribe,
    storageKey: OVERRIDE_KEY,
    repositoryKey: 'financing.local'
  };
}

function loadOverrides(
  repository: FinancingRepository,
  snapshotId: string,
  sourceConfirmedAt: string
): FinancingOverrides {
  if (!snapshotId) return {};
  const revision = repository.loadRevision(snapshotId);
  if (!revision) return {};
  if (
    revision.sourceConfirmedAt
    && sourceConfirmedAt
    && revision.sourceConfirmedAt !== sourceConfirmedAt
  ) return {};
  return {
    snapshotId: revision.snapshotId,
    sourceConfirmedAt: revision.sourceConfirmedAt || sourceConfirmedAt,
    ledgers: normalizeOverrideLedgers(revision.state.ledgers),
    lpr: normalizeOverrideLpr(revision.state.lpr),
    reportDraft: typeof revision.state.reportDraft === 'string' ? revision.state.reportDraft : ''
  };
}

function applyOverrides(state: FinancingStoreState, overrides: FinancingOverrides): void {
  Object.entries(overrides.ledgers || {}).forEach(([ledger, rows]) => {
    const target = state.ledgers[ledger];
    if (!target) return;
    const byId = new Map(rows.map(row => [text(row.__id || row.id), row]));
    const baseIds = new Set(target.rows.map(row => text(row.__id)));
    target.rows = target.rows.map(row => {
      const override = byId.get(text(row.__id));
      return override ? { ...row, ...clone(override), __id: row.__id } : row;
    });
    rows
      .filter(row => !baseIds.has(text(row.__id || row.id)))
      .forEach(row => target.rows.push(clone(row)));
  });
  if (overrides.lpr?.current) {
    state.lpr.current = { ...state.lpr.current, ...overrides.lpr.current };
  }
  if (overrides.lpr?.history) state.lpr.history = clone(overrides.lpr.history);
  if (typeof overrides.reportDraft === 'string') state.reportDraft = overrides.reportDraft;
}

function normalizeOverrideLedgers(value: unknown): Record<string, FinancingRow[]> | undefined {
  if (!isRecord(value)) return undefined;
  const result: Record<string, FinancingRow[]> = {};
  Object.entries(value).forEach(([key, rows]) => {
    if (!Array.isArray(rows)) return;
    result[key] = rows.filter(isRecord).map(row => ({ ...row }));
  });
  return result;
}

function normalizeOverrideLpr(value: unknown): Partial<FinancingLprState> | undefined {
  if (!isRecord(value)) return undefined;
  const result: Partial<FinancingLprState> = {};
  if (isRecord(value.current)) {
    result.current = {
      date: text(value.current.date),
      y1: text(value.current.y1),
      y5: text(value.current.y5)
    };
  }
  if (Array.isArray(value.history)) {
    result.history = value.history
      .filter(Array.isArray)
      .map(row => row.map(item => text(item)));
  }
  return result;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
