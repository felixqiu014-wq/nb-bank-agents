// 上传审阅运行时状态：集中描述 Bootstrap 跨函数共享的可变数据。
// 该模块不依赖 DOM、Vue 或 legacy window，外部输入统一先经过归一化。

import type {
  DocumentTableBlock,
  MetadataEvidenceReference,
  MetadataExtractionField,
  MetadataExtractionResult,
  UploadReviewDocumentModel
} from '../../types/upload-review';
import { isRecord, text } from '../../utils/coerce';

export interface ReviewSheet {
  sheetName: string;
  tableId?: string;
  block: DocumentTableBlock;
  [key: string]: unknown;
}

/** 多 Sheet 纵向合并视图的固定 Sheet 名（表头并集、跨表同名列合并、数据追加）。 */
export const MERGED_SHEET_NAME = '合并 Sheets';

/**
 * 多 Sheet 纵向合并（字段归一的合并审阅视图）。
 *
 * 列槽位归属规则（参照字段归一工作台语义）：
 * - 同一 Sheet 内的重复列名完整保留（各自独立建槽位，不按列名去重）；
 * - 跨 Sheet 同名列合并到首次出现的槽位（后续 Sheet 首次遇到该列名时复用锚点）；
 * - 各 Sheet 数据行按“本 Sheet 列 → 槽位”映射追加，缺失列补空；
 * - 无有效 Sheet 时返回 null（调用方回退到当前 Sheet）。
 */
export function buildMergedSheet(sheets: ReviewSheet[]): ReviewSheet | null {
  const list = (Array.isArray(sheets) ? sheets : [])
    .filter(sheet => sheet && Array.isArray(sheet.block?.columns) && sheet.block.columns.length > 0);
  if (!list.length) return null;
  // 跨 Sheet 锚点：列名 → 首次分配槽位（同 Sheet 内重复列不覆盖锚点）。
  const firstSlotByColumn = new Map<string, number>();
  const columns: string[] = [];
  // 每个 Sheet 的“本 Sheet 列 index → 槽位 index”映射（与 columns 构建同源）。
  const slotByColumnIndex: number[][] = [];
  list.forEach(sheet => {
    const seenInSheet = new Set<string>();
    const sheetSlots: number[] = [];
    sheet.block.columns.forEach(column => {
      if (seenInSheet.has(column)) {
        // 本 Sheet 内重复列：完整保留，各自新建槽位（不覆盖跨 Sheet 锚点）。
        sheetSlots.push(columns.length);
        columns.push(column);
        return;
      }
      seenInSheet.add(column);
      const existing = firstSlotByColumn.get(column);
      if (existing != null) {
        // 跨 Sheet 同名列：复用首次出现的槽位。
        sheetSlots.push(existing);
        return;
      }
      firstSlotByColumn.set(column, columns.length);
      sheetSlots.push(columns.length);
      columns.push(column);
    });
    slotByColumnIndex.push(sheetSlots);
  });
  const rows: string[][] = [];
  list.forEach((sheet, sheetIndex) => {
    const slots = slotByColumnIndex[sheetIndex];
    // 合并审阅视图只保留有效数据行；源 Sheet 视图仍保留原始空行，不改变原文件展示。
    sheet.block.rows
      .filter(row => row.some(value => String(value ?? '').trim() !== ''))
      .forEach(row => {
      const merged = new Array<string>(columns.length).fill('');
      sheet.block.columns.forEach((_, index) => {
        const target = slots[index];
        if (target == null) return;
        merged[target] = row[index] ?? '';
      });
      rows.push(merged);
      });
  });
  return {
    sheetName: MERGED_SHEET_NAME,
    tableId: list[0]?.tableId,
    block: {
      type: 'table' as const,
      columns,
      rows,
      text: [columns.join(' | '), ...rows.map(row => row.join(' | '))].join('\n')
    }
  };
}

export interface ReviewFile {
  fileName: string;
  uploadedName?: string;
  uploadId?: string;
  sourceKey?: string;
  previewUrl?: string;
  sourceKind?: string;
  sourceId?: string;
  slotId?: string;
  slotIndex?: number | null;
  slotLabel?: string;
  tableId?: string;
  relatedTableIds?: string[];
  markdown?: string;
  localSheets?: ReviewSheet[];
  document?: UploadReviewDocumentModel | null;
  /** 合并文档视图使用的跨源元数据快照；普通文件不设置。 */
  metadataExtractions?: MetadataExtractionResult;
  blocks: UploadReviewDocumentModel['blocks'];
  sheets: ReviewSheet[];
  warnings: string[];
  [key: string]: unknown;
}

