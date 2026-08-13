// 文档解析、文稿元数据抽取和字段证据的业务契约。

export interface UploadedFileRef {
  name: string;
  url: string;
  uploadId?: string;
  uploadedName?: string;
  fileType?: string;
  [key: string]: unknown;
}

export interface DocumentParseInput {
  uploadedFiles: UploadedFileRef[];
  promptTemplateId?: string;
}

export interface DocumentParseSection {
  fileName?: string;
  uploadId?: string;
  markdown: string;
  source?: string;
  [key: string]: unknown;
}

export interface DocumentParseOutput {
  answer: string;
  sections: DocumentParseSection[];
}

export interface MetadataInputSection {
  sectionId: string;
  titlePath?: string[];
  pageRange?: [number] | [number, number];
  text: string;
}

export interface DocumentMetadataExtractionInput {
  type: 'document_metadata';
  action: 'extract_document_metadata';
  documentId?: string;
  filename?: string;
  target?: string;
  sections: MetadataInputSection[];
}

export interface MetadataEvidence {
  quote?: string;
  pageNo?: number | null;
  startOffset?: number | null;
  endOffset?: number | null;
  [key: string]: unknown;
}

export interface MetadataAnnotation {
  tag: string;
  values: string[];
  evidence?: MetadataEvidence | null;
  [key: string]: unknown;
}

export interface DocumentMetadataResult {
  sectionId: string;
  annotations: MetadataAnnotation[];
}

export interface DocumentMetadataExtractionOutput {
  templateType: 'document_metadata_collection';
  schemaVersion?: string;
  documentId?: string;
  results: DocumentMetadataResult[];
}
