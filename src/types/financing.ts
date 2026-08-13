export type FinancingCell = string | number | null | undefined;
export type FinancingLedgerKey = 'loans' | 'bonds' | 'others' | 'credit' | 'repayment';
export type FinancingAlertKey = 'nextDate' | 'principal' | 'interest' | 'other';
export type FinancingUploadSource = 'sheet' | 'contract' | 'other' | 'lpr' | 'report-template';
export type FinancingModalKey = 'detailModal' | 'reportModal';

export interface FinancingColumn {
  key: string;
  label: string;
  type?: 'num' | 'date' | 'text' | string;
  editable?: boolean;
  [key: string]: unknown;
}

/** 页面台账行：业务单元格只允许标量，来源快照单独存放。 */
export interface FinancingRow {
  __id?: string;
  id?: FinancingCell;
  seq?: FinancingCell;
  unit?: FinancingCell;
  entity?: FinancingCell;
  issuer?: FinancingCell;
  bank?: FinancingCell;
  creditor?: FinancingCell;
  contractNo?: FinancingCell;
  category?: FinancingCell;
  type?: FinancingCell;
  amount?: FinancingCell;
  balance?: FinancingCell;
  rate?: FinancingCell;
  creditBank?: FinancingCell;
  creditLimit?: FinancingCell;
  creditUsed?: FinancingCell;
  creditRemain?: FinancingCell;
  creditStart?: FinancingCell;
  creditEnd?: FinancingCell;
  repaymentDate?: FinancingCell;
  date?: FinancingCell;
  dueDate?: FinancingCell;
  principal?: FinancingCell;
  interest?: FinancingCell;
  other?: FinancingCell;
  total?: FinancingCell;
  payableInterest?: FinancingCell;
  loanId?: FinancingCell;
  sourceRecord?: Record<string, FinancingCell>;
  [key: string]: unknown;
}

export interface FinancingLedgerConfig {
  label: string;
  fileName: string;
  columns: FinancingColumn[];
  rows: FinancingRow[];
}

export interface FinancingLedger extends FinancingLedgerConfig {
  allColumns?: FinancingColumn[];
}

export interface FinancingLprCurrent {
  date: string;
  y1: string;
  y5: string;
}

export interface FinancingLprState {
  current: FinancingLprCurrent;
  history: string[][];
}

export interface FinancingStoreEvent {
  type: string;
  [key: string]: unknown;
}

export interface FinancingStoreState {
  version: number;
  source: {
    type: 'review-dataset' | 'empty';
    snapshotId: string;
    confirmedAt: string;
    dataset: unknown;
  };
  ledgers: Record<string, FinancingLedger>;
  lpr: FinancingLprState;
  /** 当前快照对应的人工 / AI 采纳报告草稿；空字符串表示尚未生成。 */
  reportDraft: string;
}

export interface FinancingKpis {
  totalOutstanding: number;
  weightedCostRate: number;
  totalCredit: number;
  currentMonthDue: number;
}

export interface FinancingAlertDetail {
  title: string;
  sub: string;
  rows: string[][];
}

export interface FinancingAlerts {
  totals: {
    principal: number;
    interest: number;
    other: number;
  };
  nextDate: FinancingAlertDetail;
  principal: FinancingAlertDetail;
  interest: FinancingAlertDetail;
  other: FinancingAlertDetail;
}

export interface FinancingBankExposure {
  bank: string;
  used: number;
  remain: number;
  limit: number;
}

export interface FinancingEntityDistribution {
  entity: string;
  amount: number;
}

export interface FinancingInterestData {
  x: string[];
  total: number[];
  banks: Record<string, number[]>;
}

export interface FinancingCreditSummary {
  count: number;
  total: number;
  used: number;
  remain: number;
  rows: FinancingRow[];
}

/* ---------- 融资领域模型（由上传审阅数据经 Mapper 构建，纯数据） ---------- */

export interface FinancingModelSource {
  [key: string]: string | number | null | undefined;
}