/** 与当前表格、文件和 Sheet 绑定的映射草稿。 */
export interface MappingDraftItem {
  columnIndex: number;
  key: string;
  label: string;
  /** AI 返回的原始标签，兼容草稿展示与审计。 */
  sourceTag?: string;
  /** AI 标签解析后的 canonical key，恢复和 records 生成使用该值。 */
  canonicalKey?: string;
  /** AI 归一结果无法匹配 canonical 字段时，恢复后仍需人工确认。 */
  requiresReview?: boolean;
}

export interface MappingDraft {
  tableId: string;
  sheetName: string;
  savedAt: number;
  mappings: MappingDraftItem[];
}

export interface DocumentRemark {
  id: string;
  value: string;
  note: string;
  sectionTitle: string;
  reference: MetadataEvidenceReference & {
    selectedText?: string;
    source?: string;
  };
  createdAt: string;
}

export interface TextSelectionPayload {
  schemaVersion: 'manual_text_selection_v1';
  value: string;
  label: string;
  reference: MetadataEvidenceReference & {
    selectedText?: string;
    source?: string;
  };
  capturedAt: string;
}

/** localStorage 中的元数据快照，包含文档集合绑定信息。 */
export interface DocumentMetadataState extends MetadataExtractionResult {
  target: string;
  documentIds: string[];
  updatedAt: string;
}

// 状态控制器抽象已删除（2026-08 技术债清理）：生产链路由 bootstrap 内部变量 +
// createDocumentMetadataStateStore 收口，控制器从未被生产引用，留着只会让
// 测试覆盖脱离真实运行链路。normalize 系列纯函数继续导出供生产与测试使用。

// 兼容已有动作模块的语义名称；后续可逐步统一为上面的领域名称。
export type UploadReviewSheetState = ReviewSheet;
export type UploadReviewFileState = ReviewFile;
export type UploadReviewDocumentRemark = DocumentRemark;
export type UploadReviewTextSelectionPayload = TextSelectionPayload;

export function normalizeReviewSheet(value: unknown, index = 0): ReviewSheet | null {
  if (!isRecord(value)) return null;
  const block = normalizeTableBlock(value.block);
  if (!block) return null;
  return {
    ...value,
    sheetName: text(value.sheetName) || `Sheet ${index + 1}`,
    tableId: optionalText(value.tableId),
    block
  };
}

export function normalizeReviewFile(value: unknown, index = 0): ReviewFile | null {
  if (!isRecord(value)) return null;
  const fileName = text(value.fileName || value.name || value.originalName);
  if (!fileName) return null;

  const rawSheets = Array.isArray(value.sheets)
    ? value.sheets
    : Array.isArray(value.localSheets) ? value.localSheets : [];
  const sheets = rawSheets
    .map((sheet, sheetIndex) => normalizeReviewSheet(sheet, sheetIndex))
    .filter((sheet): sheet is ReviewSheet => Boolean(sheet));
  const document = normalizeDocumentModel(value.document);
  const blocks = document?.blocks || normalizeBlocks(value.blocks);
  const relatedTableIds = stringArray(value.relatedTableIds);

  return {
    ...value,
    fileName,
    uploadedName: optionalText(value.uploadedName || value.originalName),
    uploadId: optionalText(value.uploadId) || `review-file-${index + 1}`,
    sourceKey: optionalText(value.sourceKey),
    previewUrl: optionalText(value.previewUrl || value.url),
    sourceKind: optionalText(value.sourceKind),
    slotId: optionalText(value.slotId),
    slotIndex: integerOrNull(value.slotIndex),
    slotLabel: optionalText(value.slotLabel),
    tableId: optionalText(value.tableId),
    relatedTableIds,
    markdown: optionalText(value.markdown),
    document,
    blocks,
    sheets,
    warnings: stringArray(value.warnings)
  };
}

