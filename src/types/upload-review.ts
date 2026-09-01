// 上传审阅共享契约：宿主、legacy 内核、iframe bridge 和文档模型共用。
// 所有跨窗口、外部 Workflow、localStorage 数据仍然必须经过运行时归一化。

import type { BotRuntimeLike } from './bot';

export type UploadReviewTarget =
  | 'forecast'
  | 'financing'
  | 'analysis'
  | 'audit'
  | 'reimburse'
  | 'bill'
  | 'unknown';

export type UploadReviewMode = 'page' | 'drawer' | 'inline';
export type UploadReviewSourceKind = 'file' | 'sheet' | 'test' | string;
export type UploadReviewLifecycle = 'idle' | 'loading' | 'ready' | 'confirmed' | 'disposed';

export interface UploadReviewConfirmedPayload {
  target: string;
  source: string;
  auxiliary: boolean;
  data: unknown;
}

export interface UploadReviewRemarkPayload {
  remarkId: string;
  quote: string;
  note: string;
}

export interface UploadReviewAlignPayload {
  ok: boolean;
  summary: string;
}

export interface UploadReviewDocumentText {
  text: string;
  fileName: string;
}

export interface UploadReviewDocumentBlockSnapshot {
  blockId?: string;
  text?: string;
}

export interface UploadReviewDocumentSectionSnapshot {
  sectionId?: string;
  title?: string;
  blockIds?: string[];
}

export interface UploadReviewDocumentSnapshot {
  documentId?: string;
  fileName?: string;
  blocks?: UploadReviewDocumentBlockSnapshot[];
  sections?: UploadReviewDocumentSectionSnapshot[];
}

export interface UploadReviewFileSnapshot {
  fileName?: string;
  document?: UploadReviewDocumentSnapshot;
}

export interface UploadReviewRemarkSnapshot {
  remarkId: string;
  quote: string;
  note: string;
}

export interface UploadReviewDocumentSection {
  sectionId: string;
  text: string;
}

export interface UploadReviewDocumentSectionsPayload {
  sections: UploadReviewDocumentSection[];
  documentId: string;
  fileName: string;
  ready: boolean;
}

export interface UploadReviewEvidenceFocusPayload {
  blockId?: string;
  quote?: string;
}

export interface UploadReviewSourceInput {
  file: File;
  uploadId?: string;
  slotId?: string;
  slotIndex?: number | null;
  slotLabel?: string;
  tableId?: string;
  relatedTableIds?: string[];
  [key: string]: unknown;
}

export type UploadReviewFileInput = File | UploadReviewSourceInput;
export type UploadReviewApiHandler = (...args: unknown[]) => unknown;

