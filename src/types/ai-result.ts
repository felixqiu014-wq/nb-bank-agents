/**
 * AiResultCard / AiConfirmationGate UI 契约类型层（A0 契约 → A1 实现第一步）。
 *
 * 对应文档：v3/docs/ai-result-components-contract.md（§2/§3/§4）与
 * v3/docs/ai-components-registry-design.md（§2）。
 *
 * 本文件只负责「类型契约 + 来源徽标默认文案的权威派生」，不实现 Vue 组件、
 * 不接业务页面。组件实现（A1/A2）与 Gate 纯函数（src/ai/ai-gate.ts）以此为基线。
 *
 * 防伪立场（契约 §1/§2）：来源由 `provenance.origin` 决定并强制展示，
 * rule/mock 的 UI 一律禁止出现「AI」字样；`AiComponentDefinition.status`
 * 与渲染徽标必须一致，不得因 UI 样式改写来源事实。
 */

/**
 * 结果来源事实。与 `AiComponentDefinition.status`（ai-components-registry-design.md §2）
 * 语义一致并补充 `human`（人工批注/人工判定），不得因 UI 样式改写。
 */
export type ResultOrigin = "rule" | "mock" | "ai" | "hybrid" | "human";

/**
 * 来源事实（唯一决定徽标文案的字段）。
 * - rule：确定性规则/计算结果；
 * - mock：演示数据或固定文案；
 * - ai：真实 Workflow/模型输出；
 * - hybrid：规则与 AI 共同参与，必须显示来源构成；
 * - human：人工录入/批注。
 */
export interface Provenance {
  /** 来源事实（唯一决定徽标文案的字段）。 */
  origin: ResultOrigin;
  /**
   * 展示文案（可选，默认按 origin 派生，见 `deriveDefaultProvenanceLabel`）：
   * rule→「规则判定」· mock→「演示数据」· ai→「AI 生成」· hybrid→「规则 + AI」· human→「人工录入」。
   * 允许业务自定义更精确文案（如「制度规则复核」），但不得把 rule/mock 写成「AI」。
   */
  label?: string;
  /** hybrid 时说明构成，如「字段抽取由 AI，阈值判定由规则」。rule/mock 必须显式说明「非 AI 生成」。 */
  detail?: string;
  /** 生成引擎：serviceKey（如 fastgpt.fieldAnnotation）/ 规则函数名（如 buildOpinion）/ workflow appId。 */
  engine?: string;
  /** 引擎/规则版本。 */
  version?: string;
  /** 是否真实流式（SSE）。前端打字机动画必须为 false——打字机 ≠ 流式（防伪规则 §3.5）。 */
  streamed: boolean;
  generatedAt?: string;
  /** 生成时依据的数据修订号；revision-guard 模式必填（缺失按 fail-closed 处理）。 */
  basedOnRevision?: string;
}

/**
 * 展示变体（契约 §3.6）：card / band / field / report / chat / opinion。
 * 与注册表 renderMode 的映射建议见契约 §6，组件实现阶段负责翻译。
 *
 * 单一事实来源：由 `AiResultContent['variant']`（§3.7 判别联合）派生，
 * 避免「渲染形态」与「内容判别」两处字面量漂移；二者恒等（测试 Equal 断言）。
 */
export type AiResultVariant = AiResultContent["variant"];

/**
 * 确认侧状态机状态（由 AiResultStage `{ kind: 'done' }` 的 gate 字段承载；
 * 演进规则见 src/ai/ai-gate.ts 与契约 §4.3）。
 * 仅当注册表 requiresConfirmation !== 'none' 时启用；'none' 时 gate 恒为 'none'，Gate 组件不渲染。
 *
 * 各态含义与适用条件：
 * - 'none'        无需确认。纯展示结果（规则预警/计算事实），不渲染 Gate；
 *                 仅允许出现在 requiresConfirmation === 'none' 的注册项。
 * - 'pending'     待确认（done 的初始态）。结果生成完成、等待人工确认；
 *                 前置校验（revision / review-min）通过前确认按钮禁用。
 * - 'confirming'  确认提交中。用户已点击确认、宿主 onConfirm 执行中；按钮 disabled 防重复提交。
 * - 'confirmed'   已确认。宿主已将结果作为草案/结论写入业务快照；
 *                 Gate 收起为「已确认」摘要（或宿主切换快照态）。
 * - 'rejected'    已拒绝。结果不落业务；应记录 reason 供审计。
 * - 'stale'       revision-guard 专用终态。basedOnRevision !== 当前 revision（或缺失 fail-closed）；
 *                 禁用确认，仅可 retry 重建。
 * - 'failed'      确认失败。宿主 onConfirm reject / 抛错（非 revision 类）；可重试确认（同 resultId）。
 * - 'rolled-back' 已回滚。confirmed 后用户回滚、宿主恢复 before 快照；终态。
 */
