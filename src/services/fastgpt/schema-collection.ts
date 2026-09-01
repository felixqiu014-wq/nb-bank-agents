// 统一 AI Schema 解码/归一 Helper：页面（field_mapping_collection 字段归一）与机器人
// （document_metadata_collection 文稿元数据）共用同一套外壳查找、候选提取与归一化约定。
//
// - 解码：从 SSE 事件 / delta 文本 / 任意嵌套对象中查找指定 templateType 外壳，
//   统一处理字符串 JSON、Markdown 代码块、result/schema/cybchsQC 等包装层级；
// - 归一：field 按 columns/reviewFields；document 按单 Section 的 sectionId 渐进归一，
//   不做跨 Section 全局聚合；
// - fail-closed：解码不到外壳时必须由调用方显式失败，本模块不把「无 schema」静默当成成功业务结果。

import { extractJsonCandidates, parseAiJson } from '../../registry/output-parser-registry';
import { isRecord } from '../../utils/coerce';
import {
  buildDocumentMetadataRecords,
  buildImageMetadataRecords,
  type MetadataRecordCollection
} from '../metadata/metadata-records';

export { extractJsonCandidates };

/** field_mapping_collection 归一后的结构化外壳（页面字段归一消费）。 */
export interface FieldMappingCollection {
  templateType?: string;
  schemaVersion?: string;
  columns?: Array<Record<string, unknown>>;
  schemas?: Array<Record<string, unknown>>;
  reviewFields?: Array<Record<string, unknown>>;
  [key: string]: unknown;
}

/** 图片/非表格字段提取结果（下一步场景的数据支撑）。 */
export interface FieldExtractionCollection {
  templateType: 'field_extraction_collection';
  schemaVersion?: string;
  source?: Record<string, unknown>;
  fields?: Array<Record<string, unknown>>;
  /** 按 imageId/file 归属的后方记录模型；fields 保留用于兼容旧消费方。 */
  records?: MetadataRecordCollection;
  warnings?: unknown[];
  [key: string]: unknown;
}

/** document_metadata_collection 单 Section 结果项（机器人文稿元数据消费）。 */
export interface DocumentMetadataSection {
  sectionId: string;
  annotations: DocumentMetadataAnnotation[];
}

/** document_metadata_collection 单条 annotation 归一结构。 */
export interface DocumentMetadataAnnotation {
  tag: string;
  values: string[];
  confidence: unknown;
  reason: string;
  requiresReview: boolean;
  evidence: unknown;
}

/** document_metadata_collection 解码/归一后的结构化外壳（按 sectionId 渐进结果）。 */
export interface DocumentMetadataCollection {
  templateType: 'document_metadata_collection';
  schemaVersion?: string;
  documentId?: string;
  results?: DocumentMetadataSection[];
  /** 按 Section 归属的后方记录模型；results 保留用于兼容旧消费方。 */
  records?: MetadataRecordCollection;
  [key: string]: unknown;
}

/** 解码图片字段提取集合。 */
export function findFieldExtractionCollection(value: unknown): FieldExtractionCollection | null {
  const found = findCollectionByTemplateType(value, 'field_extraction_collection');
  return found as FieldExtractionCollection | null;
}

/** 归一图片字段提取结果，保持 source/evidence，不生成表格 columnIndex。 */
export function normalizeFieldExtractionCollection(value: unknown): FieldExtractionCollection | null {
  if (!isRecord(value) || value.templateType !== 'field_extraction_collection') return null;
  const fields = Array.isArray(value.fields)
    ? value.fields.filter(isRecord).map(field => {
        // 已发布图片 Workflow 返回 key/label/value/values；前端统一消费 tag/values。
        const tag = typeof field.tag === 'string' && field.tag.trim()
          ? field.tag.trim()
          : typeof field.key === 'string' && field.key.trim()
            ? field.key.trim()
            : typeof field.label === 'string' ? field.label.trim() : '';
        const rawValues = Array.isArray(field.values)
          ? field.values
          : field.value !== undefined && field.value !== null ? [field.value] : [];
        const values = rawValues
          .filter(item => typeof item === 'string' || typeof item === 'number' || typeof item === 'boolean')
          .map(item => String(item).trim())
          .filter(Boolean);
        const normalizedField: Record<string, unknown> = {
          ...field,
          tag,
          values,
          confidence: typeof field.confidence === 'number' && Number.isFinite(field.confidence)
            ? Math.max(0, Math.min(1, field.confidence))
            : null,
          requiresReview: field.requiresReview === true || !tag || values.length === 0
        };
        if (typeof field.fieldId === 'string') normalizedField.fieldId = field.fieldId;
        return normalizedField;
      })
    : [];
  const normalized = {
    ...value,
    templateType: 'field_extraction_collection' as const,
    schemaVersion: typeof value.schemaVersion === 'string' ? value.schemaVersion : '1.0',
    fields
  };
  const source = isRecord(value.source) ? value.source : {};
  const owner = {
    documentId: typeof source.documentId === 'string' ? source.documentId : undefined,
    fileId: typeof source.fileId === 'string' ? source.fileId : undefined,
    fileName: typeof source.fileName === 'string'
      ? source.fileName
      : typeof source.filename === 'string' ? source.filename : undefined
  };
  return {
    ...normalized,
    records: buildImageMetadataRecords(normalized, owner)
  };
}

