// 付款审核（发票报销复核）领域类型：报销单、发票/支付实体、规则命中与复核结论。
// 对齐 v2「发票报销.html」基线：三单匹配 + 规则引擎 + 人工覆盖判定。

/** 复核结论：合理放行 / 存疑提示 / 违规打回。 */
export type ReimburseStatus = 'pass' | 'warn' | 'reject';

/** 单条规则命中级别。 */
export type RuleLevel = 'pass' | 'warn' | 'fail';

/** 费用类别：规则引擎按类别套用费用标准（差旅 / 招待 / 会议 / 咨询 / 办公 / 交通 / 餐补 / 话费 / 培训）。 */
export type ReimburseCategory =
  | 'travel'
  | 'office'
  | 'entertainment'
  | 'meeting'
  | 'transport'
  | 'consulting'
  | 'meal'
  | 'phone'
  | 'training';

/** 发票实体（统一上传审阅抽取结果）。 */
export interface InvoiceEntity {
  no: string;
  date: string;
  seller: string;
  total: number;
  /** 发票图片（证据抽屉预览用，如 /data/reimburse-samples/invoice-kfc.png；支持 png/jpg/pdf）。 */
  imageUrl?: string;
}

/** 支付实体。 */
export interface PaymentEntity {
  no: string;
  date: string;
  payee: string;
  amount: number;
  /** 支付记录图片（审阅抽屉「查看模式」用，如 /data/reimburse-samples/payment-01.jpg）。 */
  imageUrl?: string;
}

/** 报销单实体（发票 × 支付 × 报销单三单之一）。 */
export interface ReimburseClaim {
  __id: string;
  /** 报销单号，如 BX-2026-0612 */
  claimId: string;
  person: string;
  dept: string;
  item: string;
  /** 报销金额（元） */
  amount: number;
  category: ReimburseCategory;
  invoices: InvoiceEntity[];
  payment: PaymentEntity;
  /** 报销事项备注（列表兜底展示文案）。 */
  note?: string;
  /** 业务招待费人数（招待费人均标准用）。 */
  attendees?: number;
  /** 差旅住宿每晚单价（一类城市 ≤ 500 元/晚）。 */
  hotelRate?: number;
  /** 咨询服务费合同备案标记（> 20,000 元需备案）。 */
  contractFiled?: boolean;
  /** 重复报销：撞号的历史报销单号（如 BX-2026-0518）。 */
  duplicateRef?: string;
  /** 部门预算执行率（%）：≥ 90 提示逼近年度限额。 */
  budgetUsedPct?: number;
  /** 职级（用于金额上限校验，如 P4/P3/P2）。 */
  rank?: string;
  /** 出差目的地（如 北京/上海），用于地点一致性校验。 */
  tripDestination?: string;
  /** 发票开具地（如 上海），用于地点一致性校验。 */
  invoiceLocation?: string;
  /** 审批状态：已终结 / 审批中。 */
  approvalStatus?: 'approved' | 'pending';
  /** 审批发起人（审批单上的申请人），与报销人比对。 */
  approvalInitiator?: string;
  /** 菜单项列表（业务招待费），用于名贵菜品检测。 */
  menuItems?: string[];
  /** 月度累计报销金额（用于金额上限月度累计校验）。 */
  monthlyTotal?: number;
  /** 月度上限金额（如 P4 月度 1500）。 */
  monthlyCap?: number;
  /** 单笔上限金额（如 P4 单笔 1200）。 */
  singleCap?: number;
  /** 人员级别描述（用于规则判读）。 */
  rankLabel?: string;
}

/** 历史已报销发票库（重复报销检测底库）。 */
export interface HistoryInvoice {
  claimId: string;
  invoiceNo: string;
  amount: number;
}

/** 单条规则命中：级别 + 说明 + 依据。 */
export interface RuleCheck {
  level: RuleLevel;
  text: string;
  ref: string;
}

/** AI 建议动作。 */
export interface ReviewAction {
  type: 'approve' | 'adjust' | 'return';
  text: string;
}

/** 专项校验结果（独立展示，每个校验一个框）。 */
export interface ValidationBlock {
  /** 校验标识，如 'consistency' / 'amountCap' / 'dateTrip' / 'approvalChain' / 'material' / 'repeat' / 'personalized' */
  key: string;
  label: string;
  level: RuleLevel;
  text: string;
  ref: string;
}

/** AI 逐单复核结论（规则引擎输出）。 */
export interface ReimburseReview {
  status: ReimburseStatus;
  /** 三单金额是否一致。 */
  matchOk: boolean;
  matchText: string;
  checks: RuleCheck[];
  /** 各专项校验块（独立展示用）。 */
  validations: ValidationBlock[];
  action: ReviewAction;
  opinion: string;
}

/** 统计卡数据。 */
export interface ReimburseStats {
  totalCount: number;
  totalAmount: number;
  passCount: number;
  warnCount: number;
  rejectCount: number;
}

export interface ReimburseStoreState {
  source: { type: 'review-dataset' | 'empty'; snapshotId: string };
  claims: ReimburseClaim[];
  history: HistoryInvoice[];
  filter: ReimburseStatus | 'all';
  /** 人工判定覆盖：{ [claimId]: 'pass' | 'reject' }。 */
  overrides: Record<string, ReimburseStatus>;
  today: string;
}

export interface ReimburseStoreEvent {
  type: 'refresh' | 'filter-change' | 'override-change';
}

/** 付款审核数据 Store 契约。 */
export interface ReimburseStore {
  getState(): ReimburseStoreState;
  subscribe(listener: (state: ReimburseStoreState, event: ReimburseStoreEvent) => void): () => void;
  setFilter(filter: ReimburseStatus | 'all'): void;
  /** 人工覆盖 AI 结论（pass/reject）；清空覆盖用 deleteOverride。 */
  setOverride(claimId: string, status: ReimburseStatus): void;
  deleteOverride(claimId: string): void;
  /** 当前有效状态（人工覆盖优先于 AI 结论）。 */
  effectiveStatus(claim: ReimburseClaim): ReimburseStatus;
  isOverridden(claimId: string): boolean;
  /** 按过滤条件取报销单。 */
  filteredClaims(): ReimburseClaim[];
  getClaim(id: string): ReimburseClaim | undefined;
  /** 运行规则引擎生成复核详情（纯函数，可重复调用）。 */
  reviewOf(claim: ReimburseClaim): ReimburseReview;
  getStats(): ReimburseStats;
  /** 报告导出用明细行。 */
  exportRows(): Array<Array<string | number>>;
  /** 上传审阅确认后原地回流（无刷新重建看板）。 */
  refresh(input: { claims: ReimburseClaim[]; history: HistoryInvoice[]; snapshotId?: string; sourceType?: 'review-dataset' | 'empty'; today?: string }): void;
}

/** 金额格式化：1,234.00。 */
export function formatMoney(value: number): string {
  return (value || 0).toLocaleString('zh-CN', { minimumFractionDigits: 2 });
}