export type AiGateState =
  | "none"
  | "pending"
  | "confirming"
  | "confirmed"
  | "rejected"
  | "stale"
  | "failed"
  | "rolled-back";

/**
 * 生成侧状态机（契约 §3.3）：
 * idle → loading → streaming → done（gate 必填）／任一步失败 → error。
 * done 的 gate 初值由注册表 requiresConfirmation 决定：
 *   'none' → 'none'（静态）；'required' / 'revision-guard' → 'pending'（挂载时校验 revision）。
 */
export type AiResultStage =
  | { kind: "idle" }
  | { kind: "loading" } // 请求发出，无内容
  | { kind: "streaming" } // 内容增量到达（真实或模拟，看 provenance.streamed）
  | { kind: "done"; gate: AiGateState } // 生成完成；gate 为必填
  | { kind: "error"; retryable: boolean; message?: string };

/**
 * 证据单元（契约 §3.4）：AI/规则结论必须能定位到原文/条款/计算依据。
 * - quote=原文引用 · ref=条款/规则引用 · source=数据来源 ·
 *   calculation=计算依据 · annotation=批注
 */
export interface AiEvidence {
  id: string;
  kind: "quote" | "ref" | "source" | "calculation" | "annotation";
  text: string; // 展示文本
  location?: string; // 定位：sectionId / 页码 / 表格坐标 / 文件
  refId?: string; // 可跳转目标（原文锚点/规则 id）
  confidence?: number; // 该条证据自身置信度（0~1）
  origin?: ResultOrigin; // 证据本身的来源（证据也可来自规则 vs 抽取）
}

/** 字段变体的值单元（映射 UploadReview MetadataExtractionResult，契约 §3.2）。 */
export interface AiFieldValue {
  fieldId: string;
  key: string;
  label: string;
  value: string;
  normalizedValue?: string;
  confidence?: number; // 语义见契约 §7 未决项 4（AI 置信度 / 数据完整度 / 人工复核数）
  needsReview: boolean; // 低置信/标签未匹配 → 必须挂 Gate
  editable: boolean; // 人工可修订（修订后重新确认）
  evidence: AiEvidence[];
}

/** 报告变体（映射 FinancingReportModal，契约 §3.2）。 */
export interface AiReportDraft {
  draftId: string;
  baseText: string; // 被改写的底稿
  draftText: string; // AI/规则草案
  diffSummary?: string; // 改动摘要（可选，用于展示）
  instruction?: string; // 触发改写的要求
}

/**
 * card 变体的结构化项（兼容 Analysis conclusions/suggestions/risks 与 Audit conclusion-card，
 * 契约 §3.2）。
 */
export interface AiResultItem {
  id: string;
  level?: "info" | "warn" | "error";
  title: string;
  text: string;
  action?: string; // 建议动作
  ref?: string; // 规则/条款引用
  quote?: string; // 原文依据
}

/* =======================================================================
 * 统一内容契约 AiResultContent（契约 §3.7）
 *
 * 设计立场（§3.7.1）：content 必须是强类型判别联合，禁止退化为裸
 * Record<string, unknown>——未知键静默透传、拼写错误无提示、variant 与字段
 * 不匹配无法在编译期拦截。判别字段为 variant（六种，与 §3.6 变体矩阵一一对应）；
 * AiResultCard 只消费 content，不感知任何业务模型——业务模型 → content 的映射
 * 由各场景宿主 adapter 完成（§3.7.4）。
 * ======================================================================= */

/** 各 variant 内容字段的权威定义：§3.2 legacy 平铺字段与 content 共用，杜绝双定义漂移。 */
export interface AiResultVerdict {
  status: string;
  label: string;
  tone: "pass" | "warn" | "reject" | "neutral";
}

/** chat 变体：消息内的操作候选（确认由 AiConfirmationGate(bot-card) 承载）。 */
export interface AiResultChatAction {
  actionId: string;
  description: string;
  args?: Record<string, unknown>;
}