export function normalizeReviewFiles(value: unknown): ReviewFile[] {
  if (!Array.isArray(value)) return [];
  return value
    .map((file, index) => normalizeReviewFile(file, index))
    .filter((file): file is ReviewFile => Boolean(file));
}

export function normalizeMappingDraft(value: unknown): MappingDraft | null {
  if (!isRecord(value) || !Array.isArray(value.mappings)) return null;
  const mappings = value.mappings
    .filter(isRecord)
    .map((mapping, index) => ({
      columnIndex: integerOrDefault(mapping.columnIndex, index),
      key: text(mapping.key),
      label: text(mapping.label)
    }))
    .filter(mapping => Boolean(mapping.key || mapping.label));
  if (!mappings.length) return null;
  return {
    tableId: text(value.tableId),
    sheetName: text(value.sheetName),
    savedAt: finiteNumber(value.savedAt) ?? 0,
    mappings
  };
}

export function normalizeDocumentMetadataState(value: unknown, target = ''): DocumentMetadataState {
  const record = isRecord(value) ? value : {};
  const fields = Array.isArray(record.fields)
    ? record.fields
      .filter(isRecord)
      .map((field, index) => normalizeMetadataField(field, index))
    : [];
  const errors = Array.isArray(record.errors)
    ? record.errors.map(value => text(value)).filter(Boolean)
    : [];
  const result: MetadataExtractionResult = {
    schemaVersion: text(record.schemaVersion) || 'document_metadata_v1',
    fields,
    errors,
    filledFieldCount: countFilledFields(fields),
    pendingFieldCount: fields.filter(field => (
      field.status === 'pending'
      || field.normalizedValue === null
      || field.normalizedValue === undefined
      || String(field.normalizedValue).trim() === ''
    )).length,
    validFieldCount: fields.filter(field => field.evidence.some(evidence => evidence.valid)).length,
    invalidFieldCount: fields.filter(field => field.status === 'needs_review').length
  };
  return {
    ...result,
    target: text(record.target) || target,
    documentIds: uniqueStrings(record.documentIds),
    updatedAt: text(record.updatedAt)
  };
}

export function normalizeEvidenceReference(value: unknown): MetadataEvidenceReference {
  const record = isRecord(value) ? value : {};
  return {
    ...record,
    documentId: optionalText(record.documentId),
    fileId: optionalText(record.fileId),
    fileName: optionalText(record.fileName),
    sectionId: optionalText(record.sectionId),
    blockId: optionalText(record.blockId),
    quote: optionalText(record.quote),
    startOffset: finiteNumber(record.startOffset),
    endOffset: finiteNumber(record.endOffset),
    valid: typeof record.valid === 'boolean' ? record.valid : undefined,
    validationMessage: optionalText(record.validationMessage)
  };
}

export function normalizeDocumentRemarks(value: unknown): DocumentRemark[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter(isRecord)
    .map((item, index) => {
      const reference = normalizeEvidenceReference(item.reference);
      return {
        id: text(item.id) || `remark-restored-${index + 1}`,
        value: text(item.value),
        note: text(item.note),
        sectionTitle: text(item.sectionTitle),
        reference: {
          ...reference,
          selectedText: optionalText(reference.selectedText),
          source: optionalText(reference.source)
        },
        createdAt: text(item.createdAt) || new Date(0).toISOString()
      };
    })
    .filter(item => Boolean(item.value || item.note));
}

export function normalizeTextSelectionPayload(value: unknown): TextSelectionPayload | null {
  if (!isRecord(value)) return null;
  const selectedValue = text(value.value);
  if (!selectedValue) return null;
  const reference = normalizeEvidenceReference(value.reference);
  return {
    schemaVersion: 'manual_text_selection_v1',
    value: selectedValue,
    label: text(value.label) || selectedValue.slice(0, 38),
    reference: {
      ...reference,
      selectedText: optionalText(reference.selectedText) || selectedValue,
      source: optionalText(reference.source) || 'manual_selection'
    },
    capturedAt: text(value.capturedAt) || new Date(0).toISOString()
  };
}

export function replaceArrayContents<T>(target: T[], next: T[]): T[] {
  target.splice(0, target.length, ...next);
  return target;
}

export function clampIndex(value: number, length: number): number {
  if (!length) return 0;
  return Math.max(0, Math.min(Number.isFinite(value) ? Math.trunc(value) : 0, length - 1));
}

