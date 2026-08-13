// FastGPT Chat Service：统一聊天调用，供 BotRuntime 和业务服务复用。

import { registerService } from '../../registry/service-registry';
import { resolveFastGPTConfig } from './config-loader';
import { FastGPTClient } from './fastgpt-client';
import type {
  FastGPTChatOptions,
  FastGPTChatResult,
  FastGPTConfig,
  FastGPTContent,
  FastGPTMessage
} from '../../types/fastgpt';

export const FASTGPT_CHAT_SERVICE = 'fastgpt.chat';

export { resolveFastGPTConfig } from './config-loader';

export async function buildFastGPTContent(
  config: FastGPTConfig,
  text = '',
  files: File[] = []
): Promise<FastGPTContent> {
  if (!files.length) return text;

  // 普通文字聊天不加载文件上传实现；只有真的携带文件时才下载该模块。
  const { uploadChatFile } = await import('./file-upload');
  const parts: Array<FastGPTContentPart> = [
    { type: 'text', text: text || '请分析我上传的文件。' }
  ];
  for (const file of files) parts.push(await uploadChatFile(config, file));
  return parts;
}

export async function chatWithFastGPT(
  options: FastGPTChatOptions = {}
): Promise<FastGPTChatResult> {
  const {
    configKey = 'FASTGPT_CONFIG',
    config: configOverrides = {},
    content,
    text = '',
    files = [],
    messages,
    variables = {},
    chatId,
    appId,
    stream,
    detail,
    signal,
    onText,
    onEvent
  } = options;

  const config = resolveFastGPTConfig(configKey, configOverrides);
  const client = new FastGPTClient({
    ...config,
    stream: stream ?? config.stream,
    detail: detail ?? config.detail
  });
  const finalContent = content ?? await buildFastGPTContent(config, text, files);

  return client.chat({
    messages,
    content: finalContent,
    variables,
    chatId,
    appId: appId || config.appId,
    stream: stream ?? config.stream,
    detail: detail ?? config.detail,
    signal,
    onText,
    onEvent
  });
}

type FastGPTContentPart = Extract<FastGPTContent, Array<unknown>>[number];

registerService(FASTGPT_CHAT_SERVICE, {
  provider: 'fastgpt',
  protocol: 'chat-completions',
  configKey: 'FASTGPT_CONFIG',
  inputSchemaId: 'service/fastgpt-chat-input.schema.json',
  outputSchemaId: 'service/fastgpt-chat-output.schema.json',
  execute: (payload: unknown) => chatWithFastGPT(normalizeChatPayload(payload))
});

function normalizeChatPayload(payload: unknown): FastGPTChatOptions {
  if (!isRecord(payload)) return {};
  return {
    configKey: asString(payload.configKey) || undefined,
    content: isFastGPTContent(payload.content) ? payload.content : undefined,
    text: asString(payload.text),
    files: Array.isArray(payload.files) ? payload.files.filter(isFile) : [],
    messages: Array.isArray(payload.messages) ? payload.messages.filter(isMessage) : undefined,
    variables: isRecord(payload.variables) ? payload.variables : {},
    stream: typeof payload.stream === 'boolean' ? payload.stream : undefined,
    detail: typeof payload.detail === 'boolean' ? payload.detail : undefined,
    signal: payload.signal instanceof AbortSignal ? payload.signal : undefined,
    onText: typeof payload.onText === 'function'
      ? payload.onText as FastGPTChatOptions['onText']
      : undefined,
    onEvent: typeof payload.onEvent === 'function'
      ? payload.onEvent as FastGPTChatOptions['onEvent']
      : undefined,
    chatId: asString(payload.chatId) || undefined,
    appId: asString(payload.appId) || undefined
  };
}

function isFastGPTContent(value: unknown): value is FastGPTContent {
  if (typeof value === 'string') return true;
  return Array.isArray(value) && value.every(part => isRecord(part) && typeof part.type === 'string');
}

function isMessage(value: unknown): value is FastGPTMessage {
  return isRecord(value)
    && (value.role === 'system' || value.role === 'user' || value.role === 'assistant')
    && isFastGPTContent(value.content);
}

function isFile(value: unknown): value is File {
  return typeof File !== 'undefined' && value instanceof File;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function asString(value: unknown): string {
  return typeof value === 'string' ? value : '';
}