/** opinion 变体：建议动作三态。 */
export interface AiResultOpinion {
  type: "approve" | "adjust" | "return";
  text: string;
}

/** 跨 variant 公共内容（契约 §3.7.3）。 */
export interface AiResultContentBase {
  /** 标题：card / band / chat 使用；field / report / opinion 不使用（由各自字段承载）。 */
  title?: string;
  /** 证据列表（契约 §3.4）；field 变体由 AiFieldValue.evidence 字段级承载，不使用本字段。 */
  evidence?: AiEvidence[];
}

/** card：结论卡（verdict + summary + items）。映射 Audit conclusion-card / Forecast assert-card / Analysis 结论。 */
export interface AiResultCardContent extends AiResultContentBase {
  variant: "card";
  /** 结论文本（card 的 desc）。 */
  summary?: string;
  /** 原 AuditConclusion 的语义子集。 */
  verdict?: AiResultVerdict;
  /** 结构化解读/建议项（兼容 Analysis 风险表）。 */
  items?: AiResultItem[];
}

/** band：一句话结论带。映射 Audit overall-band / Forecast conclusion-lead。 */
export interface AiResultBandContent extends AiResultContentBase {
  variant: "band";
  /** band 核心；缺省视为空内容（契约 §3.7.5）。 */
  summary?: string;
}

/** field：字段长条/徽标。映射 UploadReview 元数据 U1/U9。 */
export interface AiResultFieldContent {
  variant: "field";
  /** 必填：field 变体的内容载体。 */
  fields: AiFieldValue[];
  /** 低置信阈值：confidence < 该值 → needsReview=true（默认 0.6）。 */
  lowConfidenceThreshold?: number;
}

/** report：报告草案。映射 FinancingReportModal（F2）。 */
export interface AiResultReportContent {
  variant: "report";
  /** 必填：report 变体的内容载体。 */
  report: AiReportDraft;
}

/** chat：机器人消息内嵌操作卡。映射 Financing action_candidate（F3）。 */
export interface AiResultChatContent extends AiResultContentBase {
  variant: "chat";
  /** 消息正文。 */
  summary?: string;
  /** 操作候选；确认由 AiConfirmationGate(bot-card) 承载，卡片内不重复按钮（§3.6 chat）。 */
  chatAction?: AiResultChatAction;
}

/** opinion：意见段落 + 建议动作 chip。映射 Reimburse 复核意见/建议（RB-6/7）。 */
export interface AiResultOpinionContent {
  variant: "opinion";
  /** 建议动作三态。 */
  opinion?: AiResultOpinion;
  /** 意见正文（opinion 缺省时的兜底文本）。 */
  summary?: string;
}

/** 统一内容判别联合：六种 variant 与契约 §3.6 变体矩阵一一对应。 */
export type AiResultContent =
  | AiResultCardContent
  | AiResultBandContent
  | AiResultFieldContent
  | AiResultReportContent
  | AiResultChatContent
  | AiResultOpinionContent;

/**
 * AiResultCard 属性契约（契约 §3.2）。
 * 职责边界（§3.1）：只管「结果展示 + 来源 + 证据」；
 * 确认/重试等操作通过事件上抛由宿主处理，不直接落库。
 */
export interface AiResultCardProps {
  /** 场景注册表 componentKey（ai.auditReview / ai.forecastAssertion / …）。 */
  componentKey: string;
  /** 全局唯一结果实例 id（重试生成新 id，旧 id 失效）。 */
  resultId: string;
  /** 展示变体，见契约 §3.6。渲染形态主控；content.variant 必须与之一致（契约 §3.7.5）。 */
  variant: AiResultVariant;
  stage: AiResultStage;
  provenance: Provenance;

  /* ---------- 内容（推荐入口：content 单对象，判别联合，契约 §3.7） ---------- */
  /**
   * 统一内容契约（契约 §3.7）：按 variant 判别的内容单对象。
   * 优先于下方 legacy 平铺字段；同时提供时以 content 为准（组件侧 console.warn，§3.7.5/§3.7.6）。
   * content.variant 必须等于 props.variant，否则视为「不匹配内容」（契约 §3.7.5）。
   */
  content?: AiResultContent;

