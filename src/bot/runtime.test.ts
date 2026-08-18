import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BotRuntime } from './runtime';

const mocks = vi.hoisted(() => ({
  executeService: vi.fn(),
  registerService: vi.fn()
}));

vi.mock('../registry/service-registry', () => ({
  executeService: mocks.executeService,
  registerService: mocks.registerService
}));

const config = {
  id: 'runtime-test',
  ui: {
    title: '测试助手',
    subtitle: 'AI 测试',
    avatar: 'AI',
    markdown: false,
    suggestionLimit: 2
  },
  transport: {
    type: 'fastgpt',
    configKey: 'FASTGPT_CONFIG',
    stream: true,
    detail: true
  },
  capabilities: ['fastgpt-chat'],
  quickActions: []
};

describe('BotRuntime AI 能力链路', () => {
  let root: HTMLDivElement;

  beforeEach(() => {
    document.body.innerHTML = '';
    root = document.createElement('div');
    document.body.appendChild(root);
    mocks.executeService.mockReset();
  });

  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('自然语言输入会调用 FastGPT Service，并把 AI 结果写回消息流', async () => {
    mocks.executeService.mockResolvedValue({ answer: '已根据上传数据完成分析。' });
    const runtime = new BotRuntime({ root, config });
    runtime.mount();

    await runtime.send('请分析融资到期风险');

    expect(mocks.executeService).toHaveBeenCalledWith(
      'fastgpt.chat',
      expect.objectContaining({
        content: '请分析融资到期风险',
        stream: true,
        detail: true,
        signal: expect.any(AbortSignal),
        onText: expect.any(Function),
        variables: expect.objectContaining({ botKey: 'runtime-test', fileCount: 0 })
      }),
      { runtime }
    );
    expect(runtime.messages?.textContent).toContain('已根据上传数据完成分析。');
    runtime.destroy();
  });

  it('流式增量回答会先更新同一个消息节点，而不是连续堆叠气泡', async () => {
    mocks.executeService.mockImplementation(async (_key: string, payload: { onText?: (delta: string, answer: string) => void }) => {
      payload.onText?.('已', '已');
      payload.onText?.('完成', '已完成');
      return { answer: '已完成' };
    });
    const runtime = new BotRuntime({ root, config });
    runtime.mount();

    await runtime.send('请流式分析');

    expect(runtime.messages?.querySelectorAll('.msg.bot:not([data-bot-role="welcome"]):not(.typing)')).toHaveLength(1);
    expect(runtime.messages?.textContent).toContain('已完成');
    runtime.destroy();
  });

  it('页面卸载会取消未完成的 AI 请求，且不追加失败提示', async () => {
    let requestSignal: AbortSignal | undefined;
    mocks.executeService.mockImplementation(((_key: string, payload: { signal?: AbortSignal }) => {
      requestSignal = payload.signal;
      return new Promise((_resolve, reject) => {
        const rejectAbort = () => reject(new DOMException('请求已取消', 'AbortError'));
        if (payload.signal?.aborted) {
          rejectAbort();
          return;
        }
        payload.signal?.addEventListener('abort', rejectAbort, { once: true });
      });
    }) as never);

    const runtime = new BotRuntime({ root, config });
    runtime.mount();
    const pending = runtime.send('请继续分析');
    runtime.destroy();
    await pending;

    expect(requestSignal?.aborted).toBe(true);
    expect(root.textContent).toBe('');
  });

  it('FastGPT 请求失败时显示明确错误，而不是静默丢失', async () => {
    mocks.executeService.mockRejectedValue(new Error('AI 服务不可用'));
    const runtime = new BotRuntime({ root, config });
    runtime.mount();

    await runtime.send('请分析');

    expect(runtime.messages?.textContent).toContain('机器人调用失败：AI 服务不可用');
    runtime.destroy();
  });

  it('挂载后展示配置的问题，并可点击发送', async () => {
    const send = vi.fn().mockResolvedValue({ answer: '已回答' });
    const runtime = new BotRuntime({
      root,
      config: { ...config, suggestedQuestions: ['未来三个月有哪些融资到期？'] },
      adapter: { send }
    });
    runtime.mount();
    await new Promise(resolve => setTimeout(resolve, 20));

    const suggestion = runtime.messages?.querySelector<HTMLButtonElement>('[data-bot-suggestion]');
    expect(suggestion?.textContent).toBe('未来三个月有哪些融资到期？');
    suggestion?.click();
    await new Promise(resolve => setTimeout(resolve, 0));

    expect(runtime.messages?.textContent).toContain('未来三个月有哪些融资到期？');
    expect(send).toHaveBeenCalledWith('未来三个月有哪些融资到期？', expect.objectContaining({ runtime }));
    runtime.destroy();
  });

  it('高置信度业务修改意图先展示确认卡，确认后才执行本地 Use Case', async () => {
    const onConfirm = vi.fn(async (_text, _matched, helpers) => {
      helpers.reply('已完成修改');
    });
    const runtime = new BotRuntime({
      root,
      config: {
        ...config,
        capabilities: [],
        intents: [{
          test: text => text.includes('修改余额') ? { amount: 500 } : null,
          describe: (_text, matched) => `将余额改为 <b>${(matched as { amount: number }).amount} 万元</b>？`,
          onConfirm
        }]
      }
    });
    runtime.mount();

    expect(runtime.tryIntents('请修改余额')).toBe(true);
    expect(runtime.messages?.querySelector('.bot-intent-card')).toBeTruthy();
    expect(runtime.messages?.textContent).toContain('将余额改为 500 万元？');

    const confirm = runtime.messages?.querySelector<HTMLButtonElement>('[data-intent="ok"]');
    confirm?.click();
    await new Promise(resolve => setTimeout(resolve, 0));

    expect(onConfirm).toHaveBeenCalledTimes(1);
    expect(runtime.messages?.textContent).toContain('已完成修改');
    runtime.destroy();
  });

  it('取消业务修改意图不会调用 Use Case', () => {
    const onConfirm = vi.fn();
    const runtime = new BotRuntime({
      root,
      config: {
        ...config,
        capabilities: [],
        intents: [{
          test: () => ({ amount: 500 }),
          describe: () => '确认修改？',
          onConfirm
        }]
      }
    });
    runtime.mount();

    runtime.tryIntents('修改余额');
    runtime.messages?.querySelector<HTMLButtonElement>('[data-intent="cancel"]')?.click();

    expect(onConfirm).not.toHaveBeenCalled();
    expect(runtime.messages?.textContent).toContain('已取消该操作');
    runtime.destroy();
  });
});