interface FindCollectionOptions {
  /** 识别 { sectionId, annotations } 单 Section 外壳并包装为 collection（document 专用）。 */
  wrapSingleSection?: boolean;
  /** 优先扫描的包装键（field 双协议 wrapper 专用，如 cybchsQC/pluginOutput）。 */
  priorityKeys?: string[];
}

/** field 双协议 wrapper 中可能包裹外壳的优先键（与历史探测对齐）。 */
const FIELD_PRIORITY_KEYS = [
  'cybchsQC', 'pluginOutput', 'customOutputs', 'updateVarResult',
  'tool', 'responseData', 'childrenResponses'
];

/**
 * 统一外壳查找：在任意值（SSE 事件 / delta 文本 / 嵌套对象）中查找指定 templateType 外壳。
 * 与 output-parser-registry 的 findCollection 同源，但补充单 Section 外壳与 priorityKeys 支持，
 * 供页面（field）与机器人（document）复用同一套解码约定。
 */
function findCollectionByTemplateType(
  value: unknown,
  templateType: string,
  options: FindCollectionOptions = {},
  visited = new Set<object>()
): Record<string, unknown> | null {
  if (value == null) return null;

  if (typeof value === 'string') {
    const text = value.trim();
    if (!text.includes(templateType)) return null;
    const parsed = parseAiJson(text);
    return parsed == null ? null : findCollectionByTemplateType(parsed, templateType, options);
  }

  if (typeof value !== 'object' || visited.has(value)) return null;
  visited.add(value);

  if (Array.isArray(value)) {
    for (const item of value) {
      const found = findCollectionByTemplateType(item, templateType, options, visited);
      if (found) return found;
    }
    return null;
  }

  const record = value as Record<string, unknown>;
  if (record.templateType === templateType) return record;

  // 单 Section 外壳（document 专用）：{ sectionId, annotations } → 包装为单结果 collection。
  if (options.wrapSingleSection
    && typeof record.sectionId === 'string'
    && Array.isArray(record.annotations)) {
    return { templateType, results: [{ sectionId: record.sectionId, annotations: record.annotations }] };
  }

  // 常见包装层级：result / schema 先于其余字段（与既有解码顺序一致）。
  if (isRecord(record.result)) {
    const found = findCollectionByTemplateType(record.result, templateType, options, visited);
    if (found) return found;
  }
  if (isRecord(record.schema)) {
    const found = findCollectionByTemplateType(record.schema, templateType, options, visited);
    if (found) return found;
  }

  // 双协议 wrapper 的优先键（field 专用），如 cybchsQC/pluginOutput/tool 等。
  if (options.priorityKeys?.length) {
    for (const key of options.priorityKeys) {
      const found = findCollectionByTemplateType(record[key], templateType, options, visited);
      if (found) return found;
    }
  }

  for (const child of Object.values(record)) {
    const found = findCollectionByTemplateType(child, templateType, options, visited);
    if (found) return found;
  }
  return null;
}

/** 解码 field_mapping_collection 外壳（页面字段归一专用）。 */
export function findFieldMappingCollection(value: unknown): FieldMappingCollection | null {
  const found = findCollectionByTemplateType(value, 'field_mapping_collection', {
    priorityKeys: FIELD_PRIORITY_KEYS
  });
  return found as FieldMappingCollection | null;
}

/** 解码 document_metadata_collection 外壳（机器人文稿元数据专用，含单 Section 外壳）。 */
export function findDocumentMetadataCollection(value: unknown): DocumentMetadataCollection | null {
  const found = findCollectionByTemplateType(value, 'document_metadata_collection', {
    wrapSingleSection: true
  });
  return found as DocumentMetadataCollection | null;
}