  /* ---------- 内容（legacy 平铺字段，契约 §3.7.6 向后兼容；新代码请使用 content） ---------- */
  /** @deprecated 迁移到 content（契约 §3.7）。card / band / chat 标题。 */
  title?: string; // card / band / chat 标题
  /** @deprecated 迁移到 content（契约 §3.7）。结论文本（band 的一句话；card 的 desc）。 */
  summary?: string; // 结论文本（band 的一句话；card 的 desc）
  /** @deprecated 迁移到 content（契约 §3.7）。结构化解读/建议项（card 变体：{level,title,fact,action} 兼容 Analysis 风险表）。 */
  items?: AiResultItem[];
  /** @deprecated 迁移到 content（契约 §3.7）。card 变体：原 AuditConclusion 的语义子集。 */
  verdict?: AiResultVerdict;
  /** @deprecated 迁移到 content（契约 §3.7）。field 变体。 */
  fields?: AiFieldValue[];
  /** @deprecated 迁移到 content（契约 §3.7）。report 变体。 */
  report?: AiReportDraft;
  /** @deprecated 迁移到 content（契约 §3.7）。chat 变体：消息内的操作候选。 */
  chatAction?: AiResultChatAction;
  /** @deprecated 迁移到 content（契约 §3.7）。opinion 变体：建议动作三态。 */
  opinion?: AiResultOpinion;

  /** @deprecated 迁移到 content（契约 §3.7）。证据列表。 */
  evidence?: AiEvidence[];
  /** @deprecated 迁移到 content（契约 §3.7）。低置信阈值：confidence < 该值 → needsReview=true（field 默认 0.6）。 */
  lowConfidenceThreshold?: number;

  /* ---------- 交互能力 ---------- */
  retryable?: boolean; // 是否显示「重试」
  /** 人工编辑态（band/opinion 可编辑；编辑后 stage 回到 done+gate=pending 且 mustReconfirm）。 */
  editable?: boolean;
  onEditCommit?: (text: string) => void;

  /* ---------- 事件（契约 §5） ---------- */
  onConfirm?: (payload: AiConfirmPayload) => void | Promise<void>; // AiConfirmPayload 定义见 §4.2
  onReject?: (reason?: string) => void;
  onRetry?: () => void;
  onRollback?: (confirmationId: string, reason?: string) => void;
  onEvidenceJump?: (evidence: AiEvidence) => void; // 原文定位（scrollTo/弹层）

  /** 备注/批注（Audit manual 卡映射）。 */
  annotation?: { text: string; by: string; at: string };
}

/**
 * 统一流式渲染器最小接口（契约 §3.3，收敛 BotRuntime onText 与 Audit aiParseTimer 两种节奏；
 * A1 实现可扩展节流/批处理/滚动策略）。
 */
export interface AiStreamRenderer {
  start(emit: (chunk: string) => void): { stop(): void; flush(): void };
}

/**
 * 确认门禁强度（契约 §4.2）。
 * - required：确认后才进入业务快照/正式结论；
 * - revision-guard：required + 确认时校验 basedOnRevision 与当前 revision；
 * - review-min：required + 至少 minReviewCount 条人工复核；
 * - revision-guard+review-min：全部。
 */
export type AiGateStrength =
  "required" | "revision-guard" | "review-min" | "revision-guard+review-min";

/** 确认门禁展示形态（契约 §4.2）。 */
export type AiGateMode = "inline" | "modal" | "bot-card";

/**
 * AiConfirmationGate 属性契约（契约 §4.2）。
 * 职责边界（§4.1）：确认前校验（revision / 最低复核数）→ 确认动作（回调宿主落库）→ 审计记录；
 * 不负责结果展示（那是 AiResultCard），业务 Store 写入由宿主在 onConfirm 里做。
 *
 * 安全边界：`description` 一律按纯文本渲染（textContent 输出，不解析任何 HTML）；
 * 富文本仅允许经 trustedHtml / sanitizedHtml（互斥）显式传入；组件不接收未清洗 HTML。
 */
export interface AiConfirmationGateProps {
  resultId?: string; // 关联结果；rollback 用
  visible: boolean;
  mode: AiGateMode;
  strength: AiGateStrength;

  title?: string;
  /** 确认说明文案，按纯文本渲染（组件用 textContent，不解析任何 HTML）。 */
  description: string;
  /** 富文本（可选，与 sanitizedHtml 互斥）：宿主已通过白名单清洗并担保可信（如复用 sanitizeIntentHtml）。 */
  trustedHtml?: string;
  /** 富文本（可选，与 trustedHtml 互斥）：宿主已完成清洗的 HTML。 */
  sanitizedHtml?: string;
  confirmLabel?: string; // 默认「确认」
  rejectLabel?: string; // 默认「拒绝」