/** 组件宿主实际依赖的页面 API。其余 legacy action 通过运行时 Object.assign 注入。 */
export interface UploadReviewPageApi {
  openFileDialog?: () => void;
  handleFileInputChange?: (event?: Event) => void;
  handleUploadDragOver?: (event: DragEvent) => void;
  handleUploadDragLeave?: (event?: DragEvent) => void;
  handleUploadDrop?: (event: DragEvent) => void;
  handleFiles?: (files: File[] | UploadReviewSourceInput[] | FileList) => unknown;
  saveTemplateAction?: (event?: Event) => unknown;
  exportTemplateAction?: (event?: Event) => unknown;
  applyTemplateAction?: (event?: Event) => unknown;
  openImportTemplateDialog?: () => void;
  importTemplateFileAction?: (event?: Event) => unknown;
  handleTagSearchInput?: (event?: Event) => unknown;
  addFieldTagGroup?: (event?: Event) => unknown;
  handleTagGroupInputKeydown?: (event: KeyboardEvent) => unknown;
  confirmReviewAction?: (event?: Event) => unknown;
  nextStepAction?: (event: Event) => unknown;
  handleReviewContentClick?: (event: MouseEvent) => unknown;
  handleReviewContentMouseUp?: (event: MouseEvent) => unknown;
  handleReviewContentKeyUp?: (event: KeyboardEvent) => unknown;
  handleReviewContentDragStart?: (event: DragEvent) => unknown;
  handleReviewContentDragOver?: (event: DragEvent) => unknown;
  handleReviewContentDragLeave?: (event: DragEvent) => unknown;
  handleReviewContentDrop?: (event: DragEvent) => unknown;
  handleReviewContentBlur?: (event: FocusEvent) => unknown;
  handleReviewSideMouseEnter?: (event: MouseEvent) => unknown;
  handleReviewSideMouseLeave?: (event: MouseEvent) => unknown;
  handleDocumentOutlineClick?: (event: MouseEvent) => unknown;
  handleDocumentRemarkClick?: (event: MouseEvent) => unknown;
  removeDocumentRemark?: (remarkId: string) => unknown;
  focusDocumentEvidence?: (payload: UploadReviewEvidenceFocusPayload) => unknown;
  focusMetadataEvidence?: (fieldIndex: number, evidenceIndex?: number) => unknown;
  focusDocumentOutline?: (sectionId: string, blockId?: string) => unknown;
  runAutoAlignForActiveTable?: (context?: Record<string, unknown>) => Promise<unknown> | unknown;
  runBotAutoAlign?: (runtime?: BotRuntimeLike) => Promise<unknown> | unknown;
  sendUploadReviewBotQuestion?: (
    text: string,
    options?: { runtime?: BotRuntimeLike }
  ) => Promise<unknown> | unknown;
  listUnmappedFieldsAnswer?: () => string;
  getBotContext?: () => Record<string, unknown>;
  bindFieldTagEvents?: (scope?: Element) => unknown;
  bindTagGroupEvents?: (scope?: Element) => unknown;
  bindFileTabsEvents?: () => unknown;
  bindInlineSheetTabsEvents?: (container?: Element) => unknown;
  bindReviewTableEvents?: (table?: HTMLTableElement) => unknown;
  renderGuideMarkdown?: (text?: string) => string;
  appendGuideMessage?: (text?: string, role?: string) => unknown;
  getDocumentMetadataResults?: () => unknown;
  setDocumentMetadataResults?: (value: unknown) => unknown;
  getActiveBusinessTableId?: () => string;
  setActiveBusinessTableId?: (value: string) => unknown;
  [key: string]: unknown;
}

/** Bootstrap 对外暴露的渲染入口；DOM 细节留在 Bootstrap 内部。 */
export interface UploadReviewBootstrapRenderApi {
  renderReview?: (files: unknown[], append?: boolean) => unknown;
  renderTabs?: () => unknown;
  renderActiveFile?: () => unknown;
  renderSheetTabs?: (...args: unknown[]) => unknown;
  renderInlineSheetTabs?: (container?: Element) => unknown;
  renderDocumentRemarks?: () => unknown;
}

/** legacy bootstrap 暴露给 action/controller 的共享依赖。 */
export interface UploadReviewPageDeps {
  uploadBox?: HTMLElement;
  fileInput?: HTMLInputElement;
  reviewContent?: HTMLElement;
  reviewCanvas?: HTMLElement;
  reviewSubtitle?: HTMLElement;
  uploadStage?: HTMLElement;
  fileTabs?: HTMLElement;
  sheetTabs?: HTMLElement;
  confirmReviewBtn?: HTMLElement;
  nextStepBtn?: HTMLElement;
  templateFileInput?: HTMLInputElement;
  templateSelect?: HTMLSelectElement;
  templateMessage?: HTMLElement;
  tagInput?: HTMLInputElement;
  getReviewFiles?: () => unknown;
  getActiveReviewIndex?: () => number;
  setActiveReviewIndex?: (value: number) => void;
  setActiveSheetIndex?: (value: number) => void;
  handleFiles?: (files: File[] | UploadReviewSourceInput[] | FileList) => unknown;
  saveMappingDraft?: () => unknown;
  buildJsonFromTable?: (table: HTMLTableElement) => unknown;
  saveConfirmedReviewData?: () => UploadReviewConfirmedData;
  getReviewNextUrl?: () => string;
  runAutoAlignForActiveTable?: (context?: Record<string, unknown>) => Promise<unknown> | unknown;
  renderApi?: UploadReviewBootstrapRenderApi;
  focusDocumentEvidence?: (payload: UploadReviewEvidenceFocusPayload) => unknown;
  [key: string]: unknown;
}