/**
 * 从流式累积文本中提取全部指定外壳（容忍前后杂质/重复片段，按签名去重）。
 * 每个候选独立解码，不做跨候选全局聚合；由调用方按 sectionId 渐进消费。
 */
export function findCollectionsFromText(
  text: string,
  templateType: string,
  options: FindCollectionOptions = {}
): Array<Record<string, unknown>> {
  const collections: Array<Record<string, unknown>> = [];
  const seen = new Set<string>();
  for (const candidate of extractJsonCandidates(String(text || ''))) {
    try {
      const found = findCollectionByTemplateType(JSON.parse(candidate), templateType, options);
      if (!found) continue;
      const signature = JSON.stringify(found);
      if (seen.has(signature)) continue;
      seen.add(signature);
      collections.push(found);
    } catch {
      // 候选可能只是流式中间片段，继续尝试后续候选。
    }
  }
  return collections;
}

/**
 * 归一 field_mapping_collection 外壳：columns/schemas 保留对象项，reviewFields 要求整数 columnIndex。
 * 返回 null 表示输入不是可归一对象（fail-closed：调用方须处理无 schema 场景）。
 */
export function normalizeFieldMappingSchema(value: unknown): FieldMappingCollection | null {
  if (!isRecord(value)) return null;
  const columns = Array.isArray(value.columns)
    ? value.columns.filter(isRecord)
    : undefined;
  const schemas = Array.isArray(value.schemas)
    ? value.schemas
        .filter(isRecord)
        .map(item => ({
          ...item,
          columns: Array.isArray(item.columns) ? item.columns.filter(isRecord) : []
        }))
    : undefined;
  const reviewFields = Array.isArray(value.reviewFields)
    ? value.reviewFields
        .filter(isRecord)
        .map(item => ({ ...item, columnIndex: Number(item.columnIndex) }))
        .filter(item => Number.isInteger(item.columnIndex))
    : [];
  return {
    ...value,
    templateType: typeof value.templateType === 'string' ? value.templateType : undefined,
    schemaVersion: typeof value.schemaVersion === 'string' ? value.schemaVersion : undefined,
    columns,
    schemas,
    reviewFields
  };
}

/**
 * 归一 document_metadata_collection 外壳：按单 Section 的 sectionId 渐进归一，
 * 只保留已知 sectionId（knownSectionIds 传入时），annotations 统一为
 * tag/values/confidence/reason/requiresReview/evidence 结构。
 * 返回 null 表示输入不是 document_metadata_collection 外壳（fail-closed 交给调用方）。
 */
export function normalizeDocumentMetadataCollection(
  value: unknown,
  knownSectionIds?: Set<string>
): DocumentMetadataCollection | null {
  if (!isRecord(value) || value.templateType !== 'document_metadata_collection') return null;
  const results = Array.isArray(value.results)
    ? value.results
        .filter((item): item is Record<string, unknown> => (
          isRecord(item)
          && typeof item.sectionId === 'string'
          && (!knownSectionIds || knownSectionIds.has(item.sectionId))
        ))
        .map(item => ({
          sectionId: item.sectionId as string,
          annotations: Array.isArray(item.annotations)
            ? item.annotations
                .filter(isRecord)
                .map(normalizeDocumentAnnotation)
                .filter(annotation => annotation.tag && annotation.values.length)
            : []
        }))
    : [];
  const documentId = typeof value.documentId === 'string' ? value.documentId : '';
  const normalized = {
    templateType: 'document_metadata_collection' as const,
    schemaVersion: typeof value.schemaVersion === 'string' ? value.schemaVersion : '1.0',
    documentId,
    results
  };
  return {
    ...normalized,
    records: buildDocumentMetadataRecords(normalized, { documentId })
  };
}

function normalizeDocumentAnnotation(annotation: Record<string, unknown>): DocumentMetadataAnnotation {
  return {
    tag: String(annotation.tag || '').trim(),
    values: Array.isArray(annotation.values)
      ? annotation.values.map(value => String(value ?? '').trim()).filter(Boolean)
      : annotation.value == null
        ? []
        : [String(annotation.value).trim()].filter(Boolean),
    confidence: annotation.confidence ?? null,
    reason: String(annotation.reason || '').trim(),
    requiresReview: Boolean(annotation.requiresReview),
    evidence: annotation.evidence || null
  };
}