  /* ---------- revision guard ---------- */
  basedOnRevision?: string; // 结果生成时的 revision（AiResultCard.provenance）
  /** 获取当前 revision 的函数；revision-guard 模式下必填。 */
  currentRevision?: () => string;

  /* ---------- review-min ---------- */
  minReviewCount?: number; // 默认 1
  reviewedCount?: number; // 当前已人工复核数

  /* ---------- 业务快照 ---------- */
  before?: unknown; // 确认前业务状态（用于审计与回滚）

  /* ---------- 回调 ---------- */
  onConfirm?: (payload: AiConfirmPayload) => void | Promise<void>;
  onReject?: (reason?: string) => void;
  onRetry?: () => void; // revision 失效后的「重新生成」
  /** 审计落点；宿主实现（A3/A4 接业务 Store）。 */
  onAudit?: (entry: AiAuditEntry) => void;
}

/** 确认/拒绝/回滚载荷（契约 §4.2/§5）。 */
export interface AiConfirmPayload {
  resultId: string;
  confirmationId: string; // 每次确认生成；rollback 的目标
  before?: unknown;
  after?: unknown;
  reason?: string;
  basedOnRevision?: string;
}

/**
 * 确认侧状态机事件（契约 §4.3）。迁移规则与前置条件见 src/ai/ai-gate.ts（纯 reducer，可直接单测）。
 * - request：用户点击确认；前置校验见 canConfirm。
 * - confirm-success：宿主 onConfirm resolve。
 * - confirm-failure：宿主 onConfirm reject / 抛错（非 revision 类）。
 * - reject：用户拒绝。
 * - invalidate-revision：挂载时/确认前发现 revision 不匹配。
 * - retry：重建信号——宿主分配新 resultId、旧结果失效（supersededResultId 供审计引用，
 *   由宿主写入 AiAuditEntry，纯 reducer 不伪造审计）。
 * - rollback：用户回滚已确认结果。
 */
export type AiGateEvent =
  | { type: "request" } // 用户点击确认；前置校验见 canConfirm
  | { type: "confirm-success"; after?: unknown } // 宿主 onConfirm resolve
  | { type: "confirm-failure"; reason?: string } // 宿主 onConfirm reject / 抛错（非 revision 类）
  | { type: "reject"; reason?: string } // 用户拒绝
  | { type: "invalidate-revision" } // 挂载时/确认前发现 revision 不匹配
  | { type: "retry"; supersededResultId?: string } // 重建信号：宿主分配新 resultId，旧结果失效
  | { type: "rollback"; reason?: string }; // 用户回滚已确认结果

/**
 * 确认侧状态机上下文（契约 §4.3）。canConfirm / reduceAiGate 的只读输入。
 * revision-guard 模式下 currentRevision 必填；review-min 模式下 minReviewCount 默认 1。
 */
export interface AiGateContext {
  strength: AiGateStrength;
  basedOnRevision?: string;
  currentRevision?: () => string;
  minReviewCount?: number;
  reviewedCount?: number;
}

/**
 * 审计记录（契约 §4.5）。
 * 与注册表设计 §5 一致：至少含 by / at / before / after / reason / basedOnRevision。
 * onAudit 由宿主实现落库（A3/A4 接入业务 Store），契约不规定存储介质。
 */
export interface AiAuditEntry {
  kind: "confirm" | "reject" | "retry" | "rollback";
  resultId: string;
  /** retry 时记录被取代的旧 resultId（新实例为 resultId）。 */
  supersededResultId?: string;
  confirmationId?: string; // confirm/rollback 必填
  by: string; // 当前用户（现状 'local-user'，见未决项 8）
  at: string; // ISO 时间
  before?: unknown;
  after?: unknown;
  reason?: string;
  basedOnRevision?: string;
}

/**
 * 来源徽标默认文案（契约 §2.2 表格的权威映射）。
 * 组件实现时复用本表，避免各组件自行硬编码导致文案漂移或防伪违规：
 * rule→「规则判定」· mock→「演示数据」· ai→「AI 生成」· hybrid→「规则 + AI」· human→「人工录入」。
 * 防伪（§2.2/§3.5）：rule/mock 的默认文案不含「AI」字样；
 * 业务自定义 label 时同样禁止把 rule/mock 写成「AI」（含 aria-label、title）。
 */
export const DEFAULT_ORIGIN_LABEL: Record<ResultOrigin, string> = {
  rule: "规则判定",
  mock: "演示数据",
  ai: "AI 生成",
  hybrid: "规则 + AI",
  human: "人工录入",
};

