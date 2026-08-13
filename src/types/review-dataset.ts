// 上传审阅确认数据的持久化契约。

export type ReviewTarget = 'forecast' | 'financing' | 'analysis' | 'audit' | 'reimburse' | string;

export interface ReviewRecord {
  [key: string]: unknown;
}

export interface ReviewTable {
  id?: string;
  tableId?: string;
  label?: string;
  headers?: string[];
  records: ReviewRecord[];
  [key: string]: unknown;
}

export interface ReviewDocument {
  documentId: string;
  fileId?: string;
  fileName: string;
  fileType?: string;
  previewUrl?: string;
  sourceKey?: string;
  parseMode?: string;
  rawMarkdown?: string;
  sections?: unknown[];
  blocks?: unknown[];
  chunks?: unknown[];
  updatedAt?: string;
  [key: string]: unknown;
}

export interface ReviewExtraction {
  schemaVersion: string;
  fields: unknown[];
  errors: unknown[];
  [key: string]: unknown;
}

export interface ReviewDataset {
  version: number;
  metadataVersion: string;
  target: ReviewTarget;
  confirmedAt: string;
  files: unknown[];
  tables: ReviewTable[];
  documents: ReviewDocument[];
  extractions: ReviewExtraction;
  [key: string]: unknown;
}

export interface ReviewDatasetCounts {
  tableCount: number;
  recordCount: number;
  documentCount: number;
  extractionCount: number;
}
