import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  readFastGPTConfig: vi.fn(),
  resolveFastGPTConfig: vi.fn()
}));

vi.mock('./config-loader', () => ({
  readFastGPTConfig: mocks.readFastGPTConfig,
  resolveFastGPTConfig: mocks.resolveFastGPTConfig
}));

import { streamFieldAnnotation } from './field-annotation.service';

describe('FastGPT 字段标注 AI 能力', () => {
  afterEach(() => vi.unstubAllGlobals());

  beforeEach(() => {
    vi.clearAllMocks();
    mocks.readFastGPTConfig.mockImplementation((key: string) => key === 'FASTGPT_AI_ANNOTATION_CONFIG'
      ? { baseUrl: 'https://fastgpt.test', apiKey: 'secret', appId: 'annotation-app', path: '/chat' }
      : null);
    mocks.resolveFastGPTConfig.mockReturnValue({
      baseUrl: 'https://fastgpt.test',
      apiKey: 'secret',
      appId: 'annotation-app',
      path: '/chat'
    });
  });

  it('提交字段载荷、解析流式 schema，并通知增量文本', async () => {
    const response = new Response(new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode(
          'data: {"choices":[{"delta":{"content":"正在分析"}}]}\n\n'
          + 'data: {"schema":{"fields":[{"key":"loanAmount","confidence":0.98}]}}\n\n'
          + 'data: [DONE]\n\n'
        ));
        controller.close();
      }
    }), { status: 200 });
    const fetchMock = vi.fn(async () => response);
    vi.stubGlobal('fetch', fetchMock);
    const signal = new AbortController().signal;
    const onText = vi.fn();
    const schema = await streamFieldAnnotation({
      payload: { filename: '贷款台账.xlsx', columns: ['融资金额'] },
      variables: { source: 'upload-review-ui', tableCount: 1 },
      signal,
      onText,
      findSchemaFromEvent: event => ('schema' in event ? event.schema : null)
    });

    expect(schema).toEqual({ fields: [{ key: 'loanAmount', confidence: 0.98 }] });
    expect(onText).toHaveBeenCalledWith('正在分析');
    expect(fetchMock).toHaveBeenCalledWith('https://fastgpt.test/chat', expect.objectContaining({
      method: 'POST',
      signal,
      headers: expect.objectContaining({ Authorization: 'Bearer secret' })
    }));
    const calls = fetchMock.mock.calls as unknown as Array<[string, RequestInit]>;
    const body = JSON.parse(String(calls[0]?.[1]?.body || '{}'));
    expect(body).toMatchObject({
      appId: 'annotation-app',
      stream: true,
      detail: true,
      variables: { source: 'upload-review-ui', tableCount: 1 }
    });
    expect(body.messages[0].content).toContain('贷款台账.xlsx');
  });

  it('未配置字段标注工作流时阻止请求并返回配置错误', async () => {
    mocks.resolveFastGPTConfig.mockReturnValue({ baseUrl: '', apiKey: '', appId: '', path: '/chat' });
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    await expect(streamFieldAnnotation({ prompt: '测试' })).rejects.toThrow(
      '字段标注服务未配置 baseUrl/apiKey/appId'
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