// ---------------------------------------------------------------------------
// 已验证 field/document schema 解码（机器人消息与页面状态的唯一解码入口）
//
// 依据 src/schemas/payload/field-annotation-output.schema.json
// （field_mapping_collection 外壳：columns / schemas[0].columns / reviewFields）
// 与 src/schemas/payload/document-metadata-extraction-output.schema.json
// （document_metadata_collection 外壳：results[].sectionId / annotations）解码；
// 解码结果同时驱动页面状态与机器人消息，保证两者同源不漂移。
// ---------------------------------------------------------------------------

/**
 * 字段列动作：页面按 action 更新「标签 / 待确认 / ignore」。
 * - set：命中前端元字段，写入标签行；
 * - ignore：AI 判定无用列（__ignore__），保留原始标签 + 未能识别徽标，导出跳过；
 * - review：未匹配或低置信，标记待确认。
 */
export type FieldColumnAction = 'set' | 'ignore' | 'review';

export interface DecodedFieldColumn {
  columnIndex: number;
  /** AI 原始标签（__ignore__ 原样保留）。 */
  tag: string;
  /** 归一后的前端元字段 key；未匹配为空串。 */
  key: string;
  /** 展示标签：匹配时为字段 label，否则保留原始标签。 */
  label: string;
  action: FieldColumnAction;
  requiresReview: boolean;
  confidence: number | null;
  reason: string;
  sourceHeader: string;
}

export interface DecodedFieldCounts {
  applied: number;
  review: number;
  ignore: number;
}

export interface DecodedFieldResult {
  templateType: 'field_mapping_collection';
  schemaVersion: string;
  columns: DecodedFieldColumn[];
  counts: DecodedFieldCounts;
}

export interface FieldTagResolver {
  /** 把 AI tag 解析为前端元字段；未匹配返回 { key: '', matched: false }。 */
  resolve(tag: string): { key: string; label: string; matched: boolean };
  /** 置信度低于该值的已匹配列进入待确认；默认 0.6（与页面既有门禁一致）。 */
  lowConfidenceThreshold?: number;
}

/** 默认标签解析：只识别 __ignore__，其余视为未匹配（宿主注入 registry 解析后覆盖）。 */
export function defaultFieldTagResolver(tag = ''): { key: string; label: string; matched: boolean } {
  const raw = String(tag || '').trim();
  if (!raw) return { key: '', label: '', matched: false };
  if (raw === '__ignore__') return { key: '__ignore__', label: '__ignore__', matched: true };
  return { key: '', label: raw, matched: false };
}

/** 取已验证 field_mapping_collection 外壳的列数组（schemas[0].columns 优先，非空才用）。 */
function fieldCollectionColumns(value: Record<string, unknown>): unknown[] {
  const schemas = Array.isArray(value.schemas) ? value.schemas.filter(isRecord) : [];
  const nested = schemas[0]?.columns;
  if (Array.isArray(nested) && nested.length) return nested;
  return Array.isArray(value.columns) ? value.columns : [];
}

/** 取已验证外壳的 reviewFields（待人工确认补充列）。 */
function fieldCollectionReviewFields(value: Record<string, unknown>): unknown[] {
  return Array.isArray(value.reviewFields) ? value.reviewFields : [];
}

/**
 * 按已验证 field schema（field_mapping_collection）解码 AI 字段归一结果。
 * 判定口径与页面 DOM 应用一致：__ignore__ → ignore；命中元字段 → set；
 * 其余 / 低置信 / reviewFields → 待确认（review）。
 */
