// SSE 解析器：把 FastGPT stream 响应转换为事件和最终文本。

import type { FastGPTSseEvent, FastGPTStreamEvent } from '../../types/fastgpt';
import { isRecord } from '../../utils/coerce';

export type SseEventHandler = (event: FastGPTSseEvent) => void;
export type SseTextHandler = (delta: string, answer: string) => void;

export async function readSseEvents(
  response: Response,
  onEvent?: SseEventHandler
): Promise<void> {
  if (!response.body) throw new Error('响应中没有可读取的 stream body');

  const decoder = new TextDecoder();
  let buffer = '';

  const reader = response.body.getReader();
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;

      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop() || '';

      for (const rawLine of lines) {
        const line = rawLine.trim();
        if (!line.startsWith('data:')) continue;

        const payload = line.slice(5).trim();
        if (!payload || payload === '[DONE]') continue;
        onEvent?.(parseSsePayload(payload));
      }
    }
  } finally {
    reader.releaseLock();
  }

  // 服务端偶尔不会在最后一条 data 后补换行，保留原实现的解析能力。
  const finalLine = buffer.trim();
  if (finalLine.startsWith('data:')) {
    const payload = finalLine.slice(5).trim();
    if (payload && payload !== '[DONE]') onEvent?.(parseSsePayload(payload));
  }
}

export async function readSseText(
  response: Response,
  onText?: SseTextHandler,
  onEvent?: SseEventHandler
): Promise<string> {
  let answer = '';
  await readSseEvents(response, event => {
    onEvent?.(event);
    if (event.parseError || !isStreamEvent(event)) return;

    const delta = event.choices?.[0]?.delta?.content;
    if (!delta) return;
    answer += delta;
    onText?.(delta, answer);
  });
  return answer;
}

function parseSsePayload(payload: string): FastGPTSseEvent {
  try {
    const parsed: unknown = JSON.parse(payload);
    // FastGPT 工作流的 flowResponses 事件 data 可能是数组，数组内含最终
    // plugin/tool 输出；不能把它当成解析错误，否则字段归一 schema 会丢失。
    if (isRecord(parsed) || Array.isArray(parsed)) return parsed as FastGPTStreamEvent;
    return { parseError: true, payload };
  } catch {
    return { parseError: true, payload };
  }
}

function isStreamEvent(event: FastGPTSseEvent): event is FastGPTStreamEvent {
  return !('parseError' in event);
}

export { isStreamEvent };
