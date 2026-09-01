// 元数据记录模型：把文件、文档、图片和表格字段统一到“记录 → 字段 → 多值”的结构。
// 该模型只负责后方数据归一和序列化，不绑定具体 UI。

export type MetadataRecordKind = 'file' | 'field' | 'document' | 'image' | 'invoice' | 'payment' | string;

export interface MetadataRecordSource {
  documentId?: string;
  fileId?: string;
  fileName?: string;
  imageId?: string;
  pageIndex?: number | null;
  sectionId?: string;
  sheetName?: string;
  sourceColumnIndex?: number;
  [key: string]: unknown;
}

export interface MetadataValue {
  value: string;
  occurrence: number;
  sourceFieldId?: string;
  sourceColumnIndex?: number;
  [key: string]: unknown;
}

export interface MetadataRecordField {
  fieldId: string;
  key: string;
  label: string;
  values: MetadataValue[];
  confidence?: number | null;
  requiresReview?: boolean;
  evidence?: unknown;
  [key: string]: unknown;
}

export interface MetadataRecord {
  recordId: string;
  recordType: MetadataRecordKind;
  source: MetadataRecordSource;
  fields: MetadataRecordField[];
  [key: string]: unknown;
}

export interface MetadataRecordCollection {
  version: 'metadata_records_v1';
  owner: {
    documentId?: string;
    fileId?: string;
    fileName?: string;
    [key: string]: unknown;
  };
  records: MetadataRecord[];
}

interface ExtractionFieldInput {
  fieldId?: unknown;
  key?: unknown;
  tag?: unknown;
  label?: unknown;
  value?: unknown;
  values?: unknown;
  confidence?: unknown;
  requiresReview?: unknown;
  evidence?: unknown;
  imageRef?: unknown;
  [key: string]: unknown;
}

interface ImageCollectionInput {
  source?: Record<string, unknown>;
  fields?: unknown[];
}

interface DocumentSectionInput {
  sectionId: string;
  annotations?: unknown[];
}

interface DocumentCollectionInput {
  documentId?: string;
  results?: DocumentSectionInput[];
}

interface TableColumnInput {
  columnIndex: number;
  key?: unknown;
  tag?: unknown;
  label?: unknown;
  value?: unknown;
  values?: unknown;
  confidence?: unknown;
  requiresReview?: unknown;
  [key: string]: unknown;
}

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : value == null ? '' : String(value).trim();
}

function valuesOf(value: unknown, values: unknown): string[] {
  const source = Array.isArray(values) ? values : value == null ? [] : [value];
  return source.map(text).filter(Boolean);
}

function recordTypeForSource(source: MetadataRecordSource): MetadataRecordKind {
  return source.imageId ? 'image' : source.sectionId ? 'document' : source.sheetName ? 'field' : 'file';
}

function imageSource(field: ExtractionFieldInput, collection: ImageCollectionInput): MetadataRecordSource {
  const ref = field.imageRef && typeof field.imageRef === 'object'
    ? field.imageRef as Record<string, unknown>
    : {};
  const source = collection.source || {};
  const sourceKind = text(source.sourceKind);
  const imageId = text(ref.imageId || (sourceKind === 'image' ? source.sourceId : ''));
  const fileName = text(ref.filename || source.fileName || source.filename);
  const pageIndex = typeof ref.pageIndex === 'number' ? ref.pageIndex : null;
  return {
    documentId: text(source.documentId),
    fileId: text(source.fileId),
    fileName,
    imageId,
    pageIndex,
    ...(sourceKind ? { sourceKind } : {}),
    ...(text(ref.url) ? { url: text(ref.url) } : {})
  };
}

function fieldKey(field: ExtractionFieldInput): string {
  return text(field.key || field.tag || field.label);
}

function appendFieldValue(
  target: MetadataRecordField,
  value: string,
  sourceFieldId: string,
  sourceColumnIndex?: number
): void {
  target.values.push({
    value,
    occurrence: target.values.length,
    sourceFieldId: sourceFieldId || undefined,
    ...(Number.isInteger(sourceColumnIndex) ? { sourceColumnIndex } : {})
  });
}

function mergeExtractionField(record: MetadataRecord, field: ExtractionFieldInput, index: number): void {
  const key = fieldKey(field);
  if (!key) return;
  const label = text(field.label || field.tag || field.key || key);
  let target = record.fields.find(item => item.key === key);
  if (!target) {
    target = {
      fieldId: `${record.recordId}::${key}`,
      key,
      label,
      values: [],
      confidence: typeof field.confidence === 'number' ? field.confidence : null,
      requiresReview: field.requiresReview === true,
      evidence: field.evidence
    };
    record.fields.push(target);
  } else {
    target.requiresReview = target.requiresReview === true || field.requiresReview === true;
    if (target.confidence == null && typeof field.confidence === 'number') target.confidence = field.confidence;
  }
  const sourceFieldId = text(field.fieldId) || `${record.recordId}::source-${index + 1}`;
  valuesOf(field.value, field.values).forEach(value => appendFieldValue(target!, value, sourceFieldId));
}

