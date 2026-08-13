import { afterEach, describe, expect, it, vi } from 'vitest';
import { FastGPTClient } from './fastgpt-client';

describe('FastGPTClient AI 请求链路', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('发送流式请求并将 FastGPT 增量回答交给页面回调', async () => {
    const responseStream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode('data: {"choices":[{"delta":{"content":"已"}}]}\n\n'));
        controller.enqueue(new TextEncoder().encode('data: {"choices":[{"delta":{"content":"完成"}}]}\n\ndata: [DONE]\n\n'));
        controller.close();
      }
    });
    const fetchMock = vi.fn(async () => new Response(responseStream, { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    const onText = vi.fn();
    const client = new FastGPTClient({
      baseUrl: 'https://fastgpt.test',
      apiKey: 'secret',
      appId: 'app-1',
      path: '/api/chat'
    });

    await expect(client.chat({
      content: '请分析融资风险',
      stream: true,
      detail: true,
      onText
    })).resolves.toMatchObject({ answer: '已完成' });

    expect(fetchMock).toHaveBeenCalledWith(
      'https://fastgpt.test/api/chat',
      expect.objectContaining({
        method: 'POST',
        headers: expect.objectContaining({ Authorization: 'Bearer secret' }),
        signal: undefined
      })
    );
    const fetchCalls = fetchMock.mock.calls as unknown as Array<[string, RequestInit]>;
    const request = JSON.parse(String(fetchCalls[0]?.[1]?.body || '{}'));
    expect(request).toMatchObject({
      appId: 'app-1',
      stream: true,
      detail: true,
      messages: [{ role: 'user', content: '请分析融资风险' }]
    });
    expect(onText.mock.calls).toEqual([
      ['已', '已'],
      ['完成', '已完成']
    ]);
  });

  it('HTTP 错误返回可诊断错误信息', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('workflow unavailable', { status: 503 })));
    const client = new FastGPTClient({
      baseUrl: 'https://fastgpt.test',
      apiKey: 'secret',
      path: '/api/chat'
    });

    await expect(client.chat({ content: '测试', stream: false })).rejects.toThrow(
      'FastGPT 请求失败：503 workflow unavailable'
    );
  });
});
