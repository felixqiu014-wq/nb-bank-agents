import { beforeEach, describe, expect, it, vi } from 'vitest';
import { runBotAction } from './actions';
import type { BotRuntimeLike } from '../types/bot';

const mocks = vi.hoisted(() => ({
  executeService: vi.fn(),
  resolvePromptTemplate: vi.fn()
}));

vi.mock('../registry/service-registry', () => ({
  executeService: mocks.executeService
}));
vi.mock('../registry/prompt-template-registry', () => ({
  resolvePromptTemplate: mocks.resolvePromptTemplate
}));

describe('机器人 AI 动作分发', () => {
  const runtime = {
    config: {
      transport: { configKey: 'FASTGPT_CONFIG', stream: true, detail: true }
    },
    adapter: {},
    appendMessage: vi.fn(),
    buildVariables: vi.fn(() => ({ snapshotId: 'snapshot-1' })),
    send: vi.fn()
  } as unknown as BotRuntimeLike;

  beforeEach(() => {
    vi.clearAllMocks();
    mocks.resolvePromptTemplate.mockImplementation((_id: string, fallback: string) => `模板：${fallback}`);
  });

  it('快捷 AI Prompt 使用统一 service，并携带页面上下文变量', async () => {
    mocks.executeService.mockResolvedValue({ answer: 'AI 建议' });

    await runBotAction({
      label: '解释风险',
      type: 'prompt',
      serviceKey: 'fastgpt.chat',
      promptTemplateId: 'financing.lprRiskConservative',
      prompt: '请更保守地描述利率风险'
    }, runtime);

    expect(mocks.executeService).toHaveBeenCalledWith(
      'fastgpt.chat',
      expect.objectContaining({
        configKey: 'FASTGPT_CONFIG',
        text: '模板：请更保守地描述利率风险',
        variables: { snapshotId: 'snapshot-1' },
        stream: true,
        detail: true
      }),
      expect.objectContaining({ runtime, action: expect.any(Object) })
    );
    expect(runtime.appendMessage).toHaveBeenCalledWith('AI 建议', 'bot');
  });

  it('未绑定 service 的 Prompt 回到 Runtime 自然语言 AI 链路', async () => {
    await runBotAction({ label: '询问 AI', type: 'prompt', prompt: '请分析到期风险' }, runtime);

    expect(runtime.send).toHaveBeenCalledWith('请分析到期风险');
    expect(mocks.executeService).not.toHaveBeenCalled();
  });
});
