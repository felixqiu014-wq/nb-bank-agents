import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  chatWithFastGPT: vi.fn(),
  loadFastGPTConfig: vi.fn()
}));

vi.mock('../fastgpt/chat.service', () => ({ chatWithFastGPT: mocks.chatWithFastGPT }));
vi.mock('../fastgpt/config-loader', () => ({ loadFastGPTConfig: mocks.loadFastGPTConfig }));

import { streamAuditReview } from './audit-review';

describe('audit-review AI 用例', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.loadFastGPTConfig.mockReturnValue({
      baseUrl: '/api',
      apiKey: 'proxy',
      appId: 'audit-review',
      path: '/chat'
    });
    mocks.chatWithFastGPT.mockResolvedValue({ answer: '{"ok":true}' });
  });

  it('把 AbortSignal 和流式回调交给统一 FastGPT 服务', async () => {
    const controller = new AbortController();
    const onDelta = vi.fn();
    const payload = {
      documentId: 'doc-1',
      filename: '申请材料.docx',
      target: 'audit',
      sections: [{ sectionId: 's1', text: '申请正文' }]
    };

    await expect(streamAuditReview(payload, onDelta, controller.signal)).resolves.toBe('{"ok":true}');
    expect(mocks.chatWithFastGPT).toHaveBeenCalledWith(expect.objectContaining({
      signal: controller.signal,
      onText: onDelta,
      stream: true,
      detail: true
    }));
  });

  it('未配置工作流时返回明确错误，不发起请求', async () => {
    mocks.loadFastGPTConfig.mockReturnValue({ baseUrl: '/api', apiKey: 'proxy', appId: '' });

    await expect(streamAuditReview({
      documentId: '',
      filename: '',
      target: 'audit',
      sections: []
    })).rejects.toThrow('AI 审批工作流未配置');
    expect(mocks.chatWithFastGPT).not.toHaveBeenCalled();
  });
});
