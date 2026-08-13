// 字段标注和字段归一契约。AI 只负责返回标签，key 由前端元数据表匹配。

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
