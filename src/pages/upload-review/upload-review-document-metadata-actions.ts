// 文稿元数据动作：把 document section 提交给 AI，并将 tag/value/evidence 转成前端统一字段。
// 输入来自 legacy Bootstrap，但所有 AI 结果和文档引用都在本模块收窄为领域类型。

import {
  extractDocumentMetadata as requestDocumentMetadata,
  type DocumentMetadataCollectionResult,
  type DocumentMetadataSectionInput
} from '../../services/fastgpt/document-metadata.service';
import type { SseEventHandler } from '../../services/fastgpt/sse-parser';
import {
  normalizeMetadataTag,
  resolveMetadataTag
} from '../../utils/metadata-tag';
import type {
  MetadataEvidenceReference,
  MetadataExtractionField,
  MetadataExtractionResult,
  UploadReviewDocumentModel
} from '../../types/upload-review';
import type {
  MetadataField,
  MetadataTagGroup
} from '../../services/metadata/metadata-registry';

interface MetadataReviewFile {
  fileName?: string;
  document?: UploadReviewDocumentModel;
}

export interface MetadataExtractionProgress {
  documentId: string;
  completedBatches: number;
  totalBatches: number;
  succeededBatches: number;
  failedBatches: number;
  sectionIds: string[];
  error?: string;
}

export interface MetadataExtractionOptions {
  signal?: AbortSignal;
  onText?: (delta: string) => void;
  onEvent?: SseEventHandler;
  /** 每个请求携带的 Section 数量，默认 4。 */
  batchSize?: number;
  /** 同时运行的请求数量，默认 3。 */
  concurrency?: number;
  /** 任一批次完成后触发，前端可据此更新进度；结果已先写入状态。 */
  onProgress?: (progress: MetadataExtractionProgress) => void;
}

interface SetMetadataResultsOptions {
  persist?: boolean;
  render?: boolean;
  /** 批次回填时重建画布，但不能取消当前仍在运行的批次。 */
  abortAnnotation?: boolean;
}

export interface UploadReviewDocumentMetadataDeps {
  getReviewFiles: () => MetadataReviewFile[];
  getReviewTarget: () => string;
  getDocumentTableId?: (document: UploadReviewDocumentModel) => string;
  getMetadataFields?: (target: string, tableId: string) => MetadataField[];
  getMetadataTagGroups?: (target: string, tableId: string) => MetadataTagGroup[];
  matchMetadataField?: (
    target: string,
    tableId: string,
    value: string
  ) => MetadataField | null;
  getDocumentMetadataResults: () => MetadataExtractionResult;
  setDocumentMetadataResults: (
    value: unknown,
    options?: SetMetadataResultsOptions
  ) => MetadataExtractionResult;
}

type MetadataActionField = Partial<MetadataExtractionField> & {
  key: string;
  label?: string;
  value?: unknown;
  normalizedValue?: unknown;
  confidence?: number | null;
  status?: string;
  note?: string;
  evidence?: MetadataEvidenceReference[];
  manuallyRevised?: boolean;
  __sourceOrder?: number;
};

type MetadataActionResult = {
  key: string;
  label: string;
  value: string;
  normalizedValue: string;
  confidence: number | null;
  status: 'auto' | 'needs_review';
  note: string;
  __sourceOrder: number;
  evidence: MetadataEvidenceReference[];
};

interface SectionPayload extends DocumentMetadataSectionInput {
  documentId: string;
  sectionId: string;
  text: string;
  blockIds: string[];
}