export function decodeFieldAnnotationCollection(
  value: unknown,
  resolver: FieldTagResolver = { resolve: defaultFieldTagResolver }
): DecodedFieldResult | null {
  if (!isRecord(value) || value.templateType !== 'field_mapping_collection') return null;
  const threshold = Number.isFinite(Number(resolver.lowConfidenceThreshold))
    ? Number(resolver.lowConfidenceThreshold)
    : 0.6;
  const columns: DecodedFieldColumn[] = [];
  const seenIndexes = new Set<number>();

  fieldCollectionColumns(value).forEach(raw => {
    if (!isRecord(raw)) return;
    const columnIndex = Number(raw.columnIndex);
    if (!Number.isInteger(columnIndex) || columnIndex < 0) return;
    seenIndexes.add(columnIndex);
    const tag = text(raw.tag || raw.key || raw.label);
    const sourceHeader = text(raw.sourceHeader || raw.name);
    const resolved = resolver.resolve(tag);
    const confidence = Number(raw.confidence);
    const normalizedConfidence = Number.isFinite(confidence) ? confidence : null;
    const requiresReview = Boolean(raw.requiresReview)
      || !resolved.key
      || (normalizedConfidence != null && normalizedConfidence < threshold);
    const action: FieldColumnAction = resolved.key === '__ignore__'
      ? 'ignore'
      : resolved.matched ? 'set' : 'review';
    columns.push({
      columnIndex,
      tag,
      key: resolved.key,
      label: resolved.label || tag || sourceHeader,
      action,
      requiresReview,
      confidence: normalizedConfidence,
      reason: text(raw.reason),
      sourceHeader
    });
  });

  // reviewFields：待人工确认补充列（与 columns 不重叠的才补位，不重复计数）。
  fieldCollectionReviewFields(value).forEach(raw => {
    if (!isRecord(raw)) return;
    const columnIndex = Number(raw.columnIndex);
    if (!Number.isInteger(columnIndex) || columnIndex < 0) return;
    if (seenIndexes.has(columnIndex)) return;
    seenIndexes.add(columnIndex);
    const tag = text(raw.tag || raw.key || raw.label);
    const sourceHeader = text(raw.sourceHeader || raw.name);
    columns.push({
      columnIndex,
      tag,
      key: text(raw.key),
      label: text(raw.label) || tag || sourceHeader,
      action: 'review',
      requiresReview: true,
      confidence: Number.isFinite(Number(raw.confidence)) ? Number(raw.confidence) : null,
      reason: text(raw.reason),
      sourceHeader
    });
  });

  columns.sort((left, right) => left.columnIndex - right.columnIndex);
  return {
    templateType: 'field_mapping_collection',
    schemaVersion: text(value.schemaVersion) || '1.1',
    columns,
    counts: {
      applied: columns.filter(column => column.action === 'set' || column.action === 'ignore').length,
      review: columns.filter(column => (
        column.action !== 'ignore' && (column.requiresReview || column.action === 'review')
      )).length,
      ignore: columns.filter(column => column.action === 'ignore').length
    }
  };
}

/** 文档单个 Section 的解码结果（保留 sectionId 定位，不做全局汇总）。 */
export interface DecodedDocumentSection {
  sectionId: string;
  title: string;
  titlePath: string[];
  fields: MetadataExtractionField[];
  filledCount: number;
  pendingCount: number;
  reviewCount: number;
}

/** 按 Section 组织的文档解码结果：sections 各自独立回填，禁止全局 fields 汇总。 */
export interface DecodedDocumentResult {
  documentId: string;
  sections: DecodedDocumentSection[];
  /** AI 返回但无法归属任何已知 Section 的字段（保留给人工核对，不静默丢弃）。 */
  unscoped: MetadataExtractionField[];
}

function hasMetadataValue(field: MetadataExtractionField): boolean {
  return field.normalizedValue !== null
    && field.normalizedValue !== undefined
    && String(field.normalizedValue).trim() !== '';
}

/** 取字段证据中的 sectionId（页面写入证据时保留原 sectionId 定位）。 */
function fieldSectionId(field: MetadataExtractionField): string {
  const evidence = Array.isArray(field.evidence) ? field.evidence : [];
  for (const reference of evidence) {
    if (reference.sectionId) return reference.sectionId;
  }
  return '';
}

/**
 * 按 Section 解码文档要素提取结果：每个 Section 的字段独立归位并统计，
 * 不做全局合计；未归属 Section 的字段进入 unscoped 交人工核对。
 */
