// 文稿元数据 Service：按 sectionId 提交文稿片段，返回 sectionId 对齐的 tag/value/evidence。

import { registerService } from '../../registry/service-registry';
import { registerSchema } from '../../registry/schema-registry';
import { isStreamEvent, readSseEvents } from './sse-parser';
import { isRecord } from '../../utils/coerce';
import type { SseEventHandler } from './sse-parser';
import { resolveFastGPTConfig } from './config-loader';
import { readFastGPTConfig } from './config-loader';
import type { FastGPTConfig } from '../../types/fastgpt';
import {
  findDocumentMetadataCollection,
  findCollectionsFromText,
  normalizeDocumentMetadataCollection,
  type DocumentMetadataAnnotation,
  type DocumentMetadataCollection
} from './schema-collection';
// 调用选项层 schema：描述 executeService 直接收到的 payload（含 signal/onText/onEvent 等运行时宽松字段）。
// 业务入参 schema 仍由 payload/document-metadata-extraction-input.schema.json 描述（服务内部 normalize 后发送给 Workflow）。
import serviceInputSchema from '../../schemas/service/fastgpt-document-metadata-input.schema.json';
import serviceOutputSchema from '../../schemas/service/fastgpt-document-metadata-output.schema.json';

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

export interface DocumentMetadataCollectionResult {
  templateType: 'document_metadata_collection';
  schemaVersion: string;
  documentId: string;
  /** 按 Section 归属的后方记录模型；results 保留兼容旧消费方。 */
  records?: DocumentMetadataCollection['records'];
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
      if (typeof item.sectionId !== 'string') return;
      const incoming = Array.isArray(item.annotations)
        ? (item.annotations as unknown[]).filter(isRecord)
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

    const eventCollection = findDocumentMetadataCollection(event);
    if (eventCollection) {
      collection = eventCollection;
      mergeCollection(eventCollection);
    }

    const delta = event.choices?.[0]?.delta?.content;
    if (delta) {
      answer += delta;
      onText?.(delta);
      // 每个 SSE 片段按单 Section 的 sectionId 渐进解码：同一 section 重复输出按 tag 去重，
      // 不同 section 保持独立结果（不做跨 section 全局聚合）。
      findCollectionsFromText(answer, 'document_metadata_collection', { wrapSingleSection: true })
        .forEach(textCollection => {
          const parsed = textCollection as DocumentMetadataCollection;
          collection = parsed;
          mergeCollection(parsed);
        });
    }
  });

  const latestCollection = collection as DocumentMetadataCollection | null;
  const textCollections = findCollectionsFromText(
    answer,
    'document_metadata_collection',
    { wrapSingleSection: true }
  );
  const mergedCollection: DocumentMetadataCollection | null = mergedBySection.size
    ? {
        templateType: 'document_metadata_collection',
        schemaVersion: latestCollection?.schemaVersion || '1.0',
        documentId: latestCollection?.documentId || documentId,
        // 按单 Section 的 sectionId 渐进合并：annotations 为原始结构，归一化在 normalizeResult 统一进行。
        results: [...mergedBySection.entries()].map(([sectionId, annotations]) => ({
          sectionId,
          annotations: annotations as unknown as DocumentMetadataAnnotation[]
        }))
      }
    : (collection || (textCollections[0] as DocumentMetadataCollection | undefined) || null);
  // fail-closed：API 成功但流结束仍未解码到 document_metadata_collection 外壳时显式失败，
  // 不得把「无 schema」当成成功空结果返回给页面（空 results 外壳仍属合法空结果）。
  if (!mergedCollection) {
    throw new Error('文稿元数据抽取未返回 document_metadata_collection schema');
  }
  return normalizeResult(mergedCollection, sections, documentId);
}

function normalizeResult(
  collection: DocumentMetadataCollection | null,
  sections: DocumentMetadataSectionInput[],
  fallbackDocumentId = ''
): DocumentMetadataCollectionResult {
  const sectionIds = new Set(sections.map(section => section.sectionId));
  const normalized = normalizeDocumentMetadataCollection(collection, sectionIds);
  const firstSectionDocumentId = sections[0] && typeof sections[0].documentId === 'string'
    ? sections[0].documentId
    : '';
  return {
    templateType: 'document_metadata_collection',
    schemaVersion: normalized?.schemaVersion || collection?.schemaVersion || '1.0',
    documentId: normalized?.documentId || collection?.documentId || fallbackDocumentId || firstSectionDocumentId,
    records: normalized?.records,
    results: (normalized?.results || []).map(item => ({
      sectionId: item.sectionId,
      annotations: item.annotations.map(annotation => ({
        tag: annotation.tag,
        values: annotation.values,
        confidence: annotation.confidence,
        reason: annotation.reason,
        requiresReview: annotation.requiresReview,
        evidence: annotation.evidence
      }))
    }))
  };
}

// 调用选项层 schema 由本文件注册（schema-registry 为内置注册，不重复维护双轨）。
registerSchema('service/fastgpt-document-metadata-input.schema.json', serviceInputSchema);
registerSchema('service/fastgpt-document-metadata-output.schema.json', serviceOutputSchema);

registerService(DOCUMENT_METADATA_SERVICE, {
  provider: 'fastgpt',
  protocol: 'document-metadata+sse',
  configKey: 'FASTGPT_DOCUMENT_METADATA_CONFIG',
  inputSchemaId: 'service/fastgpt-document-metadata-input.schema.json',
  outputSchemaId: 'service/fastgpt-document-metadata-output.schema.json',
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