export interface FinancingLoanModelRow {
  id?: string | number;
  entity?: string | number;
  bank?: string | number;
  amount?: number;
  originalAmount?: number;
  rate?: number;
  start?: string;
  maturity?: string;
  next?: string;
  guarantee?: string | number;
  ccy?: string | number;
  status?: string | number;
  source?: FinancingModelSource;
}

export interface FinancingCreditModelRow {
  id?: string | number;
  bank?: string | number;
  start?: string;
  end?: string;
  limit?: number;
  used?: number;
  remain?: number;
  currency?: string | number;
  source?: FinancingModelSource;
}

export interface FinancingRepaymentModelRow {
  id?: string | number;
  date?: string;
  type?: string | number;
  principal?: number;
  interest?: number;
  total?: number;
  source?: string | number;
  loanId?: string | number;
  sourceRecord?: FinancingModelSource;
}

export interface FinancingBondModelRow {
  id?: string | number;
  issuer?: string | number;
  category?: string | number;
  creditor?: string | number;
  currentRate?: number;
  rate?: number;
  amount?: number;
  currency?: string | number;
  amountBase?: number;
  balance?: number;
  balanceBase?: number;
  paidInterest?: number;
  paidPrincipal?: number;
  payableInterest?: number;
  guarantee?: string | number;
  start?: string;
  maturity?: string;
  repaymentMethod?: string | number;
  interestPaymentMethod?: string | number;
  interestSettlementDay?: string | number;
  status?: string | number;
  dayCountBasis?: string | number;
  interestCalculationMethod?: string | number;
  source?: FinancingModelSource;
}

export interface FinancingInstrumentModelRow {
  id?: string | number;
  date?: string;
  type?: string | number;
  amount?: number;
  currency?: string | number;
  source?: FinancingModelSource;
}

export interface FinancingDomainModel {
  ledger?: FinancingLoanModelRow[];
  credits?: FinancingCreditModelRow[];
  repayments?: FinancingRepaymentModelRow[];
  bonds?: FinancingBondModelRow[];
  instruments?: FinancingInstrumentModelRow[];
}

export interface FinancingStore {
  storageKey: string;
  repositoryKey: string;
  getState(): FinancingStoreState;
  getLedger(ledger: string, view?: string): FinancingLedger & { allColumns: FinancingColumn[] };
  getKpis(): FinancingKpis;
  getAlerts(): FinancingAlerts;
  getCreditSummary(): FinancingCreditSummary;
  getBankExposure(): FinancingBankExposure[];
  getEntityDistribution(): FinancingEntityDistribution[];
  getInterest(period: string): FinancingInterestData;
  getLpr(): FinancingLprState;
  formatCell(value: unknown, column?: FinancingColumn): string;
  updateField(ledger: string, rowId: string, field: string, value: unknown): boolean;
  addRow(ledger: string, row: FinancingRow): FinancingRow | null;
  removeRow(ledger: string, rowId: string): FinancingRow | null;
  overwriteRows(ledger: string, rows: FinancingRow[]): void;
  setLprCurrent(value: Partial<FinancingLprCurrent>): void;
  updateLprCurrent(value: Partial<FinancingLprCurrent> & { y1?: string | number; y5?: string | number }): void;
  updateLprHistory(index: number, value: unknown[]): void;
  getReportDraft(): string;
  /** 保存当前快照对应的报告草稿，供 AI 修改采纳和刷新恢复使用。 */
  setReportDraft(value: string): void;
  /** 以新的上传模型原地重建台账与数据源标记，供上传确认后无刷新回流使用。 */
  refreshFromModel(
    model: FinancingDomainModel | null,
    dataset?: Record<string, unknown> | null,
    sourceType?: FinancingStoreState['source']['type'],
    lpr?: Partial<FinancingLprState>,
    snapshotId?: string
  ): void;
  subscribe(listener: (state: FinancingStoreState, event: FinancingStoreEvent) => void): () => void;
}
