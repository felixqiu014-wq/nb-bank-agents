// 文稿元数据 Service：按 sectionId 提交文稿片段，返回 sectionId 对齐的 tag/value/evidence。

import { registerService } from '../../registry/service-registry';
import { isStreamEvent, readSseEvents } from './sse-parser';
import type { SseEventHandler } from './sse-parser';
import { resolveFastGPTConfig } from './config-loader';
import { readFastGPTConfig } from './config-loader';
import type { FastGPTConfig } from '../../types/fastgpt';

export const DOCUMENT_METADATA_SERVICE = 'fastgpt.documentMetadata';

export interface DocumentMetadataSectionInput {
  sectionId: string;
  headingPath?: string[];
  titlePath?: string[];
  pageRange?: number[];
  text?: string;
  [key: string]: unknown;
}

export interface DocumentMetadataOptions {
  documentId?: string;
  filename?: string;
  target?: string;
  sections?: DocumentMetadataSectionInput[];
  signal?: AbortSignal;
  onText?: (delta: string) => void;
  onEvent?: SseEventHandler;
}

interface DocumentMetadataCollection {
  templateType: 'document_metadata_collection';
  schemaVersion?: string;
  documentId?: string;
  results?: Array<Record<string, unknown>>;
  [key: string]: unknown;
}

export interface DocumentMetadataCollectionResult {
  templateType: 'document_metadata_collection';
  schemaVersion: string;
  documentId: string;
  results: Array<{
    sectionId: string;
    annotations: Array<{
      tag: string;
      values: string[];
      confidence: unknown;
      reason: string;
      requiresReview: boolean;
      evidence: unknown;
    }>;
  }>;
}

export function resolveDocumentMetadataConfig(
  overrides: Partial<FastGPTConfig> = {}
): FastGPTConfig {
  const fallback = readFastGPTConfig('FASTGPT_AI_ANNOTATION_CONFIG')
    || readFastGPTConfig('FASTGPT_DOCUMENT_PARSE_CONFIG')
    || {};
  const source = readFastGPTConfig('FASTGPT_DOCUMENT_METADATA_CONFIG') || {};
  return resolveFastGPTConfig('FASTGPT_DOCUMENT_METADATA_CONFIG', {
    ...fallback,
    ...source,
    ...overrides,
    appId: overrides.appId || source.appId || fallback.appId || '',
    path: overrides.path || source.path || fallback.path || '/api/v1/chat/completions'
  });
}

