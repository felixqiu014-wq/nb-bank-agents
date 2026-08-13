// 字段标注 Service：上传审阅页 AI 字段归一、字段问答统一入口。

import { registerService } from '../../registry/service-registry';
import { resolveFastGPTConfig } from './config-loader';
import { readFastGPTConfig } from './config-loader';
import { isStreamEvent, readSseEvents } from './sse-parser';
import type { SseEventHandler } from './sse-parser';
import type { FastGPTConfig, FastGPTSseEvent } from '../../types/fastgpt';

export const FIELD_ANNOTATION_SERVICE = 'fastgpt.fieldAnnotation';

export interface FieldAnnotationOptions {
  prompt?: string;
  payload?: unknown;
  variables?: Record<string, unknown>;
  chatId?: string;
  stream?: boolean;
  detail?: boolean;
  signal?: AbortSignal;
  onEvent?: SseEventHandler;
  onText?: (delta: string) => void;
  findSchemaFromEvent?: (event: FastGPTSseEvent) => unknown;
  shouldSkipDelta?: (delta: string) => boolean;
}

export function resolveAnnotationConfig(
  overrides: Partial<FastGPTConfig> = {}
): FastGPTConfig {
  const fallback = readFastGPTConfig('FASTGPT_CONFIG')
    || readFastGPTConfig('FASTGPT_DOCUMENT_PARSE_CONFIG')
    || {};
  const source = readFastGPTConfig('FASTGPT_AI_ANNOTATION_CONFIG') || {};
  return resolveFastGPTConfig('FASTGPT_AI_ANNOTATION_CONFIG', {
    ...fallback,
    ...source,
    ...overrides,
    appId: overrides.appId || source.appId || fallback.appId || '6a55cb10aebdf656a82fc983',
    path: overrides.path || source.path || fallback.path || '/api/v1/chat/completions'
  });
}

export async function streamFieldAnnotation(
  options: FieldAnnotationOptions = {}
): Promise<unknown> {
  const {
    prompt,
    payload,
    variables = {},
    chatId,
    stream = true,
    detail = true,
    signal,
    onEvent,
    onText,
    findSchemaFromEvent = () => null,
    shouldSkipDelta = () => false
  } = options;

  const config = resolveAnnotationConfig();
  if (!config.baseUrl || !config.apiKey || !config.appId) {
    throw new Error('字段标注服务未配置 baseUrl/apiKey/appId');
  }

  const content = prompt || JSON.stringify(payload || {}, null, 2) || '';
  const response = await fetch(`${config.baseUrl}${config.path}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${config.apiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      chatId: chatId || config.chatId || `field-annotation-${Date.now()}-${Math.random().toString(16).slice(2)}`,
      appId: config.appId,
      stream,
      detail,
      messages: [{ role: 'user', content }],
      variables
    }),
    signal
  });
  if (!response.ok || !response.body) {
    const text = await response.text().catch(() => '');
    throw new Error(`字段标注调用失败：${response.status} ${text.slice(0, 300)}`);
  }

  let schema: unknown = null;
  await readSseEvents(response, event => {
    onEvent?.(event);
    if (event.parseError || !isStreamEvent(event)) return;

    const eventSchema = findSchemaFromEvent(event);
    if (eventSchema) schema = eventSchema;

    const delta = event.choices?.[0]?.delta?.content;
    if (delta && !shouldSkipDelta(delta)) onText?.(delta);
  });
  return schema;
}

registerService(FIELD_ANNOTATION_SERVICE, {
  provider: 'fastgpt',
  protocol: 'chat-completions+sse',
  configKey: 'FASTGPT_AI_ANNOTATION_CONFIG',
  inputSchemaId: 'payload/field-annotation-input.schema.json',
  outputSchemaId: 'payload/field-annotation-output.schema.json',
  promptTemplateIds: ['uploadReview.guideQuestion', 'uploadReview.fieldAnnotation'],
  execute: (payload: unknown) => streamFieldAnnotation(normalizeAnnotationPayload(payload))
});

function normalizeAnnotationPayload(payload: unknown): FieldAnnotationOptions {
  if (!isRecord(payload)) return {};
  return {
    prompt: typeof payload.prompt === 'string' ? payload.prompt : undefined,
    payload: payload.payload,
    variables: isRecord(payload.variables) ? payload.variables : {},
    chatId: typeof payload.chatId === 'string' ? payload.chatId : undefined,
    stream: typeof payload.stream === 'boolean' ? payload.stream : undefined,
    detail: typeof payload.detail === 'boolean' ? payload.detail : undefined,
    signal: payload.signal instanceof AbortSignal ? payload.signal : undefined,
    onEvent: typeof payload.onEvent === 'function'
      ? payload.onEvent as FieldAnnotationOptions['onEvent']
      : undefined,
    onText: typeof payload.onText === 'function'
      ? payload.onText as FieldAnnotationOptions['onText']
      : undefined,
    findSchemaFromEvent: typeof payload.findSchemaFromEvent === 'function'
      ? payload.findSchemaFromEvent as FieldAnnotationOptions['findSchemaFromEvent']
      : undefined,
    shouldSkipDelta: typeof payload.shouldSkipDelta === 'function'
      ? payload.shouldSkipDelta as FieldAnnotationOptions['shouldSkipDelta']
      : undefined
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