/** 将图片/发票字段按 imageId 分组，保留同一字段的多个值和来源。 */
export function buildImageMetadataRecords(
  collection: ImageCollectionInput,
  owner: MetadataRecordCollection['owner'] = {}
): MetadataRecordCollection {
  const source = collection.source || {};
  const fallbackSource: MetadataRecordSource = {
    documentId: text(owner.documentId || source.documentId),
    fileId: text(owner.fileId || source.fileId),
    fileName: text(owner.fileName || source.fileName || source.filename)
  };
  const records = new Map<string, MetadataRecord>();
  const fields = Array.isArray(collection.fields) ? collection.fields : [];
  fields.forEach((raw, index) => {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return;
    const field = raw as ExtractionFieldInput;
    const sourceRef = imageSource(field, collection);
    const hasImage = Boolean(sourceRef.imageId);
    const recordId = hasImage
      ? `image:${sourceRef.imageId}`
      : `file:${sourceRef.fileName || fallbackSource.fileName || 'unknown'}`;
    let record = records.get(recordId);
    if (!record) {
      const recordSource = {
        ...fallbackSource,
        ...sourceRef,
        fileName: sourceRef.fileName || fallbackSource.fileName
      };
      record = {
        recordId,
        recordType: hasImage ? 'image' : recordTypeForSource(recordSource),
        source: recordSource,
        fields: []
      };
      records.set(recordId, record);
    }
    mergeExtractionField(record, field, index);
  });
  return {
    version: 'metadata_records_v1',
    owner,
    records: [...records.values()]
  };
}

/**
 * 将表格列映射成一条 field 记录。
 * 同一 canonical key 的多列不会互相覆盖，而是按 sourceColumnIndex 形成多个值。
 */
/** 将正文元数据按 Section 生成记录，避免不同 Section 的同名字段互相覆盖。 */
export function buildDocumentMetadataRecords(
  collection: DocumentCollectionInput,
  owner: MetadataRecordCollection['owner'] = {}
): MetadataRecordCollection {
  const records: MetadataRecord[] = [];
  (collection.results || []).forEach(section => {
    const record: MetadataRecord = {
      recordId: `section:${section.sectionId}`,
      recordType: 'document',
      source: {
        ...owner,
        documentId: collection.documentId || owner.documentId,
        sectionId: section.sectionId
      },
      fields: []
    };
    (section.annotations || []).forEach((raw, index) => {
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return;
      const annotation = raw as Record<string, unknown>;
      mergeExtractionField(record, {
        fieldId: annotation.fieldId || `annotation:${section.sectionId}:${index + 1}`,
        key: annotation.key || annotation.tag,
        label: annotation.label || annotation.tag,
        values: annotation.values,
        value: annotation.value,
        confidence: annotation.confidence,
        requiresReview: annotation.requiresReview,
        evidence: annotation.evidence
      }, index);
    });
    records.push(record);
  });
  return {
    version: 'metadata_records_v1',
    owner,
    records
  };
}

export function buildTableMetadataRecord(
  columns: TableColumnInput[],
  source: MetadataRecordSource = {},
  recordId = `field:${source.fileName || source.sheetName || 'current'}`
): MetadataRecord {
  const record: MetadataRecord = {
    recordId,
    recordType: 'field',
    source,
    fields: []
  };
  columns.forEach((column, index) => {
    const key = text(column.key || column.tag || column.label);
    if (!key) return;
    const field: ExtractionFieldInput = {
      ...column,
      fieldId: `column:${column.columnIndex ?? index}`,
      key,
      label: text(column.label || column.tag || key),
      value: column.value,
      values: column.values
    };
    let target = record.fields.find(item => item.key === key);
    if (!target) {
      target = {
        fieldId: `${recordId}::${key}`,
        key,
        label: text(column.label || column.tag || key),
        values: [],
        confidence: typeof column.confidence === 'number' ? column.confidence : null,
        requiresReview: column.requiresReview === true
      };
      record.fields.push(target);
    }
    valuesOf(field.value, field.values).forEach(value => appendFieldValue(
      target!,
      value,
      `column:${column.columnIndex ?? index}`,
      column.columnIndex ?? index
    ));
  });
  return record;
}