export interface UploadReviewSession {
  sessionId: string;
  target: UploadReviewTarget | string;
  source: string;
  scene: string;
  mode: UploadReviewMode;
  lifecycle: UploadReviewLifecycle;
  documentId: string;
  fileName: string;
  confirmed: boolean;
}

export interface UploadReviewConfirmedData {
  target?: string;
  source?: string;
  version?: number;
  confirmedAt?: string;
  files?: unknown[];
  tables?: unknown[];
  documents?: UploadReviewDocumentModel[];
  extractions?: MetadataExtractionResult;
  /** 报销材料与报销单的确定性关联清单；未关联材料必须人工处理。 */
  reimburseMaterials?: unknown[];
  [key: string]: unknown;
}

export interface UploadReviewLegacyOptions {
  target?: UploadReviewTarget | string;
  source?: string;
  scene?: string;
  embedded?: boolean;
  drawer?: boolean;
  auditBridge?: boolean;
  query?: Record<string, unknown>;
  signal?: AbortSignal;
  /** 组件化宿主容器：布局 class 挂在容器上而非 documentElement。 */
  scope?: HTMLElement;
  /** 用户确认并完成业务回流后的回调。 */
  onConfirmed?: (payload: UploadReviewConfirmedPayload) => void;
}

export type UploadReviewLegacyDisposer = () => void;

export interface DocumentSourceRange {
  start?: number;
  end?: number;
  startLine: number;
  endLine: number;
  [key: string]: unknown;
}

export interface DocumentListItem {
  depth: number;
  marker: string;
  text: string;
  [key: string]: unknown;
}

interface DocumentBlockBase {
  type: DocumentBlockType;
  blockId?: string;
  sectionId?: string;
  order?: number;
  headingPath?: string[];
  text: string;
  sourceRange?: DocumentSourceRange;
  fallbackGenerated?: boolean;
  fallbackMarker?: string;
  [key: string]: unknown;
}

export type DocumentBlockType =
  | 'heading'
  | 'paragraph'
  | 'list'
  | 'table'
  | 'blockquote'
  | 'code'
  | 'horizontalRule';

export interface DocumentHeadingBlock extends DocumentBlockBase {
  type: 'heading';
  level: number;
}

export interface DocumentTableBlock extends DocumentBlockBase {
  type: 'table';
  columns: string[];
  rows: string[][];
}

export interface DocumentListBlock extends DocumentBlockBase {
  type: 'list';
  ordered: boolean;
  items: DocumentListItem[];
}

export interface DocumentCodeBlock extends DocumentBlockBase {
  type: 'code';
  language: string;
}

export type DocumentBlock =
  | DocumentHeadingBlock
  | DocumentTableBlock
  | DocumentListBlock
  | DocumentCodeBlock
  | (DocumentBlockBase & {
      type: 'paragraph' | 'blockquote' | 'horizontalRule';
    });

export interface DocumentSection {
  sectionId: string;
  parentSectionId: string | null;
  level: number;
  title: string;
  headingPath: string[];
  virtual: boolean;
  blockIds: string[];
}

export interface DocumentChunk {
  chunkId: string;
  documentId: string;
  sectionId: string;
  headingPath: string[];
  partIndex: number;
  blockIds: string[];
  charCount: number;
}

