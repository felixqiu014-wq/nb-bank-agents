// 融资管理统一数据 Store：页面修改写入 overrides，上传快照保持只读。

import { localFinancingRepository, financingSnapshotId } from './local-financing-repository';
import type { FinancingRepository } from './financing-repository';
import type {
  FinancingAlerts,
  FinancingAlertDetail,
  FinancingBankBalance,
  FinancingBankExposure,
  FinancingCard,
  FinancingColumn,
  FinancingCreditSummary,
  FinancingDomainModel,
  FinancingEntityDistribution,
  FinancingInterestData,
  FinancingKpis,
  FinancingLedger,
  FinancingLedgerConfig,
  FinancingLiborCurrent,
  FinancingLprCurrent,
  FinancingLprState,
  FinancingMaturityDistribution,
  FinancingMaturityPoint,
  FinancingProductLedger,
  FinancingProductsResult,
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

const OVERRIDE_KEY = 'bon_financing_overrides_v3';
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
      // 关联键：优先取业务单号（与贷款行 contractNo/financingBusinessNo 匹配），
      // 缺失时退回 item.loanId / item.id。
      loanId: text(
        item.sourceRecord?.financingBusinessNo
        ?? item.loanId
        ?? item.sourceRecord?.contractNo
        ?? item.id
      ),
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
      history: clone(initialLpr?.history || []),
      libor: {
        current: {
          date: initialLpr?.libor?.current?.date || '',
          on1m: initialLpr?.libor?.current?.on1m || '',
          on3m: initialLpr?.libor?.current?.on3m || '',
          on6m: initialLpr?.libor?.current?.on6m || '',
          on12m: initialLpr?.libor?.current?.on12m || ''
        },
        history: clone(initialLpr?.libor?.history || [])
      }
    },
    reportDraft: '',
    entityFilter: []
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
      rows: current.rows.filter(entityAllowed)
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

  /* ---------- F-12 LIBOR 外币利率 ---------- */
  function setLiborCurrent(patch: Partial<FinancingLiborCurrent>): void {
    state.lpr.libor.current = { ...state.lpr.libor.current, ...patch };
    persist();
    notify({ type: 'libor-update' });
  }

  function replaceLibor(current: FinancingLiborCurrent, history: string[][]): void {
    state.lpr.libor.current = {
      date: text(current.date),
      on1m: text(current.on1m),
      on3m: text(current.on3m),
      on6m: text(current.on6m),
      on12m: text(current.on12m)
    };
    state.lpr.libor.history = (history || [])
      .filter(Array.isArray)
      .map(row => row.map(item => text(item)));
    persist();
    notify({ type: 'libor-update' });
  }

  function updateLiborHistory(index: number, row: unknown[]): void {
    if (!state.lpr.libor.history[index]) return;
    state.lpr.libor.history[index] = [0, 1, 2, 3, 4, 5].map(position => text(row[position]));
    persist();
    notify({ type: 'libor-history-update', index });
  }

  function getReportDraft(): string {
    return state.reportDraft;
  }

  function setReportDraft(value: string): void {
    state.reportDraft = String(value || '');
    persist(true);
    notify({ type: 'report-draft-update' });
  }

  /* ---------- F-01 主体筛选 ---------- */
  /** 判断某行是否属于当前选中的主体范围。
   *  - 常规行：直接取 entity/unit/issuer/creditEntity
   *  - 还款计划行：无主体字段，通过 loanId 关联到贷款行取主体（数据联动关键）
   */
  function rowEntity(row: FinancingRow): string {
    return text(row.entity ?? row.unit ?? row.issuer ?? row.creditEntity);
  }

  function entityAllowed(row: FinancingRow): boolean {
    if (!state.entityFilter.length) return true;
    let entity = rowEntity(row);
    // 还款计划：通过 loanId/contractNo 关联贷款行取主体
    if (!entity && row.loanId != null) {
      const loan = (state.ledgers.loans?.rows || []).find(item =>
        text(item.__id) === text(row.loanId)
        || text(item.contractNo) === text(row.loanId)
        || text(item.id) === text(row.loanId)
        || text(item.sourceRecord?.financingBusinessNo) === text(row.loanId)
        || text(item.sourceRecord?.contractNo) === text(row.loanId)
      );
      if (loan) entity = rowEntity(loan);
    }
    return state.entityFilter.includes(entity);
  }

  function setEntityFilter(ids: string[]): void {
    state.entityFilter = Array.isArray(ids) ? ids.filter(Boolean) : [];
    notify({ type: 'entity-filter', ids: state.entityFilter });
  }

  /** F-04 台账手动调整后点「刷新」：通知所有派生视图（图表/卡片）同步重算。 */
  function refreshDerived(): void {
    notify({ type: 'refresh' });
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
    const loans = (state.ledgers.loans?.rows || []).filter(entityAllowed);
    const credits = (state.ledgers.credit?.rows || []).filter(entityAllowed);
    const repayments = (state.ledgers.repayment?.rows || []).filter(entityAllowed);
    const others = (state.ledgers.others?.rows || []).filter(entityAllowed);
    const bonds = (state.ledgers.bonds?.rows || []).filter(entityAllowed);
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
    const repayments = (state.ledgers.repayment?.rows || []).filter(entityAllowed);
    const others = (state.ledgers.others?.rows || []).filter(entityAllowed);
    const bonds = (state.ledgers.bonds?.rows || []).filter(entityAllowed);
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

  /* ---------- F-02 统计卡片（8 卡） ---------- */
  /** 生成相对当前月份偏移 offset 个月的 yyyy-MM 键。 */
  function monthKey(offset: number): string {
    const today = getToday();
    const date = new Date(today.getFullYear(), today.getMonth() + offset, 1);
    const pad = (item: number): string => String(item).padStart(2, '0');
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}`;
  }

  function cardDetail(title: string, sub: string, rows: string[][]): FinancingAlertDetail {
    return { title, sub, rows };
  }

  /** 贷款/债券/票据的融资余额合计（含信用证、国际证、国内证）。 */
  function totalFinancingBalance(): number {
    const loans = (state.ledgers.loans?.rows || []).filter(entityAllowed);
    const bonds = (state.ledgers.bonds?.rows || []).filter(entityAllowed);
    const others = (state.ledgers.others?.rows || []).filter(entityAllowed);
    return loans.reduce((sum, row) => sum + loanBalance(row), 0)
      + bonds.reduce((sum, row) => sum + numberValue(row.balance || row.amount), 0)
      + others.reduce((sum, row) => sum + numberValue(row.amount || row.exposure), 0);
  }

  function getFinanceCards(): FinancingCard[] {
    const loans = (state.ledgers.loans?.rows || []).filter(entityAllowed);
    const others = (state.ledgers.others?.rows || []).filter(entityAllowed);
    const repayments = (state.ledgers.repayment?.rows || []).filter(entityAllowed);
    const credits = (state.ledgers.credit?.rows || []).filter(entityAllowed);
    const thisMonth = monthKey(0);
    const nextMonth = monthKey(1);

    // 融资余额 = 贷款余额 + 债券余额 + 票据/信用证等
    const balance = totalFinancingBalance();
    // 可用余额 = 授信总额 - 融资余额
    const creditTotal = credits.reduce((sum, row) => sum + numberValue(row.creditLimit), 0);
    const available = Math.max(0, creditTotal - balance);

    // 本月 / 下月应付利息（来自还款计划中的利息行）
    const interestRows = (month: string): FinancingRow[] => repayments
      .filter(row => dateKey(row.repaymentDate).startsWith(month))
      .filter(row => numberValue(row.interest) > 0 || /利息|付息/.test(text(row.type)));
    const interestThisRows = interestRows(thisMonth);
    const interestNextRows = interestRows(nextMonth);
    const interestThis = interestThisRows.reduce((sum, row) => sum + numberValue(row.interest), 0);
    const interestNext = interestNextRows.reduce((sum, row) => sum + numberValue(row.interest), 0);

    // 本月 / 下月到期贷款（按下次还本日期，缺省退回实际到期日）
    const loanDueRows = (month: string): FinancingRow[] => loans
      .filter(row => {
        const nextKey = dateKey(row.nextPrincipalDate);
        const dueKey = dateKey(row.dueDate);
        const key = nextKey && nextKey !== '--' ? nextKey : dueKey;
        return key && key.startsWith(month);
      });
    const loanThisRows = loanDueRows(thisMonth);
    const loanNextRows = loanDueRows(nextMonth);
    const loanDueThis = loanThisRows.reduce((sum, row) => sum + loanBalance(row), 0);
    const loanDueNext = loanNextRows.reduce((sum, row) => sum + loanBalance(row), 0);

    // 本月 / 下月应付票据（票据/信用证到期）
    const billDueRows = (month: string): FinancingRow[] => others
      .filter(row => dateKey(row.dueDate).startsWith(month));
    const billThisRows = billDueRows(thisMonth);
    const billNextRows = billDueRows(nextMonth);
    const billDueThis = billThisRows.reduce((sum, row) => sum + numberValue(row.amount), 0);
    const billDueNext = billNextRows.reduce((sum, row) => sum + numberValue(row.amount), 0);

    // 明细行格式：[主体, 银行/机构, 类型, 金额(万), 到期日]
    const detailOf = (rows: FinancingRow[], kind: 'loan' | 'bill' | 'interest'): string[][] =>
      rows.slice(0, 30).map(row => ({
        loan: [
          text(row.unit || row.entity, '--'),
          text(row.bank, '--'),
          text(row.category, '贷款'),
          formatNumber(loanBalance(row)),
          text(row.dueDate, '--')
        ],
        bill: [
          text(row.unit || row.entity, '--'),
          text(row.creditor || row.bank, '--'),
          text(row.category, '票据/信用证'),
          formatNumber(numberValue(row.amount)),
          text(row.dueDate, '--')
        ],
        interest: [
          text(row.unit || row.entity || '--'),
          text(row.bank || row.creditor, '--'),
          text(row.type || '利息', '利息'),
          formatNumber(numberValue(row.interest)),
          text(row.repaymentDate, '--')
        ]
      }[kind]));

    /** 构建透视图分组：按维度聚合 + 分组内明细（下钻）。 */
    const buildPivot = (
      dimension: string,
      rows: FinancingRow[],
      getGroup: (row: FinancingRow) => string,
      getAmount: (row: FinancingRow) => number,
      toRow: (row: FinancingRow) => string[]
    ): FinancingCard['pivot'] => {
      const groups = new Map<string, { name: string; value: number; rows: string[][] }>();
      rows.forEach(row => {
        const name = text(getGroup(row), '--');
        const amount = getAmount(row);
        const group = groups.get(name) || { name, value: 0, rows: [] };
        group.value += amount;
        group.rows.push(toRow(row));
        groups.set(name, group);
      });
      const total = [...groups.values()].reduce((sum, group) => sum + group.value, 0);
      return {
        dimension,
        groups: [...groups.values()]
          .sort((left, right) => right.value - left.value)
          .map(group => ({
            ...group,
            percent: total ? Number(((group.value / total) * 100).toFixed(1)) : 0
          }))
      };
    };

    return [
      {
        key: 'balance',
        title: '融资余额（总欠款金额）',
        value: balance,
        unit: '万元',
        tip: '所有融资的当前余额总和（含未偿付的信用证、国际证、国内证等）',
        detail: cardDetail(
          '融资余额 · 明细',
          `当前融资余额合计 ${formatNumber(balance)} 万元，点击穿透到各子公司/板块明细`,
          detailOf([...loans, ...others], 'loan')
        ),
        pivot: buildPivot(
          '按业务单位',
          [...loans, ...others],
          row => text(row.unit || row.entity, '--'),
          row => loanBalance(row),
          row => ({
            loan: [
              text(row.unit || row.entity, '--'),
              text(row.bank, '--'),
              text(row.category, '贷款'),
              formatNumber(loanBalance(row)),
              text(row.dueDate, '--')
            ],
            bill: [
              text(row.unit || row.entity, '--'),
              text(row.creditor || row.bank, '--'),
              text(row.category, '票据/信用证'),
              formatNumber(numberValue(row.amount)),
              text(row.dueDate, '--')
            ]
          }[row.__id?.startsWith('instrument') || /票据|信用证|承兑/.test(text(row.category)) ? 'bill' : 'loan'])
        )
      },
      {
        key: 'interestMonth',
        title: '本月应付利息总额',
        value: interestThis,
        unit: '万元',
        hint: '如已支付请忽略',
        detail: cardDetail('本月应付利息 · 明细', `本月应付利息合计 ${formatNumber(interestThis)} 万元`, detailOf(interestThisRows, 'interest')),
        pivot: buildPivot(
          '按业务单位',
          interestThisRows,
          row => text(row.unit || row.entity, '--'),
          row => numberValue(row.interest),
          row => [
            text(row.unit || row.entity, '--'),
            text(row.bank || row.creditor, '--'),
            text(row.type || '利息', '利息'),
            formatNumber(numberValue(row.interest)),
            text(row.repaymentDate, '--')
          ]
        )
      },
      {
        key: 'loanDueMonth',
        title: '本月到期贷款明细',
        value: loanDueThis,
        unit: '万元',
        hint: '如已兑付请忽略',
        detail: cardDetail('本月到期贷款 · 明细', `本月到期贷款合计 ${formatNumber(loanDueThis)} 万元`, detailOf(loanThisRows, 'loan')),
        pivot: buildPivot(
          '按业务单位',
          loanThisRows,
          row => text(row.unit || row.entity, '--'),
          row => loanBalance(row),
          row => [
            text(row.unit || row.entity, '--'),
            text(row.bank, '--'),
            text(row.category, '贷款'),
            formatNumber(loanBalance(row)),
            text(row.dueDate, '--')
          ]
        )
      },
      {
        key: 'billDueMonth',
        title: '本月应付票证明细',
        value: billDueThis,
        unit: '万元',
        hint: '如已兑付请忽略',
        detail: cardDetail('本月应付票据 · 明细', `本月到期票据合计 ${formatNumber(billDueThis)} 万元`, detailOf(billThisRows, 'bill')),
        pivot: buildPivot(
          '按票据类型',
          billThisRows,
          row => text(row.category, '票据/信用证'),
          row => numberValue(row.amount),
          row => [
            text(row.unit || row.entity, '--'),
            text(row.creditor || row.bank, '--'),
            text(row.category, '票据/信用证'),
            formatNumber(numberValue(row.amount)),
            text(row.dueDate, '--')
          ]
        )
      },
      {
        key: 'available',
        title: '可用余额',
        value: available,
        unit: '万元',
        tip: '授信总额 - 融资余额',
        detail: cardDetail('可用余额 · 明细', `授信总额 ${formatNumber(creditTotal)} 万元 - 融资余额 ${formatNumber(balance)} 万元`, [
          ['授信总额', '--', '--', formatNumber(creditTotal), '--'],
          ['融资余额', '--', '--', formatNumber(balance), '--'],
          ['可用余额', '--', '--', formatNumber(available), '--']
        ])
      },
      {
        key: 'interestNext',
        title: '下个月应付利息总额',
        value: interestNext,
        unit: '万元',
        hint: '如已支付请忽略',
        detail: cardDetail('下月应付利息 · 明细', `下月应付利息合计 ${formatNumber(interestNext)} 万元`, detailOf(interestNextRows, 'interest')),
        pivot: buildPivot(
          '按业务单位',
          interestNextRows,
          row => text(row.unit || row.entity, '--'),
          row => numberValue(row.interest),
          row => [
            text(row.unit || row.entity, '--'),
            text(row.bank || row.creditor, '--'),
            text(row.type || '利息', '利息'),
            formatNumber(numberValue(row.interest)),
            text(row.repaymentDate, '--')
          ]
        )
      },
      {
        key: 'loanDueNext',
        title: '下月到期贷款明细',
        value: loanDueNext,
        unit: '万元',
        hint: '如已兑付请忽略',
        detail: cardDetail('下月到期贷款 · 明细', `下月到期贷款合计 ${formatNumber(loanDueNext)} 万元`, detailOf(loanNextRows, 'loan')),
        pivot: buildPivot(
          '按业务单位',
          loanNextRows,
          row => text(row.unit || row.entity, '--'),
          row => loanBalance(row),
          row => [
            text(row.unit || row.entity, '--'),
            text(row.bank, '--'),
            text(row.category, '贷款'),
            formatNumber(loanBalance(row)),
            text(row.dueDate, '--')
          ]
        )
      },
      {
        key: 'billDueNext',
        title: '下月到期票证明细',
        value: billDueNext,
        unit: '万元',
        hint: '如已兑付请忽略',
        detail: cardDetail('下月到期票据 · 明细', `下月到期票据合计 ${formatNumber(billDueNext)} 万元`, detailOf(billNextRows, 'bill')),
        pivot: buildPivot(
          '按票据类型',
          billNextRows,
          row => text(row.category, '票据/信用证'),
          row => numberValue(row.amount),
          row => [
            text(row.unit || row.entity, '--'),
            text(row.creditor || row.bank, '--'),
            text(row.category, '票据/信用证'),
            formatNumber(numberValue(row.amount)),
            text(row.dueDate, '--')
          ]
        )
      }
    ];
  }

  /* ---------- F-07 未来半年融资到期分布 ---------- */
  /** 产品类型归一化：映射到修改意见的展示口径（本币/外币）。 */
  function normalizeProductType(category: string, ccy: string): string {
    const value = text(category);
    const isLocal = ccy === '人民币' || ccy === 'CNY' || ccy === 'RMB';
    if (/流动|流贷|短贷|经营贷/i.test(value)) return '流动贷款';
    if (/项目|项目贷|基建/i.test(value)) return '项目贷款';
    if (/承兑|银承|商票|承兑汇票/i.test(value)) return '银行承兑汇票';
    if (/国内证|国内信用证/i.test(value)) return '国内证';
    if (/保函|融资性保函|履约保函/i.test(value)) return '融资性保函';
    if (/国际证|国际信用证|远期证/i.test(value)) return '国际证';
    if (/押汇|出口押汇|进口押汇/i.test(value)) return '押汇';
    if (/外币贷款|外汇贷款/i.test(value)) return '外币贷款';
    if (/票据|商承|财司票/i.test(value)) return '银行承兑汇票';
    if (/债券/i.test(value)) return '债券';
    if (/信用证|信用证项下/i.test(value)) return isLocal ? '国内证' : '国际证';
    return isLocal ? '流动贷款' : '外币贷款';
  }

  function isLocalCcy(ccy: unknown): boolean {
    const value = text(ccy);
    return value === '人民币' || value === 'CNY' || value === 'RMB' || value === '';
  }

  function getMaturityDistribution(): FinancingMaturityDistribution {
    const today = getToday();
    const months: FinancingMaturityPoint[] = [];
    for (let offset = 1; offset <= 6; offset += 1) {
      const date = new Date(today.getFullYear(), today.getMonth() + offset, 1);
      const pad = (item: number): string => String(item).padStart(2, '0');
      months.push({
        month: `${date.getFullYear()}-${pad(date.getMonth() + 1)}`,
        label: `${date.getMonth() + 1}月`,
        local: 0,
        foreign: 0,
        localByType: {},
        foreignByType: {}
      });
    }
    const localTypes = new Set<string>();
    const foreignTypes = new Set<string>();

    const addDue = (row: FinancingRow, monthKey: string, amount: number): void => {
      const point = months.find(item => item.month === monthKey);
      if (!point || amount <= 0) return;
      const ccy = text(row.ccy);
      const type = normalizeProductType(text(row.category), ccy);
      if (isLocalCcy(ccy)) {
        point.local += amount;
        point.localByType[type] = (point.localByType[type] || 0) + amount;
        localTypes.add(type);
      } else {
        point.foreign += amount;
        point.foreignByType[type] = (point.foreignByType[type] || 0) + amount;
        foreignTypes.add(type);
      }
    };

    (state.ledgers.loans?.rows || []).filter(entityAllowed).forEach(row => {
      // 到期分布优先看「下次还本日期」（近期应还），缺失时退回实际到期日。
      const nextKey = dateKey(row.nextPrincipalDate);
      const dueKey = dateKey(row.dueDate);
      const key = (nextKey && nextKey !== '--' ? nextKey : dueKey);
      if (!key || key === '--') return;
      addDue(row, key.slice(0, 7), loanBalance(row));
    });
    (state.ledgers.bonds?.rows || []).filter(entityAllowed).forEach(row => {
      const key = dateKey(row.dueDate);
      if (!key || key === '--') return;
      addDue(row, key.slice(0, 7), numberValue(row.balance || row.amount));
    });
    (state.ledgers.others?.rows || []).filter(entityAllowed).forEach(row => {
      const key = dateKey(row.dueDate);
      if (!key || key === '--') return;
      addDue(row, key.slice(0, 7), numberValue(row.amount));
    });

    return {
      points: months,
      localTypes: [...localTypes],
      foreignTypes: [...foreignTypes]
    };
  }

  /* ---------- F-03 产品分类台账（本币/外币上下双区） ---------- */
  function buildProductLedger(ccy: 'local' | 'foreign'): FinancingProductLedger {
    const byType = new Map<string, FinancingRow[]>();
    const addRow = (row: FinancingRow): void => {
      const rowCcy = text(row.ccy);
      const local = isLocalCcy(rowCcy);
      if ((ccy === 'local' && !local) || (ccy === 'foreign' && local)) return;
      const type = normalizeProductType(text(row.category), rowCcy);
      const list = byType.get(type) || [];
      list.push(row);
      byType.set(type, list);
    };

    (state.ledgers.loans?.rows || []).filter(entityAllowed).forEach(addRow);
    (state.ledgers.bonds?.rows || []).filter(entityAllowed).forEach(addRow);
    (state.ledgers.others?.rows || []).filter(entityAllowed).forEach(addRow);

    // 按修改意见的产品顺序排列：本币 流动贷款/项目贷款/银承/国内证/保函，外币 外币贷款/押汇/国际证
    const localOrder = ['流动贷款', '项目贷款', '银行承兑汇票', '国内证', '融资性保函'];
    const foreignOrder = ['外币贷款', '押汇', '国际证'];
    const order = ccy === 'local' ? localOrder : foreignOrder;
    const types = order
      .filter(type => byType.has(type))
      .map(type => {
        const rows = byType.get(type) || [];
        const total = rows.reduce((sum, row) => sum + (
          numberValue(row.balance != null ? row.balance : row.amount)
        ), 0);
        return { type, rows, total };
      });

    return {
      ccy,
      label: ccy === 'local' ? '本币明细' : '外币明细',
      visible: types.length > 0,
      types
    };
  }

  function getFinancingProducts(): FinancingProductsResult {
    return {
      local: buildProductLedger('local'),
      foreign: buildProductLedger('foreign')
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

  function getBankBalanceDistribution(): FinancingBankBalance[] {
    const result = new Map<string, number>();
    (state.ledgers.loans?.rows || []).filter(entityAllowed).forEach(row => {
      const bank = text(row.bank, '--');
      if (bank === '--') return;
      result.set(bank, (result.get(bank) || 0) + loanBalance(row));
    });
    (state.ledgers.others?.rows || []).filter(entityAllowed).forEach(row => {
      const bank = text(row.creditor || row.bank, '--');
      if (bank === '--') return;
      result.set(bank, (result.get(bank) || 0) + numberValue(row.amount));
    });
    return [...result.entries()]
      .map(([bank, balance]) => ({ bank, balance }))
      .sort((left, right) => right.balance - left.balance);
  }

  function getBankExposure(): FinancingBankExposure[] {
    const credits = (state.ledgers.credit?.rows || [])
      .filter(entityAllowed)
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
    (state.ledgers.loans?.rows || []).filter(entityAllowed).forEach(row => {
      const entity = text(row.unit, '--');
      result.set(entity, (result.get(entity) || 0) + loanBalance(row));
    });
    (state.ledgers.bonds?.rows || []).filter(entityAllowed).forEach(row => {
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
      .filter(entityAllowed)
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
    const rows = (state.ledgers.credit?.rows || [])
      .filter(entityAllowed)
      .filter(hasMeaningfulCreditRow);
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
    if (nextLpr?.libor) state.lpr.libor = clone(nextLpr.libor);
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
    getFinanceCards,
    getBankExposure,
    getBankBalanceDistribution,
    getEntityDistribution,
    getInterest,
    getMaturityDistribution,
    getFinancingProducts,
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
    setLiborCurrent,
    replaceLibor,
    updateLiborHistory,
    getReportDraft,
    setReportDraft,
    setEntityFilter,
    refreshDerived,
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
  if (overrides.lpr?.libor) {
    if (overrides.lpr.libor.current) {
      state.lpr.libor.current = { ...state.lpr.libor.current, ...overrides.lpr.libor.current };
    }
    if (overrides.lpr.libor.history) state.lpr.libor.history = clone(overrides.lpr.libor.history);
  }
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
  // F-12 LIBOR 外币利率
  if (isRecord(value.libor)) {
    const libor: FinancingLprState['libor'] = { current: {
      date: '', on1m: '', on3m: '', on6m: '', on12m: ''
    }, history: [] };
    if (isRecord(value.libor.current)) {
      libor.current = {
        date: text(value.libor.current.date),
        on1m: text(value.libor.current.on1m),
        on3m: text(value.libor.current.on3m),
        on6m: text(value.libor.current.on6m),
        on12m: text(value.libor.current.on12m)
      };
    }
    if (Array.isArray(value.libor.history)) {
      libor.history = value.libor.history
        .filter(Array.isArray)
        .map(row => row.map(item => text(item)));
    }
    result.libor = libor;
  }
  return result;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
