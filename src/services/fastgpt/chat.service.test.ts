import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  loadFastGPTConfig: vi.fn(),
  clientChat: vi.fn()
}));

vi.mock('./config-loader', () => ({
  loadFastGPTConfig: mocks.loadFastGPTConfig,
  resolveFastGPTConfig: vi.fn(() => ({
    baseUrl: 'https://fastgpt.test',
    apiKey: 'secret',
    appId: 'chat-app',
    path: '/chat',
    stream: false,
    detail: false
  }))
}));
vi.mock('./fastgpt-client', () => ({
  FastGPTClient: class {
    chat = mocks.clientChat;
  }
}));
vi.mock('./file-upload', () => ({
  uploadChatFile: vi.fn()
}));

describe('FastGPT Chat Service AI 契约', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.loadFastGPTConfig.mockReturnValue({
      baseUrl: 'https://fastgpt.test',
      apiKey: 'secret',
      appId: 'chat-app',
      path: '/chat'
    });
    mocks.clientChat.mockResolvedValue({ answer: 'AI 结果', raw: null });
  });

  it('通过 Service Registry 调用时保留流式回调和 AbortSignal', async () => {
    const { chatWithFastGPT } = await import('./chat.service');
    const onText = vi.fn();
    const onEvent = vi.fn();
    const signal = new AbortController().signal;

    await chatWithFastGPT({
      text: '请分析融资风险',
      stream: true,
      detail: true,
      signal,
      onText,
      onEvent,
      variables: { source: 'test' }
    });

    expect(mocks.clientChat).toHaveBeenCalledWith(expect.objectContaining({
      content: '请分析融资风险',
      stream: true,
      detail: true,
      signal,
      onText,
      onEvent,
      variables: { source: 'test' }
    }));
  });

  it('服务注册的 payload 会完整转换 onText，支持真实 Runtime 流式回写', async () => {
    const { executeService } = await import('../../registry/service-registry');
    await import('./chat.service');
    const onText = vi.fn();
    const result = await executeService('fastgpt.chat', {
      text: '测试流式回答',
      stream: true,
      onText
    });

    expect(result).toEqual({ answer: 'AI 结果', raw: null });
    expect(mocks.clientChat).toHaveBeenCalledWith(expect.objectContaining({ onText }));
  });
});
