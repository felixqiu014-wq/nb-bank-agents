// 票据管理智能体类型定义：字段对齐 PRD「台账表头模板」。

export type BillType = 'bank' | 'commercial' | 'finance';
export type BillStatus = 'holding' | 'endorsed' | 'discounted' | 'collected' | 'paid' | 'overdue';

export interface BillFlowLogItem {
  at: string;
  action: string;
  by: string;
}

export interface BillRecord {
  __id: string;
  /** 持票主体 */
  holder: string;
  billType: BillType;
  billNo: string;
  /** 票面金额（元） */
  amount: number;
  issueDate: string;
  dueDate: string;
  drawerName: string;
  drawerAccount?: string;
  drawerBank?: string;
  payeeName: string;
  payeeAccount?: string;
  payeeBank?: string;
  acceptorName: string;
  acceptorAccount?: string;
  acceptorBank?: string;
  acceptorBankNo?: string;
  tradeContractNo?: string;
  transferable?: string;
  receiveDate: string;
  bizOrderNo?: string;
  status: BillStatus;
  handleMethod?: string;
  endorser?: string;
  endorsee?: string;
  discountDate?: string;
  discountBank?: string;
  collectionDate?: string;
  paidDate?: string;
  remark?: string;
  flowLog: BillFlowLogItem[];
}

export const BILL_TYPE_LABELS: Record<BillType, string> = {
  bank: '银行承兑汇票',
  commercial: '商业承兑汇票',
  finance: '财务公司承兑汇票'
};

export const BILL_STATUS_LABELS: Record<BillStatus, string> = {
  holding: '持有',
  endorsed: '已背书',
  discounted: '已贴现',
  collected: '已托收',
  paid: '已兑付',
  overdue: '逾期'
};

/** 状态机：持有 → 已背书 / 已贴现 / 已托收；已托收 → 已兑付；其余为终态（逾期可恢复为持有/托收/兑付）。 */
export const BILL_STATUS_TRANSITIONS: Record<BillStatus, BillStatus[]> = {
  holding: ['endorsed', 'discounted', 'collected'],
  endorsed: [],
  discounted: [],
  collected: ['paid'],
  paid: [],
  overdue: ['holding', 'collected', 'paid']
};

/** 状态流转时需要补录的字段。 */
export const BILL_STATUS_EXTRA_FIELDS: Partial<Record<BillStatus, Array<{ key: keyof BillRecord; label: string; type: 'text' | 'date' }>>> = {
  endorsed: [
    { key: 'endorser', label: '背书人', type: 'text' },
    { key: 'endorsee', label: '被背书人', type: 'text' }
  ],
  discounted: [
    { key: 'discountDate', label: '贴现日期', type: 'date' },
    { key: 'discountBank', label: '贴现银行', type: 'text' }
  ],
  collected: [{ key: 'collectionDate', label: '托收日期', type: 'date' }],
  paid: [{ key: 'paidDate', label: '兑付日期', type: 'date' }]
};

export interface BillStats {
  holdingCount: number;
  holdingAmount: number;
  monthDueCount: number;
  monthDueAmount: number;
  monthPendingAmount: number;
  overdueCount: number;
}

export type BillCardKey = 'holdingCount' | 'holdingAmount' | 'monthDueCount' | 'monthDueAmount' | 'monthPendingAmount' | 'overdueCount';

export interface BillStoreState {
  source: { type: 'review-dataset' | 'empty'; snapshotId: string };
  records: BillRecord[];
  entityFilter: string[];
  today: string;
}

export interface BillStoreEvent {
  type: 'refresh' | 'record-add' | 'record-update' | 'status-change' | 'entity-filter';
}

export interface BillWarning {
  level: 'overdue' | 'due-soon' | 'due-next-month';
  record: BillRecord;
  daysToDue: number;
}

/** 模拟 OCR 识别结果：字段 + 置信度。 */
export interface BillRecognition {
  fileName: string;
  fields: Record<string, { value: string; confidence: number }>;
}

export interface BillStore {
  getState(): BillStoreState;
  subscribe(listener: (state: BillStoreState, event: BillStoreEvent) => void): () => void;
  setEntityFilter(ids: string[]): void;
  /** 主体筛选后的记录（所有派生视图统一走这里）。 */
  filteredRecords(): BillRecord[];
  byType(type: BillType): BillRecord[];
  getStats(): BillStats;
  getWarnings(thresholdDays?: number): BillWarning[];
  getRecord(id: string): BillRecord | undefined;
  addRecord(input: Omit<BillRecord, '__id' | 'flowLog'> & { flowLog?: BillFlowLogItem[] }): BillRecord;
  updateRecord(id: string, patch: Partial<BillRecord>): { ok: boolean; message: string };
  changeStatus(id: string, next: BillStatus, extra?: Partial<BillRecord>): { ok: boolean; message: string };
  /** 卡片 / 预警点击后的明细行。 */
  detailRows(kind: BillCardKey | 'dueSoon' | 'dueNextMonth'): BillRecord[];
  /** 上传审阅确认后原地回流（无刷新重建看板）。 */
  refresh(input: { records: BillRecord[]; snapshotId?: string; sourceType?: 'review-dataset' | 'empty'; today?: string }): void;
}