interface EvidenceMatch {
  block: UploadReviewDocumentModel['blocks'][number] | null;
  quote: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function textOfBlock(block: UploadReviewDocumentModel['blocks'][number] | null | undefined): string {
  if (!block) return '';
  if (block.type === 'table') {
    return [block.columns, ...block.rows]
      .map(row => row.join(' | '))
      .join('\n');
  }
  if (block.type === 'list') {
    return block.text || block.items.map(item => item.text).join('\n');
  }
  return block.text || '';
}

// 传给 AI 的正文清洗：去除 markdown 强调符（含不闭合）、页脚噪音、多余空行。
function cleanSectionText(value: unknown): string {
  return String(value || '')
    .replace(/\*{1,}/g, '')
    .replace(/PAGE\s*\\?\*\s*MERGEFORMAT\s*\d*/gi, '')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function buildSectionPayload(document: UploadReviewDocumentModel): SectionPayload[] {
  const blockMap = new Map<string, UploadReviewDocumentModel['blocks'][number]>();
  document.blocks.forEach(block => {
    if (block.blockId) blockMap.set(block.blockId, block);
  });
  return document.sections
    .filter(section => section.blockIds.length > 0)
    .map(section => {
      const blocks = section.blockIds
        .map(blockId => blockMap.get(blockId))
        .filter((block): block is UploadReviewDocumentModel['blocks'][number] => Boolean(block));
      return {
        documentId: document.documentId,
        sectionId: section.sectionId,
        text: cleanSectionText(blocks.map(textOfBlock).filter(Boolean).join('\n\n')),
        blockIds: blocks.map(block => block.blockId || '').filter(Boolean),
        headingPath: [...section.headingPath]
      };
    })
    .filter(section => Boolean(section.text));
}

function comparableText(value: unknown = ''): string {
  return String(value || '')
    .replace(/\r\n?/g, '\n')
    .replace(/<br\s*\/?>(?=\s*)/gi, '\n')
    .replace(/\*+/g, '')
    .replace(/__([^_]+)__/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/[ \t]+/g, ' ')
    .trim();
}

function quoteInText(blockText: unknown, quote: unknown): string {
  const rawText = String(blockText || '');
  const rawQuote = String(quote || '').trim();
  if (rawQuote && rawText.includes(rawQuote)) return rawQuote;
  const normalizedText = comparableText(rawText);
  const normalizedQuote = comparableText(rawQuote);
  return normalizedQuote && normalizedText.includes(normalizedQuote) ? normalizedQuote : '';
}

function textIncludes(blockText: unknown, value: unknown): boolean {
  const target = comparableText(value);
  return Boolean(target && comparableText(blockText).includes(target));
}

function evidenceQuoteForBlock(
  block: UploadReviewDocumentModel['blocks'][number],
  evidence: MetadataEvidenceReference = {},
  values: string[] = []
): string {
  const blockText = textOfBlock(block);
  const requestedQuote = String(evidence.quote || '').trim();
  const valueCandidates = values
    .map(value => String(value || '').trim())
    .filter(value => value.length >= 2)
    .sort((left, right) => right.length - left.length);

  // 表格证据包含“|”或多行时，优先回传实际值片段，保证来源定位能落到具体单元格。
  const requestedParts = requestedQuote
    .split(/[|\n]+/)
    .map(value => value.trim())
    .filter(value => value.length >= 2)
    .sort((left, right) => right.length - left.length);
  const candidates = requestedQuote.includes('|') || /\n/.test(requestedQuote)
    ? [...valueCandidates, ...requestedParts, requestedQuote]
    : [requestedQuote, ...valueCandidates, ...requestedParts];

  const found = candidates.find(candidate => textIncludes(blockText, candidate));
  return found ? quoteInText(blockText, found) : '';
}

function evidenceValue(value: unknown): MetadataEvidenceReference {
  return isRecord(value) ? value as MetadataEvidenceReference : {};
}

function findEvidenceBlock(
  document: UploadReviewDocumentModel,
  section: SectionPayload,
  evidence: MetadataEvidenceReference = {},
  values: string[] = [],
  tag = ''
): EvidenceMatch {
  const blocks = section.blockIds
    .map(blockId => document.blocks.find(block => block.blockId === blockId))
    .filter((block): block is UploadReviewDocumentModel['blocks'][number] => Boolean(block));
  const quote = String(evidence.quote || '').trim();

  // 先按 Workflow 返回的 quote 精确定位，避免把证据错误落到 Section 标题。
  const quoted = quote && blocks.find(block => textIncludes(textOfBlock(block), quote));
  if (quoted) return { block: quoted, quote: evidenceQuoteForBlock(quoted, evidence, values) };

  // 旧版 Workflow 可能只返回 tag/values，此时按实际值反查内容块。
  const valueMatches = blocks.map((block, index) => {
    const blockText = textOfBlock(block);
    const matchedValues = values.filter(value => textIncludes(blockText, value));
    const matchedTag = Boolean(tag && textIncludes(blockText, tag));
    const longestValue = matchedValues.reduce(
      (max, value) => Math.max(max, value.length),
      0
    );
    return {
      block,
      index,
      matchedValues,
      matchedTag,
      score: matchedValues.length * 1000 + longestValue * 10 + (matchedTag ? 1 : 0)
    };
  }).sort((left, right) => right.score - left.score || left.index - right.index);
  const best = valueMatches[0];
  if (!best || (!best.matchedValues.length && !best.matchedTag)) return { block: null, quote: '' };
  return {
    block: best.block,
    quote: evidenceQuoteForBlock(
      best.block,
      evidence,
      best.matchedValues.length ? best.matchedValues : values
    )
  };
}

function confidenceOf(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function unmappedKey(tag: string): string {
  const normalized = normalizeMetadataTag(tag);
  return normalized ? `__unmapped__:${normalized}` : '__unmapped__:unknown';
}

function sourceOrderOf(
  deps: UploadReviewDocumentMetadataDeps,
  document: UploadReviewDocumentModel,
  section: SectionPayload,
  block: UploadReviewDocumentModel['blocks'][number] | null
): number {
  const documentIndex = Math.max(
    0,
    deps.getReviewFiles().findIndex(file => file.document?.documentId === document.documentId)
  );
  const sectionIndex = Math.max(
    0,
    document.sections.findIndex(item => item.sectionId === section.sectionId)
  );
  return documentIndex * 1000000 + sectionIndex * 10000 + Number(block?.order || 0);
}

function normalizeDocumentResult(
  deps: UploadReviewDocumentMetadataDeps,
  document: UploadReviewDocumentModel,
  collection: DocumentMetadataCollectionResult
): MetadataActionResult[] {
  const target = deps.getReviewTarget();
  const tableId = deps.getDocumentTableId?.(document) || '';
  const fields = deps.getMetadataFields?.(target, tableId) || [];
  const tagGroups = deps.getMetadataTagGroups?.(target, tableId) || [];
  const sectionPayload = buildSectionPayload(document);
  const sectionMap = new Map(sectionPayload.map(section => [section.sectionId, section]));
  const sectionOrder = new Map(document.sections.map((section, index) => [section.sectionId, index]));
  const resultFields: MetadataActionResult[] = [];

  // 并发 Workflow 的 SSE 返回顺序不稳定，按文档 Section 顺序重排。
  const results = [...collection.results].sort((left, right) => (
    (sectionOrder.get(left.sectionId) ?? Number.MAX_SAFE_INTEGER)
    - (sectionOrder.get(right.sectionId) ?? Number.MAX_SAFE_INTEGER)
  ));
  results.forEach(result => {
    const section = sectionMap.get(result.sectionId);
    if (!section) return;
    result.annotations.forEach(annotation => {
      const tag = String(annotation.tag || '').trim();
      const values = annotation.values
        .map(value => String(value ?? '').trim())
        .filter(Boolean);
      if (!tag || !values.length) return;
      const resolved = resolveMetadataTag(tag, {
        fields,
        tagGroups,
        matchField: value => deps.matchMetadataField?.(target, tableId, value)
      });
      const evidenceInput = evidenceValue(annotation.evidence);
      const evidenceMatch = findEvidenceBlock(document, section, evidenceInput, values, tag);
      const block = evidenceMatch.block;
      const quote = evidenceMatch.quote;
      const blockText = block ? textOfBlock(block) : '';
      const quoteStart = quote && blockText.includes(quote) ? blockText.indexOf(quote) : null;
      const key = resolved.key || unmappedKey(tag);
      resultFields.push({
        key,
        label: resolved.label || tag,
        value: values.join('；'),
        normalizedValue: values[0] || '',
        confidence: confidenceOf(annotation.confidence),
        status: resolved.matched ? 'auto' : 'needs_review',
        note: resolved.matched ? '' : `AI 返回标签未匹配元数据：${tag}`,
        __sourceOrder: sourceOrderOf(deps, document, section, block),
        evidence: block ? [{
          documentId: document.documentId,
          fileId: document.fileId || document.documentId,
          fileName: document.fileName,
          sectionId: result.sectionId,
          blockId: block.blockId,
          quote,
          startOffset: quoteStart,
          endOffset: quoteStart == null ? null : quoteStart + quote.length
        }] : []
      });
    });
  });
  return resultFields;
}

function mergeFields(
  baseFields: MetadataActionField[] = [],
  nextFields: MetadataActionField[] = []
): MetadataActionField[] {
  const result = [...baseFields];
  nextFields.forEach(next => {
    const same = result.find(field => field.key && next.key && field.key === next.key);
    if (!same) {
      result.push(next);
      return;
    }
    // 人工修订字段只保留人工值，不被后续 AI 结果替换。
    if (same.manuallyRevised) return;

    const nextOrder = Number.isFinite(Number(next.__sourceOrder))
      ? Number(next.__sourceOrder)
      : Number.MAX_SAFE_INTEGER;
    const currentOrder = Number.isFinite(Number(same.__sourceOrder))
      ? Number(same.__sourceOrder)
      : Number.MAX_SAFE_INTEGER;
    if (next.normalizedValue && (!same.normalizedValue || nextOrder < currentOrder)) {
      same.value = next.value;
      same.normalizedValue = next.normalizedValue;
      same.status = next.status;
      same.note = next.note || same.note;
      same.__sourceOrder = next.__sourceOrder;
    }
    const evidence = [...(same.evidence || []), ...(next.evidence || [])];
    same.evidence = evidence.filter((item, index, list) => {
      const key = [item.documentId, item.blockId, item.quote].join('::');
      return list.findIndex(candidate => (
        [candidate.documentId, candidate.blockId, candidate.quote].join('::') === key
      )) === index;
    });
    if (
      next.confidence != null
      && (same.confidence == null || next.confidence > same.confidence)
    ) {
      same.confidence = next.confidence;
    }
  });
  return result;
}

function orderedFields(fields: MetadataActionField[]): MetadataActionField[] {
  return [...fields].sort((left, right) => (
    (Number.isFinite(Number(left.__sourceOrder)) ? Number(left.__sourceOrder) : Number.MAX_SAFE_INTEGER)
    - (Number.isFinite(Number(right.__sourceOrder)) ? Number(right.__sourceOrder) : Number.MAX_SAFE_INTEGER)
  ));
}

function publicFields(fields: MetadataActionField[]): MetadataActionField[] {
  return orderedFields(fields).map(field => {
    const { __sourceOrder: _sourceOrder, ...rest } = field;
    return rest;
  });
}

function positiveInteger(value: unknown, fallback: number): number {
  const number = Number(value);
  return Number.isInteger(number) && number > 0 ? number : fallback;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error || '未知错误');
}

function isAbortError(error: unknown): boolean {
  return Boolean(error && typeof error === 'object' && 'name' in error && error.name === 'AbortError');
}

export function createUploadReviewDocumentMetadataActions(
  deps: UploadReviewDocumentMetadataDeps
) {
  if (!deps) throw new Error('缺少文稿元数据动作依赖对象');

  function emptyCollection(document: UploadReviewDocumentModel): DocumentMetadataCollectionResult {
    return {
      templateType: 'document_metadata_collection',
      schemaVersion: '1.0',
      documentId: document.documentId,
      results: []
    };
  }

  async function requestDocumentMetadataForSections(
    document: UploadReviewDocumentModel,
    sections: SectionPayload[],
    options: MetadataExtractionOptions = {}
  ): Promise<DocumentMetadataCollectionResult> {
    if (!sections.length) return emptyCollection(document);
    return requestDocumentMetadata({
      documentId: document.documentId,
      filename: document.fileName,
      target: deps.getReviewTarget(),
      sections,
      signal: options.signal,
      onText: options.onText,
      onEvent: options.onEvent
    });
  }

  async function extractDocumentMetadata(
    document: UploadReviewDocumentModel,
    options: MetadataExtractionOptions = {}
  ): Promise<DocumentMetadataCollectionResult> {
    return requestDocumentMetadataForSections(document, buildSectionPayload(document), options);
  }

  interface MetadataBatch {
    document: UploadReviewDocumentModel;
    sections: SectionPayload[];
  }

  interface MetadataBatchRunResult {
    totalBatches: number;
    succeededBatches: number;
    failedBatches: number;
    errors: string[];
  }

  function createBatches(
    documents: UploadReviewDocumentModel[],
    batchSize: number
  ): MetadataBatch[] {
    const batches: MetadataBatch[] = [];
    documents.forEach(document => {
      const sections = buildSectionPayload(document);
      for (let start = 0; start < sections.length; start += batchSize) {
        batches.push({
          document,
          sections: sections.slice(start, start + batchSize)
        });
      }
    });
    return batches;
  }

  async function runBatches(
    batches: MetadataBatch[],
    options: MetadataExtractionOptions,
    onBatchResult: (batch: MetadataBatch, collection: DocumentMetadataCollectionResult) => void
  ): Promise<MetadataBatchRunResult> {
    const totalBatches = batches.length;
    if (!totalBatches) return { totalBatches: 0, succeededBatches: 0, failedBatches: 0, errors: [] };

    const concurrency = Math.min(
      positiveInteger(options.concurrency, 3),
      totalBatches
    );
    let nextIndex = 0;
    let completedBatches = 0;
    let succeededBatches = 0;
    let failedBatches = 0;
    const errors: string[] = [];

    const report = (batch: MetadataBatch, error = ''): void => {
      completedBatches += 1;
      if (error) failedBatches += 1;
      else succeededBatches += 1;
      options.onProgress?.({
        documentId: batch.document.documentId,
        completedBatches,
        totalBatches,
        succeededBatches,
        failedBatches,
        sectionIds: batch.sections.map(section => section.sectionId),
        ...(error ? { error } : {})
      });
    };

    async function worker(): Promise<void> {
      while (true) {
        const index = nextIndex;
        nextIndex += 1;
        if (index >= totalBatches) return;
        const batch = batches[index];
        if (options.signal?.aborted) {
          const abort = new Error('文稿元数据抽取已取消');
          abort.name = 'AbortError';
          throw abort;
        }
        try {
          const collection = await requestDocumentMetadataForSections(batch.document, batch.sections, options);
          onBatchResult(batch, collection);
          report(batch);
        } catch (error) {
          if (isAbortError(error) || options.signal?.aborted) throw error;
          const message = `${batch.document.fileName || batch.document.documentId}（${batch.sections.map(section => section.sectionId).join('、')}）：${errorMessage(error)}`;
          errors.push(message);
          report(batch, message);
        }
      }
    }

    await Promise.all(Array.from({ length: concurrency }, () => worker()));
    return { totalBatches, succeededBatches, failedBatches, errors };
  }

  function evidenceBelongsToDocument(
    field: MetadataActionField,
    document: UploadReviewDocumentModel
  ): boolean {
    // 用户手工修订过的字段不被再次 AI 提取覆盖。
    if (field.manuallyRevised) return false;
    return (field.evidence || []).some(reference => (
      reference.documentId === document.documentId
      || reference.fileId === document.fileId
      || reference.fileName === document.fileName
    ));
  }

  function resetDocumentsMetadata(documents: UploadReviewDocumentModel[]): void {
    const current = deps.getDocumentMetadataResults();
    const retainedFields = current.fields.filter(field => (
      !documents.some(document => evidenceBelongsToDocument(field, document))
    ));
    const retainedErrors = current.errors.filter(error => (
      !documents.some(document => String(error).includes(document.fileName || document.documentId))
    ));
    deps.setDocumentMetadataResults({
      ...current,
      schemaVersion: 'document_metadata_v1',
      fields: publicFields(retainedFields),
      errors: retainedErrors
    }, { persist: true, render: true, abortAnnotation: false });
  }

  function applyBatchResult(
    document: UploadReviewDocumentModel,
    collection: DocumentMetadataCollectionResult
  ): void {
    const extractedFields = normalizeDocumentResult(deps, document, collection);
    const current = deps.getDocumentMetadataResults();
    deps.setDocumentMetadataResults({
      ...current,
      schemaVersion: 'document_metadata_v1',
      fields: mergeFields(current.fields, extractedFields)
    }, { persist: true, render: true, abortAnnotation: false });
  }

  function appendBatchErrors(errors: string[]): void {
    if (!errors.length) return;
    const current = deps.getDocumentMetadataResults();
    deps.setDocumentMetadataResults({
      ...current,
      errors: [...new Set([...current.errors, ...errors])]
    }, { persist: true, render: true, abortAnnotation: false });
  }

  async function extractActiveDocumentMetadata(
    document: UploadReviewDocumentModel | null | undefined,
    options: MetadataExtractionOptions = {}
  ): Promise<MetadataExtractionResult> {
    if (!document) return deps.getDocumentMetadataResults();
    const sections = buildSectionPayload(document);
    if (!sections.length) return deps.getDocumentMetadataResults();

    resetDocumentsMetadata([document]);
    const result = await runBatches(
      createBatches([document], positiveInteger(options.batchSize, 4)),
      options,
      (batch, collection) => applyBatchResult(batch.document, collection)
    );
    appendBatchErrors(result.errors);
    const final = deps.getDocumentMetadataResults();
    deps.setDocumentMetadataResults({
      ...final,
      fields: publicFields(final.fields)
    }, { persist: true, render: true, abortAnnotation: false });
    if (!result.succeededBatches && result.errors.length) {
      throw new Error(result.errors.join('；'));
    }
    return deps.getDocumentMetadataResults();
  }

  async function extractAllDocumentMetadata(
    options: MetadataExtractionOptions = {}
  ): Promise<MetadataExtractionResult> {
    const documents = deps.getReviewFiles()
      .map(file => file.document)
      .filter((document): document is UploadReviewDocumentModel => Boolean(document));
    if (!documents.length) return deps.getDocumentMetadataResults();

    resetDocumentsMetadata(documents);
    const result = await runBatches(
      createBatches(documents, positiveInteger(options.batchSize, 4)),
      options,
      (batch, collection) => applyBatchResult(batch.document, collection)
    );
    appendBatchErrors(result.errors);
    const final = deps.getDocumentMetadataResults();
    deps.setDocumentMetadataResults({
      ...final,
      fields: publicFields(final.fields)
    }, { persist: true, render: true, abortAnnotation: false });
    if (!result.succeededBatches && result.errors.length) {
      throw new Error(result.errors.join('；'));
    }
    return deps.getDocumentMetadataResults();
  }

  return {
    buildSectionPayload,
    normalizeDocumentResult: (document: UploadReviewDocumentModel, collection: DocumentMetadataCollectionResult) => (
      normalizeDocumentResult(deps, document, collection)
    ),
    extractDocumentMetadata,
    extractActiveDocumentMetadata,
    extractAllDocumentMetadata
  };
}