/**
 * 按 origin 派生徽标默认文案（契约 §2.2）。
 * Provenance.label 缺省时组件用本函数取默认值；业务自定义 label 需自行承担防伪义务。
 */
export function deriveDefaultProvenanceLabel(origin: ResultOrigin): string {
  return DEFAULT_ORIGIN_LABEL[origin];
}

/* =======================================================================
 * 内容守卫与向后兼容工具（契约 §3.7.5/§3.7.6）
 * 供 AiResultCard 组件（A1 实现）与宿主 adapter 直接复用；
 * 未知 variant / 不匹配内容 / 空内容的判定入口见契约 §3.7.5。
 * ======================================================================= */

/** 六种内容 variant，单一来源（契约 §3.7.2）。 */
export const CONTENT_VARIANTS: readonly AiResultVariant[] = [
  "card",
  "band",
  "field",
  "report",
  "chat",
  "opinion",
];

/**
 * 运行时守卫：value 是否为合法的 AiResultContent（契约 §3.7.5「未知 variant」判定）。
 * 用途：从持久化/后端恢复数据时的容错；不替代编译期类型检查。
 * - variant 非六种之一 → false；
 * - field 缺 fields / report 缺 report 或 draftText → false（内容载体必填，§3.7.2）；
 * - 其余 variant 无必填内容字段，空内容合法（由 §3.7.5「空内容」处理）。
 */
export function isAiResultContent(value: unknown): value is AiResultContent {
  if (typeof value !== "object" || value === null) return false;
  const v = value as Record<string, unknown>;
  const variant = v.variant;
  if (
    typeof variant !== "string" ||
    !(CONTENT_VARIANTS as readonly string[]).includes(variant)
  ) {
    return false;
  }
  switch (variant) {
    case "field":
      return Array.isArray(v.fields);
    case "report": {
      const report = v.report;
      return (
        typeof report === "object" &&
        report !== null &&
        typeof (report as { draftText?: unknown }).draftText === "string"
      );
    }
    default:
      return true;
  }
}

/**
 * 内容判别与渲染形态一致性（契约 §3.7.5「不匹配内容」判定）。
 * content.variant !== props.variant 时组件应忽略 content 并 console.error（宿主 bug）。
 */
export function contentMatchesVariant(
  content: AiResultContent,
  variant: AiResultVariant,
): boolean {
  return content.variant === variant;
}

/**
 * legacy 平铺字段 → content 折叠（契约 §3.7.6 过渡期归一化，供组件迁移与测试复用）。
 * - field/report 缺内容载体（fields/report 为 undefined）→ 返回 null（空内容，§3.7.5）；
 * - 其余 variant 无必填内容字段，缺省字段透传 undefined（空内容判定交给 §3.7.5）。
 * 反向（content → legacy）不在契约内：content 是唯一目标形态。
 */
export interface AiResultLegacyContentFields {
  title?: string;
  summary?: string;
  items?: AiResultItem[];
  verdict?: AiResultVerdict;
  fields?: AiFieldValue[];
  report?: AiReportDraft;
  chatAction?: AiResultChatAction;
  opinion?: AiResultOpinion;
  evidence?: AiEvidence[];
  lowConfidenceThreshold?: number;
}

export function legacyPropsToContent(
  variant: AiResultVariant,
  legacy: AiResultLegacyContentFields,
): AiResultContent | null {
  switch (variant) {
    case "card":
      return {
        variant: "card",
        title: legacy.title,
        summary: legacy.summary,
        items: legacy.items,
        verdict: legacy.verdict,
        evidence: legacy.evidence,
      };
    case "band":
      return {
        variant: "band",
        title: legacy.title,
        summary: legacy.summary,
        evidence: legacy.evidence,
      };
    case "field":
      return legacy.fields
        ? {
            variant: "field",
            fields: legacy.fields,
            lowConfidenceThreshold: legacy.lowConfidenceThreshold,
          }
        : null;
    case "report":
      return legacy.report
        ? { variant: "report", report: legacy.report }
        : null;
    case "chat":
      return {
        variant: "chat",
        title: legacy.title,
        summary: legacy.summary,
        chatAction: legacy.chatAction,
        evidence: legacy.evidence,
      };
    case "opinion":
      return {
        variant: "opinion",
        opinion: legacy.opinion,
        summary: legacy.summary,
      };
  }
}
