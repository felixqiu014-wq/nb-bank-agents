export type FinancingCell = string | number | null | undefined;
/** 7-sheet 台账：loans/bills/forex/lc/advance/credit/repayment；bonds 保留兼容；products 为产品分类视图。 */
export type FinancingLedgerKey =
  | 'loans'
  | 'bills'
  | 'forex'
  | 'lc'
  | 'advance'
  | 'credit'
  | 'repayment'
  | 'bonds'
  | 'products';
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

/** F-12 LIBOR 当前值（外币利率，常见期限）。 */
export interface FinancingLiborCurrent {
  date: string;
  on1m: string;
  on3m: string;
  on6m: string;
  on12m: string;
}

export interface FinancingLprState {
  current: FinancingLprCurrent;
  history: string[][];
  /** F-12 外币利率 LIBOR：当前值 + 历史（用户手动上传/修改）。 */
  libor: {
    current: FinancingLiborCurrent;
    history: string[][];
  };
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
  /** 主体筛选：选中的业务单位 id 列表；空数组表示全选。 */
  entityFilter: string[];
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

/** F-09 按银行融资余额分布（欠多少钱，含本外币）。 */
export interface FinancingBankBalance {
  bank: string;
  balance: number;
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

/** F-07 未来半年融资到期分布：按月汇总，区分本币/外币。 */
export interface FinancingMaturityPoint {
  /** 月份键，如 2026-09 */
  month: string;
  /** 展示标签，如 9月 */
  label: string;
  /** 本币到期金额合计（万元） */
  local: number;
  /** 外币到期金额合计（原币，不折算） */
  foreign: number;
  /** 本币按产品类型分布 */
  localByType: Record<string, number>;
  /** 外币按产品类型分布 */
  foreignByType: Record<string, number>;
}

export interface FinancingMaturityDistribution {
  points: FinancingMaturityPoint[];
  /** 本币各产品类型（用于图例） */
  localTypes: string[];
  /** 外币各产品类型（用于图例） */
  foreignTypes: string[];
}

/** F-03 产品分类台账：本币/外币分组，每组按产品类型分段。 */
export interface FinancingProductLedger {
  /** 本币或外币 */
  ccy: 'local' | 'foreign';
  /** 币种标签 */
  label: string;
  /** 是否有业务（外币无数据时不显示） */
  visible: boolean;
  /** 按产品类型分段的台账 */
  types: Array<{
    type: string;
    rows: FinancingRow[];
    total: number;
  }>;
}

export interface FinancingProductsResult {
  local: FinancingProductLedger;
  foreign: FinancingProductLedger;
}

export interface FinancingCreditSummary {
  count: number;
  total: number;
  used: number;
  remain: number;
  rows: FinancingRow[];
}

/** F-02 统计卡片：融资余额/可用余额/利息/贷款到期/票证到期，8 卡（上 4 + 下 4）。 */
export type FinancingCardKey =
  | 'balance'          // 融资余额（上排）
  | 'interestMonth'    // 本月应付利息（上排）
  | 'loanDueMonth'     // 本月到期贷款（上排）
  | 'billDueMonth'     // 本月应付票据（上排）
  | 'available'        // 可用余额（下排）
  | 'interestNext'     // 下月应付利息（下排）
  | 'loanDueNext'      // 下月到期贷款（下排）
  | 'billDueNext';     // 下月到期票据（下排）

export interface FinancingCard {
  key: FinancingCardKey;
  title: string;
  value: number;
  unit: string;
  /** 卡片下方小字，如「如已支付请忽略」「如已兑付请忽略」 */
  hint?: string;
  /** 悬停说明 ⓘ */
  tip?: string;
  /** 点击卡片穿透明细表（平铺） */
  detail: FinancingAlertDetail;
  /** 透视图：第一层按维度聚合（下钻入口），每组分包含可展开的明细行。 */
  pivot?: {
    /** 透视维度标签，如「按业务单位」「按银行」 */
    dimension: string;
    /** 维度分组（按金额降序） */
    groups: Array<{
      /** 维度值，如「华东水务集团」 */
      name: string;
      /** 分组金额 */
      value: number;
      /** 占比（0-100） */
      percent: number;
      /** 该分组下的明细行（下钻后展示） */
      rows: string[][];
    }>;
  };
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
  /** F-02 统计卡片：8 卡数据（含点击穿透明细）。 */
  getFinanceCards(): FinancingCard[];
  getCreditSummary(): FinancingCreditSummary;
  getBankExposure(): FinancingBankExposure[];
  /** F-09 按银行融资余额分布（欠多少钱，含本外币不折算）。 */
  getBankBalanceDistribution(): FinancingBankBalance[];
  getEntityDistribution(): FinancingEntityDistribution[];
  /** 授信分布（8.2 圆环图口径）：按借款主体聚合授信额度。 */
  getCreditDistribution(): FinancingEntityDistribution[];
  getInterest(period: string): FinancingInterestData;
  /** F-07 未来半年融资到期分布（本币+外币，从下个月起 6 个月）。 */
  getMaturityDistribution(): FinancingMaturityDistribution;
  /** F-03 产品分类台账：本币/外币分组，按产品类型分段。 */
  getFinancingProducts(): FinancingProductsResult;
  getLpr(): FinancingLprState;
  /** F-12 LIBOR 当前值更新（手动修改）。 */
  setLiborCurrent(value: Partial<FinancingLiborCurrent>): void;
  /** F-12 LIBOR 整表替换（手动上传历史利率）。 */
  replaceLibor(current: FinancingLiborCurrent, history: string[][]): void;
  /** F-12 更新 LIBOR 历史某一行。 */
  updateLiborHistory(index: number, row: unknown[]): void;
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
  /** 设置主体筛选（空数组 = 全选），所有派生视图按该范围重新统计。 */
  setEntityFilter(ids: string[]): void;
  /** 台账手动调整后触发一次派生视图刷新（图表/卡片联动重算）。 */
  refreshDerived(): void;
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
