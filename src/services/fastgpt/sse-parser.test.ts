import { describe, expect, it, vi } from 'vitest';
import { readSseEvents, readSseText } from './sse-parser';

describe('FastGPT SSE AI 输出解析', () => {
  it('跨 chunk 拼接增量文本，并按顺序通知 onText', async () => {
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode('data: {"choices":[{"delta":{"content":"融资"}}]}\n\n'));
        controller.enqueue(new TextEncoder().encode('data: {"choices":[{"delta":{"content":"风险"}}]}\n\ndata: [DONE]\n\n'));
        controller.close();
      }
    });
    const onText = vi.fn();

    await expect(readSseText(new Response(stream), onText)).resolves.toBe('融资风险');
    expect(onText.mock.calls).toEqual([
      ['融资', '融资'],
      ['风险', '融资风险']
    ]);
  });

  it('数组类型 flowResponses 事件保留为可递归解码的事件', async () => {
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode(
          'data: [{"schema":{"templateType":"field_mapping_collection","columns":[]}}]\n\ndata: [DONE]\n\n'
        ));
        controller.close();
      }
    });
    const onEvent = vi.fn();

    await readSseEvents(new Response(stream), onEvent);
    expect(onEvent).toHaveBeenCalledWith([
      { schema: { templateType: 'field_mapping_collection', columns: [] } }
    ]);
  });

  it('损坏的 SSE JSON 不会伪造 AI 文本，同时保留解析错误事件', async () => {
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode('data: {bad-json}\n\ndata: [DONE]\n\n'));
        controller.close();
      }
    });
    const onEvent = vi.fn();

    await expect(readSseText(new Response(stream), undefined, onEvent)).resolves.toBe('');
    expect(onEvent).toHaveBeenCalledWith({ parseError: true, payload: '{bad-json}' });
  });
});