export async function extractDocumentMetadata(
  options: DocumentMetadataOptions = {}
): Promise<DocumentMetadataCollectionResult> {
  const {
    documentId = '',
    filename = '',
    target = '',
    sections = [],
    signal,
    onText,
    onEvent
  } = options;

  const config = resolveDocumentMetadataConfig();
  if (!config.baseUrl || !config.apiKey || !config.appId) {
    throw new Error('文稿元数据服务未配置 baseUrl/apiKey/appId');
  }
  if (!sections.length) {
    return {
      templateType: 'document_metadata_collection',
      schemaVersion: '1.0',
      documentId,
      results: []
    };
  }

  const payload = {
    type: 'document_metadata' as const,
    action: 'extract_document_metadata' as const,
    documentId,
    filename,
    target,
    sections: sections.map(section => ({
      sectionId: section.sectionId,
      titlePath: section.headingPath || section.titlePath || [],
      pageRange: section.pageRange || [],
      text: section.text || ''
    }))
  };

  // 当前 Workflow 的入口是 workflowStart.userChatInput，必须接收纯 JSON 文本；不要拼接自然语言 Prompt。
  const response = await fetch(`${config.baseUrl}${config.path}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${config.apiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      chatId: config.chatId || `document-metadata-${Date.now()}-${Math.random().toString(16).slice(2)}`,
      appId: config.appId,
      stream: true,
      detail: true,
      // Workflow 的 userChatInput 只接收 JSON 文本，不发送自然语言 Prompt。
      messages: [{ role: 'user', content: JSON.stringify(payload) }],
      variables: { source: 'upload-review-document-metadata', documentId, filename, target, sectionCount: sections.length }
    }),
    signal
  });
  if (!response.ok || !response.body) {
    const text = await response.text().catch(() => '');
    throw new Error(`文稿元数据抽取失败：${response.status} ${text.slice(0, 300)}`);
  }

  let collection: DocumentMetadataCollection | null = null;
  const mergedBySection = new Map<string, Record<string, unknown>[]>();
  let answer = '';

  function mergeCollection(candidate: DocumentMetadataCollection | null): void {
    if (!candidate || !Array.isArray(candidate.results)) return;
    candidate.results.forEach(item => {
      if (!isRecord(item) || typeof item.sectionId !== 'string') return;
      const incoming = Array.isArray(item.annotations)
        ? item.annotations.filter(isRecord)
        : [];
      const existing = mergedBySection.get(item.sectionId) || [];
      const byTag = new Map<string, Record<string, unknown>>();
      [...existing, ...incoming].forEach(annotation => {
        const tag = String(annotation.tag || '').trim();
        if (tag) byTag.set(tag, annotation);
      });
      mergedBySection.set(item.sectionId, [...byTag.values()]);
    });
  }

  await readSseEvents(response, event => {
    onEvent?.(event);
    if (event.parseError || !isStreamEvent(event)) return;

    const eventCollection = findMetadataCollection(event);
    if (eventCollection) {
      collection = eventCollection;
      mergeCollection(eventCollection);
    }

    const delta = event.choices?.[0]?.delta?.content;
    if (delta) {
      answer += delta;
      onText?.(delta);
      findCollectionsFromText(answer).forEach(textCollection => {
        collection = textCollection;
        mergeCollection(textCollection);
      });
    }
  });

  const latestCollection = collection as DocumentMetadataCollection | null;
  const mergedCollection: DocumentMetadataCollection | null = mergedBySection.size
    ? {
        templateType: 'document_metadata_collection',
        schemaVersion: latestCollection?.schemaVersion || '1.0',
        documentId: latestCollection?.documentId || documentId,
        results: [...mergedBySection.entries()].map(([sectionId, annotations]) => ({
          sectionId,
          annotations
        }))
      }
    : collection || findCollectionFromText(answer);

  return normalizeResult(mergedCollection, sections, documentId);
}

function findMetadataCollection(
  value: unknown,
  visited = new Set<object>()
): DocumentMetadataCollection | null {
  if (value == null) return null;

  if (typeof value === 'string') {
    const text = value.trim();
    if (!text.includes('document_metadata_collection')) return null;
    try {
      return findMetadataCollection(JSON.parse(text), visited);
    } catch {
      return null;
    }
  }

  if (typeof value !== 'object' || visited.has(value)) return null;
  visited.add(value);

  if (Array.isArray(value)) {
    for (const item of value) {
      const found = findMetadataCollection(item, visited);
      if (found) return found;
    }
    return null;
  }

  const record = value as Record<string, unknown>;
  if (record.templateType === 'document_metadata_collection' && Array.isArray(record.results)) {
    return record as unknown as DocumentMetadataCollection;
  }
  if (typeof record.sectionId === 'string' && Array.isArray(record.annotations)) {
    return {
      templateType: 'document_metadata_collection',
      results: [{ sectionId: record.sectionId, annotations: record.annotations }]
    };
  }
  if (isRecord(record.result) && record.result.templateType === 'document_metadata_collection') {
    return record.result as unknown as DocumentMetadataCollection;
  }
  if (isRecord(record.result)
    && typeof record.result.sectionId === 'string'
    && Array.isArray(record.result.annotations)) {
    return {
      templateType: 'document_metadata_collection',
      results: [{ sectionId: record.result.sectionId, annotations: record.result.annotations }]
    };
  }
  if (isRecord(record.schema) && record.schema.templateType === 'document_metadata_collection') {
    return record.schema as unknown as DocumentMetadataCollection;
  }

  for (const item of Object.values(record)) {
    const found = findMetadataCollection(item, visited);
    if (found) return found;
  }
  return null;
}

function extractJsonCandidates(text = ''): string[] {
  const raw = String(text || '').trim();
  if (!raw) return [];
  const candidates = [raw];
  const fenced = raw.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced) candidates.unshift(fenced[1].trim());
  for (let start = raw.indexOf('{'); start >= 0; start = raw.indexOf('{', start + 1)) {
    let depth = 0;
    let inString = false;
    let escape = false;
    for (let index = start; index < raw.length; index += 1) {
      const char = raw[index];
      if (escape) { escape = false; continue; }
      if (char === '\\') { escape = true; continue; }
      if (char === '"') { inString = !inString; continue; }
      if (inString) continue;
      if (char === '{') depth += 1;
      if (char === '}') depth -= 1;
      if (depth === 0) {
        candidates.unshift(raw.slice(start, index + 1));
        break;
      }
    }
  }
  return candidates;
}

function findCollectionsFromText(text: string): DocumentMetadataCollection[] {
  const collections: DocumentMetadataCollection[] = [];
  const seen = new Set<string>();

  for (const candidate of extractJsonCandidates(text)) {
    try {
      const found = findMetadataCollection(JSON.parse(candidate));
      if (!found) continue;
      const signature = JSON.stringify(found);
      if (seen.has(signature)) continue;
      seen.add(signature);
      collections.push(found);
    } catch {
      // 继续尝试下一个候选。
    }
  }
  return collections;
}

function findCollectionFromText(text: string): DocumentMetadataCollection | null {
  return findCollectionsFromText(text)[0] || null;
}

function normalizeResult(
  collection: DocumentMetadataCollection | null,
  sections: DocumentMetadataSectionInput[],
  fallbackDocumentId = ''
): DocumentMetadataCollectionResult {
  const sectionIds = new Set(sections.map(section => section.sectionId));
  const results = Array.isArray(collection?.results) ? collection.results : [];
  const firstSectionDocumentId = sections[0] && typeof sections[0].documentId === 'string'
    ? sections[0].documentId
    : '';
  return {
    templateType: 'document_metadata_collection',
    schemaVersion: collection?.schemaVersion || '1.0',
    documentId: collection?.documentId || fallbackDocumentId || firstSectionDocumentId,
    results: results
      .filter((item): item is Record<string, unknown> => (
        isRecord(item)
        && typeof item.sectionId === 'string'
        && sectionIds.has(item.sectionId)
      ))
      .map(item => ({
        sectionId: item.sectionId as string,
        annotations: Array.isArray(item.annotations)
          ? item.annotations
              .filter(isRecord)
              .map(annotation => ({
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
              }))
              .filter(annotation => annotation.tag && annotation.values.length)
          : []
      }))
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

registerService(DOCUMENT_METADATA_SERVICE, {
  provider: 'fastgpt',
  protocol: 'document-metadata+sse',
  configKey: 'FASTGPT_DOCUMENT_METADATA_CONFIG',
  inputSchemaId: 'payload/document-metadata-extraction-input.schema.json',
  outputSchemaId: 'payload/document-metadata-extraction-output.schema.json',
  execute: (payload: unknown) => extractDocumentMetadata(normalizeMetadataPayload(payload))
});

function normalizeMetadataPayload(payload: unknown): DocumentMetadataOptions {
  if (!isRecord(payload)) return {};
  return {
    documentId: typeof payload.documentId === 'string' ? payload.documentId : '',
    filename: typeof payload.filename === 'string' ? payload.filename : '',
    target: typeof payload.target === 'string' ? payload.target : '',
    sections: Array.isArray(payload.sections) ? payload.sections.filter(isSectionInput) : [],
    signal: payload.signal instanceof AbortSignal ? payload.signal : undefined,
    onText: typeof payload.onText === 'function'
      ? payload.onText as DocumentMetadataOptions['onText']
      : undefined,
    onEvent: typeof payload.onEvent === 'function'
      ? payload.onEvent as DocumentMetadataOptions['onEvent']
      : undefined
  };
}

function isSectionInput(value: unknown): value is DocumentMetadataSectionInput {
  return isRecord(value) && typeof value.sectionId === 'string';
}