export interface DocumentImageMarker {
  imageId: string;
  type: 'image';
  url: string;
  filename: string;
  sectionId: string;
  headingPath: string[];
  contextText: string;
  uploadStatus: 'ready' | 'pending';
}

export interface DocumentModelSource {
  documentId?: string;
  fileId?: string;
  fileName?: string;
  fileType?: string;
  previewUrl?: string;
  url?: string;
  /** 文档正文中解析出的 MinIO/远程图片地址，供点击 AI 辅助对齐时批量提交。 */
  imageUrls?: string[];
  imageMarkers?: DocumentImageMarker[];
  sourceKey?: string;
  key?: string;
  parseMode?: string;
  rawMarkdown?: unknown;
  markdown?: unknown;
  updatedAt?: string;
}

export interface DocumentModelOptions {
  maxChunkSize?: number;
}

export interface UploadReviewDocumentModel {
  schemaVersion: 'markdown_document_v1' | string;
  documentId: string;
  fileId: string;
  fileName: string;
  fileType: string;
  previewUrl: string;
  /** 文档视图内全部已标记图片 URL，不因切换到图片面板而丢失文档上下文。 */
  imageUrls: string[];
  imageMarkers: DocumentImageMarker[];
  sourceKey: string;
  parseMode: string;
  rawMarkdown: string;
  sections: DocumentSection[];
  blocks: DocumentBlock[];
  chunks: DocumentChunk[];
  updatedAt: string;
}

export interface WorkflowDocumentPayloadFallback {
  fileName?: unknown;
  filename?: unknown;
  name?: unknown;
  previewUrl?: unknown;
  url?: unknown;
  imageUrls?: unknown;
  sourceKey?: unknown;
  key?: unknown;
  [key: string]: unknown;
}

export interface WorkflowDocumentPayload {
  fileName: string;
  previewUrl: string;
  sourceKey: string;
  markdown: string;
}

export interface MetadataEvidenceReference {
  documentId?: string;
  fileId?: string;
  fileName?: string;
  sectionId?: string;
  blockId?: string;
  quote?: string;
  startOffset?: number | null;
  endOffset?: number | null;
  valid?: boolean;
  validationMessage?: string;
  [key: string]: unknown;
}

export type MetadataFieldStatus = 'pending' | 'needs_review' | 'auto' | 'confirmed' | string;

export interface MetadataSchemaField {
  key?: string;
  fieldKey?: string;
  label?: string;
  type?: string;
  unit?: string;
  requirement?: string;
  note?: string;
  [key: string]: unknown;
}

export interface MetadataSchema {
  fields?: MetadataSchemaField[];
  tagGroups?: Array<{ tags?: MetadataSchemaField[]; [key: string]: unknown }>;
  [key: string]: unknown;
}

export interface MetadataExtractionField {
  fieldId: string;
  key: string;
  label: string;
  value: unknown;
  normalizedValue: unknown;
  valueType: string;
  unit: string;
  requirement: string;
  note: string;
  confidence: number | null;
  status: MetadataFieldStatus;
  manuallyRevised: boolean;
  evidence: MetadataEvidenceReference[];
  [key: string]: unknown;
}

export interface MetadataExtractionResult {
  schemaVersion: 'document_metadata_v1' | string;
  /** 文件/Section/图片记录集合；fields 保留兼容旧版平面字段消费。 */
  records?: unknown;
  fields: MetadataExtractionField[];
  errors: string[];
  filledFieldCount: number;
  pendingFieldCount: number;
  validFieldCount: number;
  invalidFieldCount: number;
}

export type AuditBridgeInboundMessage =
  | { type: 'audit:load-files'; files: unknown }
  | { type: 'audit:focus-text'; text: unknown }
  | { type: 'audit:remove-remark'; remarkId: unknown }
  | { type: 'audit:get-document-text' }
  | { type: 'audit:get-document-sections' }
  | { type: 'audit:run-align' };