export function decodeDocumentExtractionsBySection(
  result: { fields?: MetadataExtractionField[] } | null | undefined,
  document: { documentId?: string; sections?: Array<{ sectionId: string; title?: string; headingPath?: string[] }> } | null | undefined = null
): DecodedDocumentResult {
  const fields = Array.isArray(result?.fields) ? result.fields : [];
  const sectionList = Array.isArray(document?.sections) ? document.sections : [];
  const knownSectionIds = new Set(sectionList.map(section => section.sectionId));
  const sections: DecodedDocumentSection[] = sectionList.map(section => {
    const sectionFields = fields.filter(field => fieldSectionId(field) === section.sectionId);
    return {
      sectionId: section.sectionId,
      title: text(section.title) || section.sectionId,
      titlePath: Array.isArray(section.headingPath) ? section.headingPath.map(item => text(item)) : [],
      fields: sectionFields,
      filledCount: sectionFields.filter(hasMetadataValue).length,
      pendingCount: sectionFields.filter(field => field.status === 'pending' || !hasMetadataValue(field)).length,
      reviewCount: sectionFields.filter(field => field.status === 'needs_review').length
    };
  });
  const unscoped = fields.filter(field => {
    const sectionId = fieldSectionId(field);
    // 只保留有实际内容的孤立字段（无值占位不提示人工核对，避免噪音）。
    return (!sectionId || !knownSectionIds.has(sectionId)) && hasMetadataValue(field);
  });
  return {
    documentId: text(document?.documentId) || '',
    sections,
    unscoped
  };
}

function normalizeMetadataField(value: Record<string, unknown>, index: number): MetadataExtractionField {
  const evidence = normalizeEvidenceList(value.evidence || value.sources || value.citations);
  const rawValue = value.value ?? value.rawValue ?? '';
  const normalizedValue = value.normalizedValue ?? rawValue;
  const hasValue = normalizedValue !== null
    && normalizedValue !== undefined
    && String(normalizedValue).trim() !== '';
  const status = text(value.status) || (hasValue && evidence.some(item => item.valid) ? 'auto' : 'pending');
  return {
    ...value,
    fieldId: text(value.fieldId) || `restored-field-${index + 1}`,
    key: text(value.key || value.fieldKey),
    label: text(value.label || value.fieldLabel || value.key),
    value: rawValue,
    normalizedValue,
    valueType: text(value.valueType || value.type),
    unit: text(value.unit),
    requirement: text(value.requirement) || 'optional',
    note: text(value.note),
    confidence: finiteNumber(value.confidence),
    status,
    manuallyRevised: Boolean(value.manuallyRevised),
    evidence
  };
}

function normalizeEvidenceList(value: unknown): MetadataEvidenceReference[] {
  if (Array.isArray(value)) return value.map(normalizeEvidenceReference);
  return value == null ? [] : [normalizeEvidenceReference(value)];
}

function normalizeTableBlock(value: unknown): DocumentTableBlock | null {
  if (!isRecord(value)) return null;
  const columns = stringArray(value.columns);
  const rows = Array.isArray(value.rows)
    ? value.rows.map(row => Array.isArray(row) ? row.map(cell => text(cell)) : [])
    : [];
  if (!columns.length && !rows.length) return null;
  return {
    ...value,
    type: 'table',
    text: text(value.text) || [columns.join(' | '), ...rows.map(row => row.join(' | '))].join('\n'),
    columns,
    rows
  };
}

function normalizeDocumentModel(value: unknown): UploadReviewDocumentModel | null {
  if (!isRecord(value)) return null;
  if (!text(value.documentId) || !text(value.fileName) || !Array.isArray(value.blocks)) return null;
  return value as unknown as UploadReviewDocumentModel;
}

function normalizeBlocks(value: unknown): UploadReviewDocumentModel['blocks'] {
  return Array.isArray(value) ? value.filter(isRecord) as UploadReviewDocumentModel['blocks'] : [];
}

function countFilledFields(fields: MetadataExtractionField[]): number {
  return fields.filter(field => (
    field.normalizedValue !== null
    && field.normalizedValue !== undefined
    && String(field.normalizedValue).trim() !== ''
  )).length;
}

function uniqueStrings(value: unknown): string[] {
  return [...new Set(stringArray(value))];
}

function stringArray(value: unknown): string[] {
  return Array.isArray(value) ? value.map(item => text(item)).filter(Boolean) : [];
}

function optionalText(value: unknown): string | undefined {
  const result = text(value);
  return result || undefined;
}

function integerOrNull(value: unknown): number | null {
  const number = finiteNumber(value);
  return number === null ? null : Math.trunc(number);
}

function integerOrDefault(value: unknown, fallback: number): number {
  return integerOrNull(value) ?? fallback;
}

function finiteNumber(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}
