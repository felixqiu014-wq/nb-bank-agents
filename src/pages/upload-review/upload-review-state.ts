// 上传审阅运行时状态：集中描述 Bootstrap 跨函数共享的可变数据。
// 该模块不依赖 DOM、Vue 或 legacy window，外部输入统一先经过归一化。

import type {
  DocumentTableBlock,
  MetadataEvidenceReference,
  MetadataExtractionField,
  MetadataExtractionResult,
  UploadReviewDocumentModel
} from '../../types/upload-review';

export interface ReviewSheet {
  sheetName: string;
  tableId?: string;
  block: DocumentTableBlock;
  [key: string]: unknown;
}

export interface ReviewFile {
  fileName: string;
  uploadedName?: string;
  uploadId?: string;
  sourceKey?: string;
  previewUrl?: string;
  sourceKind?: string;
  slotId?: string;
  slotIndex?: number | null;
  slotLabel?: string;
  tableId?: string;
  relatedTableIds?: string[];
  markdown?: string;
  localSheets?: ReviewSheet[];
  document?: UploadReviewDocumentModel | null;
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

export interface UploadReviewStateController {
  readonly state: UploadReviewRuntimeState;
  setDocumentMetadata(value: unknown, target: string, documentIds: string[]): DocumentMetadataState;
  setActiveReviewIndex(value: unknown, fileCount: number): number;
  setActiveSheetIndex(value: unknown, sheetCount?: number): number;
  setActiveColumnIndex(value: unknown): number;
  setActiveEvidenceFocus(value: unknown): MetadataEvidenceReference | null;
  setActiveTextSelection(value: unknown): TextSelectionPayload | null;
  setDocumentRemarksCollapsed(value: unknown): boolean;
  setReviewSideExpanded(value: unknown): boolean;
  setAutoAlignRunning(value: unknown): boolean;
  setMetadataStateLoaded(value: unknown): boolean;
  setActiveRemarkId(value: unknown): string;
  setLastRenderedRemarkDocumentId(value: unknown): string;
}

export interface UploadReviewRuntimeState {
  reviewFiles: ReviewFile[];
  documentMetadata: DocumentMetadataState;
  documentRemarks: DocumentRemark[];
  activeEvidenceFocus: MetadataEvidenceReference | null;
  activeTextSelection: TextSelectionPayload | null;
  activeRemarkId: string;
  lastRenderedRemarkDocumentId: string;
  activeReviewIndex: number;
  activeSheetIndex: number;
  activeColumnIndex: number;
  metadataStateLoaded: boolean;
  documentRemarksCollapsed: boolean;
  reviewSideExpanded: boolean;
  autoAlignRunning: boolean;
}

// 兼容已有动作模块的语义名称；后续可逐步统一为上面的领域名称。
export type UploadReviewSheetState = ReviewSheet;
export type UploadReviewFileState = ReviewFile;
export type UploadReviewDocumentRemark = DocumentRemark;
export type UploadReviewTextSelectionPayload = TextSelectionPayload;

export function emptyMetadataExtraction(): MetadataExtractionResult {
  return {
    schemaVersion: 'document_metadata_v1',
    fields: [],
    errors: [],
    filledFieldCount: 0,
    pendingFieldCount: 0,
    validFieldCount: 0,
    invalidFieldCount: 0
  };
}

export function emptyDocumentMetadataState(target = ''): DocumentMetadataState {
  return {
    ...emptyMetadataExtraction(),
    target,
    documentIds: [],
    updatedAt: ''
  };
}

export function createUploadReviewRuntimeState(target = ''): UploadReviewRuntimeState {
  return {
    reviewFiles: [],
    documentMetadata: emptyDocumentMetadataState(target),
    documentRemarks: [],
    activeEvidenceFocus: null,
    activeTextSelection: null,
    activeRemarkId: '',
    lastRenderedRemarkDocumentId: '',
    activeReviewIndex: 0,
    activeSheetIndex: 0,
    activeColumnIndex: 0,
    metadataStateLoaded: false,
    documentRemarksCollapsed: true,
    reviewSideExpanded: false,
    autoAlignRunning: false
  };
}

export function createUploadReviewStateController(
  state: UploadReviewRuntimeState
): UploadReviewStateController {
  return {
    state,
    setDocumentMetadata(value, target, documentIds) {
      const normalized = normalizeDocumentMetadataState({
        ...(isRecord(value) ? value : {}),
        target,
        documentIds,
        updatedAt: state.documentMetadata.updatedAt
      }, target);
      state.documentMetadata = normalized;
      return normalized;
    },
    setActiveReviewIndex(value, fileCount) {
      state.activeReviewIndex = clampIndex(Number(value), fileCount);
      return state.activeReviewIndex;
    },
    setActiveSheetIndex(value, sheetCount) {
      const parsed = Math.max(0, integerOrDefault(value, 0));
      state.activeSheetIndex = sheetCount ? clampIndex(parsed, sheetCount) : parsed;
      return state.activeSheetIndex;
    },
    setActiveColumnIndex(value) {
      state.activeColumnIndex = Math.max(0, integerOrDefault(value, 0));
      return state.activeColumnIndex;
    },
    setActiveEvidenceFocus(value) {
      state.activeEvidenceFocus = value == null ? null : normalizeEvidenceReference(value);
      return state.activeEvidenceFocus;
    },
    setActiveTextSelection(value) {
      state.activeTextSelection = value == null ? null : normalizeTextSelectionPayload(value);
      return state.activeTextSelection;
    },
    setDocumentRemarksCollapsed(value) {
      state.documentRemarksCollapsed = Boolean(value);
      return state.documentRemarksCollapsed;
    },
    setReviewSideExpanded(value) {
      state.reviewSideExpanded = Boolean(value);
      return state.reviewSideExpanded;
    },
    setAutoAlignRunning(value) {
      state.autoAlignRunning = Boolean(value);
      return state.autoAlignRunning;
    },
    setMetadataStateLoaded(value) {
      state.metadataStateLoaded = Boolean(value);
      return state.metadataStateLoaded;
    },
    setActiveRemarkId(value) {
      state.activeRemarkId = text(value);
      return state.activeRemarkId;
    },
    setLastRenderedRemarkDocumentId(value) {
      state.lastRenderedRemarkDocumentId = text(value);
      return state.lastRenderedRemarkDocumentId;
    }
  };
}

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
    ? record.errors.map(text).filter(Boolean)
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
    ? value.rows.map(row => Array.isArray(row) ? row.map(text) : [])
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
  return Array.isArray(value) ? value.map(text).filter(Boolean) : [];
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

function text(value: unknown): string {
  return value == null ? '' : String(value).trim();
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