export interface AuditBridgeOutboundMessage {
  type:
    | 'audit:bridge-ready'
    | 'audit:focus-result'
    | 'audit:document-text'
    | 'audit:document-sections'
    | 'audit:remark-added'
    | 'audit:remark-removed'
    | 'audit:align-done';
  [key: string]: unknown;
}

export interface UploadReviewBridgeMessage {
  source: 'audit-review-bridge';
  type: string;
  [key: string]: unknown;
}

export interface UploadReviewBridge {
  readonly source: 'audit-review-bridge';
  readonly token: string;
  readonly targetOrigin: string;
  post(payload: AuditBridgeOutboundMessage): void;
  destroy(): void;
}

export interface UploadReviewSlotManager {
  setPendingSlot?: (slotId: string) => void;
  assignFiles?: (files: File[] | FileList) => unknown;
  getSources?: () => UploadReviewSourceInput[];
  getFiles?: () => File[];
  canStart?: () => boolean;
  getMissing?: () => string[];
  showMissing?: () => void;
}

export type UploadReviewBotRuntime = BotRuntimeLike;

// ============ R0：审阅架构重构契约（ReviewPackage 数据边界） ============
// 依据 docs/审阅架构重构计划.md R0：
// - Review 只接收当前资料包，禁止从全局 reviewFiles 推断并展示所有包。
// - 展示能力由 mode + features 参数化，能力必须收敛到 ReviewMode + ReviewFeatures。

/** R0 审阅模式：page（独立页自渲染顶栏）/ drawer（抽屉外壳）/ embedded（场景内嵌）/ readonly（只读证据） */
export type ReviewMode = 'page' | 'drawer' | 'embedded' | 'readonly';

/** 展示能力参数化：mode 预设 + 局部覆盖；缺失字段视为关闭。 */
export interface ReviewFeatures {
  /** 当前包文件导航 */
  showFileNav?: boolean;
  /** 场景级包导航（仅 page 模式可选开启） */
  showPackageNav?: boolean;
  /** 元数据面板展示 */
  showMetadata?: boolean;
  /** 元数据可编辑（readonly 强制关闭） */
  editableMetadata?: boolean;
  /** 添加文件 */
  showAddFile?: boolean;
  /** 撤回 / 暂存 */
  showUndo?: boolean;
  /** 确认审阅 */
  showConfirm?: boolean;
  /** 进度 */
  showProgress?: boolean;
  /** 内容编辑 */
  contentEditable?: boolean;
  [key: string]: unknown;
}

/** R0 数据边界内的单文件最小契约（导航与归属所需字段；扩展字段走 index signature）。 */
export interface ReviewPackageFile {
  /** 包内稳定 id：优先 fileName，缺失回退 uploadId / 序号 */
  fileId: string;
  fileName: string;
  uploadId?: string;
  sourceKey?: string;
  previewUrl?: string;
  sourceKind?: string;
  slotId?: string;
  slotIndex?: number | null;
  slotLabel?: string;
  tableId?: string;
  markdown?: string;
  [key: string]: unknown;
}

/** R0 资料包：Review 的数据边界 —— 只展示当前包，不读取全局 reviewFiles。 */
export interface ReviewPackage {
  /** 包 id：slotId 或无 slot 包 id（'__noslot__'） */
  packageId: string;
  label: string;
  files: ReviewPackageFile[];
  /** 包内文件数（便捷派生，可选） */
  fileCount?: number;
  /** 场景包列表中的下标（可选） */
  index?: number;
  [key: string]: unknown;
}

/** 构建审阅上下文的输入。 */
export interface ReviewContextOptions {
  target?: string;
  scene?: string;
  mode?: ReviewMode | string;
  package: ReviewPackage;
  features?: ReviewFeatures;
}

/** 当前审阅上下文：场景 + 当前包 + 能力配置。 */
export interface ReviewContext {
  target: string;
  scene: string;
  mode: ReviewMode;
  package: ReviewPackage;
  features: ReviewFeatures;
  [key: string]: unknown;
}
