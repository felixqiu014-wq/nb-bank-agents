// 字段标注和字段归一契约。AI 只负责返回标签，key 由前端元数据表匹配。

import type { AiTriggerMode } from '../registry/ai-component-registry';

export type FieldAnnotationAction = 'annotate_current_table' | 'ask';

export interface FieldAnnotationColumnInput {
  columnIndex: number;
  tag: string;
  name?: string;
  value: string[];
}

export interface FieldAnnotationInput {
  action: FieldAnnotationAction;
  filename?: string;
  sheetName?: string;
  question?: string;
  col?: number;
  columns: FieldAnnotationColumnInput[];
}

export interface FieldAnnotationColumnOutput {
  columnIndex: number;
  tag: string;
  confidence?: number | null;
  reason?: string;
  requiresReview?: boolean;
  [key: string]: unknown;
}

export interface FieldAnnotationOutput {
  schemaVersion?: string;
  templateType: 'field_mapping_collection';
  filename?: string;
  sheetName?: string;
  columns: FieldAnnotationColumnOutput[];
  reviewFields?: unknown[];
  schemas?: unknown[];
  [key: string]: unknown;
}

export interface FieldNormalizationInput {
  filename?: string;
  sheetName?: string;
  columns: FieldAnnotationColumnInput[];
}

export interface FieldNormalizationOutput {
  schemaVersion?: string;
  templateType: 'field_mapping_collection';
  columns: FieldAnnotationColumnOutput[];
}

// ============ upload-review.align：字段归一 Context 契约 ============
// ai.align 组件（表格字段归一 / field_mapping_collection）的 Context Builder 输入输出。
// 输入是页面收集的最小列数据（columnIndex/tag/name/value 标量），原始 DOM / File 对象禁止进入；
// 输出只保留裁剪后的标量列与 provenance 溯源信息（不参与模型推理的字段单独归类，供审计与 Gate）。
// 触发模式与 ai-component-registry 的 AiTriggerMode 保持一致（主动/被动语义正交于确认门禁）。

/** upload-review.align 的调用来源（provenance）：谁触发了对齐请求。 */
export type UploadReviewAlignOrigin =
  | 'manual'
  | 'bot'
  | 'audit-bridge'
  | 'test'
  | string;

/** upload-review.align Context Builder 的列输入（与页面 collectActiveTableColumns 对齐）。 */
export interface UploadReviewAlignColumnInput {
  /** 视图列号（0 基），必填。 */
  columnIndex: number;
  /** 当前候选标签；为空或 __ignore__ 表示未识别/忽略。 */
  tag?: string;
  /** 源表头。 */
  name?: string;
  /** 该列纵向样例值（标量字符串）。 */
  value?: string[];
  [key: string]: unknown;
}

/** upload-review.align Context Builder 的最小输入（页面最小输入；禁止 DOM/File 对象）。 */
export interface UploadReviewAlignContextInput {
  filename?: string;
  sheetName?: string;
  target?: string;
  tableId?: string;
  /** 调用来源（provenance）：manual / bot / audit-bridge / test。 */
  origin?: UploadReviewAlignOrigin;
  /** 触发方式：active=用户主动提交；passive=被动/后台触发；hybrid=两者结合。 */
  trigger?: AiTriggerMode;
  /** 列数据：columnIndex 必填；value 为列纵向样例值（标量）。 */
  columns: UploadReviewAlignColumnInput[];
}

/** upload-review.align Context Builder 产物（裁剪后的模型上下文；全部为标量）。 */
export interface UploadReviewAlignContext {
  /** Builder 来源标识（与 audit.dashboard 等保持一致）。 */
  source: 'upload-review.align';
  /** 触发模式（保留主动/被动语义；页面据此装配触发入口）。 */
  triggerMode: AiTriggerMode;
  /** 溯源信息：文件/表/场景归属；不参与模型字段归一推理，供审计与 Gate。 */
  provenance: {
    origin?: string;
    filename?: string;
    sheetName?: string;
    target?: string;
    tableId?: string;
    /** 参与请求的列数（裁剪后）。 */
    tableCount: number;
    /** 参与请求的列数（裁剪前）。 */
    columnCount: number;
  };
  /** 裁剪后的列数据（仅标量；value 每列最多 5 个样例）。 */
  columns: UploadReviewAlignColumn[];
  /** 序列化后的最小请求载荷，供 uploadReview.fieldAnnotation prompt 的 {{payloadJson}} 占位符使用。 */
  payloadJson: string;
}

/** 裁剪后的列（全部标量，禁止嵌套对象）。 */
export interface UploadReviewAlignColumn {
  columnIndex: number;
  tag: string;
  name: string;
  value: string[];
}
