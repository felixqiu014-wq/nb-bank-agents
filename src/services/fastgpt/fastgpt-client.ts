// FastGPT 客户端：统一聊天调用，支持非流式和流式。

import { assertFastGPTConfig, normalizeFastGPTConfig } from './config-loader';
import { readSseText } from './sse-parser';
import type {
  FastGPTChatOptions,
  FastGPTChatResult,
  FastGPTConfig,
  FastGPTContent,
  FastGPTMessage
} from '../../types/fastgpt';

interface FastGPTRequestBody {
  chatId: string;
  appId?: string;
  stream: boolean;
  detail: boolean;
  messages: FastGPTMessage[];
  variables: Record<string, unknown>;
}

export class FastGPTClient {
  readonly config: FastGPTConfig;

  constructor(config: Partial<FastGPTConfig> = {}) {
    this.config = normalizeFastGPTConfig(config);
  }

  createChatId(prefix = 'bot-chat'): string {
    return `${prefix}-${Date.now()}-${Math.random().toString(16).slice(2)}`;
  }

  async chat(options: ClientChatOptions = {}): Promise<FastGPTChatResult> {
    const config = assertFastGPTConfig(this.config);
    const stream = options.stream ?? config.stream ?? false;
    const detail = options.detail ?? config.detail ?? false;
    const finalMessages = options.messages || [
      { role: 'user', content: options.content || '' }
    ];
    const body: FastGPTRequestBody = {
      chatId: options.chatId || config.chatId || this.createChatId(),
      appId: options.appId || config.appId || undefined,
      stream,
      detail,
      messages: finalMessages,
      variables: options.variables || {}
    };

    const response = await fetch(`${config.baseUrl}${config.path}`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${config.apiKey}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(body),
      signal: options.signal
    });

    if (!response.ok) {
      const text = await response.text().catch(() => '');
      throw new Error(`FastGPT 请求失败：${response.status} ${text.slice(0, 300)}`);
    }

    if (body.stream) {
      const answer = await readSseText(response, options.onText, options.onEvent);
      return { answer, raw: null };
    }

    const data: unknown = await response.json();
    return {
      answer: extractAnswer(data),
      raw: data
    };
  }
}

export type ClientChatOptions = Omit<FastGPTChatOptions, 'configKey' | 'config' | 'files'> & {
  content?: FastGPTContent;
};

export function extractAnswer(data: unknown): string {
  if (!isRecord(data)) return 'FastGPT 已返回，但未解析到文本内容。';

  const choices = Array.isArray(data.choices) ? data.choices : [];
  const firstChoice = isRecord(choices[0]) ? choices[0] : null;
  const message = firstChoice && isRecord(firstChoice.message) ? firstChoice.message : null;
  const choiceContent = message?.content;
  if (typeof choiceContent === 'string') return choiceContent;
  if (Array.isArray(choiceContent)) {
    const texts = choiceContent
      .map(extractContentPartText)
      .filter((value): value is string => Boolean(value?.trim()));
    if (texts.length) return texts.at(-1) || '';
  }

  const responseData = isRecord(data.responseData) ? data.responseData : null;
  if (typeof responseData?.answer === 'string') return responseData.answer;
  if (typeof data.answer === 'string') return data.answer;
  return 'FastGPT 已返回，但未解析到文本内容。';
}

function extractContentPartText(value: unknown): string | null {
  if (!isRecord(value)) return null;
  if (typeof value.content === 'string') return value.content;
  if (typeof value.text === 'string') return value.text;
  if (isRecord(value.text) && typeof value.text.content === 'string') return value.text.content;
  return null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
