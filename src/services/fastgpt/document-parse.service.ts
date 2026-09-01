// 文档解析 Service：统一上传审阅页的 FastGPT 文档解析配置与 Workflow 调用。

import { registerService } from '../../registry/service-registry';
import { renderPromptTemplate } from '../../registry/prompt-template-registry';
import { isRecord } from '../../utils/coerce';
import { isStreamEvent, readSseEvents } from './sse-parser';
import { resolveFastGPTConfig } from './config-loader';
import { readFastGPTConfig } from './config-loader';
import { cleanText } from '../../utils/text';
import type { FastGPTConfig } from '../../types/fastgpt';
import type { DocumentParseSection, UploadedFileRef } from '../../types/document';

export const DOCUMENT_PARSE_SERVICE = 'fastgpt.documentParse';

export interface DocumentParseOptions {
  uploadedFiles?: UploadedFileRef[];
  collectDetailSections?: (event: unknown, uploadedFiles: UploadedFileRef[]) => DocumentParseSection[];
  promptTemplateId?: string;
  instruction?: string;
  signal?: AbortSignal;
}

export interface DocumentParseResult {
  answer: string;
  sections: DocumentParseSection[];
}

export function resolveDocumentParseConfig(
  overrides: Partial<FastGPTConfig> = {}
): FastGPTConfig {
  const source = readFastGPTConfig('FASTGPT_DOCUMENT_PARSE_CONFIG') || {};
  const config = resolveFastGPTConfig('FASTGPT_DOCUMENT_PARSE_CONFIG', {
    ...source,
    ...overrides,
    path: overrides.path || source.path || '/api/v1/chat/completions'
  });
  if (!config.chatId) {
    config.chatId = `review-${Date.now()}-${Math.random().toString(16).slice(2)}`;
  }
  return config;
}

export async function parseUploadedDocuments(
  options: DocumentParseOptions = {}
): Promise<DocumentParseResult> {
  const {
    uploadedFiles = [],
    collectDetailSections = () => [],
    promptTemplateId = 'uploadReview.documentParseMarkdown',
    instruction = '',
    signal
  } = options;

  const config = resolveDocumentParseConfig();
  if (!config.baseUrl || !config.apiKey || !config.appId) {
    throw new Error('文档解析服务未配置 baseUrl/apiKey/appId');
  }

  const finalInstruction = instruction || renderPromptTemplate(promptTemplateId);
  const response = await fetch(`${config.baseUrl}${config.path}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${config.apiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      chatId: config.chatId,
      appId: config.appId,
      stream: true,
      detail: true,
      messages: [{
        role: 'user',
        content: [
          { type: 'text', text: finalInstruction },
          ...uploadedFiles.map(file => ({
            type: 'file_url' as const,
            name: file.name,
            url: file.url,
            fileType: 'file' as const
          }))
        ]
      }]
    }),
    signal
  });
  if (!response.ok || !response.body) {
    throw new Error(`并发解析 Workflow 调用失败：${response.status}`);
  }

  let answer = '';
  const detailSectionMap = new Map<string, DocumentParseSection>();
  await readSseEvents(response, event => {
    if (event.parseError || !isStreamEvent(event)) return;

    const delta = event.choices?.[0]?.delta?.content;
    if (delta) answer += delta;

    const sections = collectDetailSections(event, uploadedFiles) || [];
    sections.forEach(section => {
      const key = section.uploadId || section.fileName || '';
      const current = detailSectionMap.get(key);
      if (!current || section.markdown.length > current.markdown.length) {
        detailSectionMap.set(key, section);
      }
    });
  });

  return { answer: cleanText(answer), sections: [...detailSectionMap.values()] };
}

registerService(DOCUMENT_PARSE_SERVICE, {
  provider: 'fastgpt',
  protocol: 'document-parse+sse',
  configKey: 'FASTGPT_DOCUMENT_PARSE_CONFIG',
  inputSchemaId: 'payload/document-parse-input.schema.json',
  outputSchemaId: 'payload/document-parse-output.schema.json',
  promptTemplateId: 'uploadReview.documentParseMarkdown',
  execute: (payload: unknown) => parseUploadedDocuments(normalizeParsePayload(payload))
});

function normalizeParsePayload(payload: unknown): DocumentParseOptions {
  if (!isRecord(payload)) return {};
  return {
    uploadedFiles: Array.isArray(payload.uploadedFiles)
      ? payload.uploadedFiles.filter(isUploadedFileRef)
      : [],
    collectDetailSections: typeof payload.collectDetailSections === 'function'
      ? payload.collectDetailSections as DocumentParseOptions['collectDetailSections']
      : undefined,
    promptTemplateId: typeof payload.promptTemplateId === 'string'
      ? payload.promptTemplateId
      : undefined,
    instruction: typeof payload.instruction === 'string' ? payload.instruction : '',
    signal: payload.signal instanceof AbortSignal ? payload.signal : undefined
  };
}

function isUploadedFileRef(value: unknown): value is UploadedFileRef {
  return isRecord(value)
    && typeof value.name === 'string'
    && typeof value.url === 'string';
}
