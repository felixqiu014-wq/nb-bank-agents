import { nextTick, ref, shallowRef } from 'vue';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mount } from '@vue/test-utils';
import fixture from '../../tests/fixtures/financing/standard-dataset.json';
import { saveMergedFinancingData } from '../services/financing/financing-upload';
import type { AgentBotOptions } from '../composables/useAgentBot';
import type { BotRuntimeLike } from '../types/bot';

const botRuntime = shallowRef(null);
const reportEditMock = vi.hoisted(() => ({ stream: vi.fn() }));
const unifiedAgentMock = vi.hoisted(() => ({ chat: vi.fn() }));
let agentBotOptions: AgentBotOptions;

vi.mock('../composables/useAgentBot', () => ({
  useAgentBot: (options: AgentBotOptions) => {
    agentBotOptions = options;
    return {
      runtime: botRuntime,
      mount: vi.fn(),
      destroy: vi.fn()
    };
  }
}));

vi.mock('../composables/useEventListeners', () => ({
  useEventListeners: vi.fn()
}));

vi.mock('../services/financing/financing-report-edit', () => ({
  streamFinancingReportEdit: reportEditMock.stream
}));

vi.mock('../services/fastgpt/chat.service', () => ({
  chatWithFastGPT: unifiedAgentMock.chat
}));

vi.mock('../composables/useToast', () => ({
  useToast: () => ({
    visible: ref(false),
    text: ref(''),
    show: vi.fn()
  })
}));

vi.mock('../utils/vendor-loader', () => ({
  ensureEcharts: vi.fn(async () => {
    const chart = () => ({
      setOption: vi.fn(),
      resize: vi.fn(),
      dispose: vi.fn(),
      on: vi.fn(),
      off: vi.fn()
    });
    window.echarts = { init: chart };
  })
}));

const UploadReviewDrawerStub = {
  name: 'UploadReviewDrawer',
  props: ['open'],
  emits: ['update:open', 'confirmed', 'error'],
  setup(_props: Record<string, unknown>, { emit }: { emit: (event: string, payload: unknown) => void }) {
    function confirmUpload() {
      saveMergedFinancingData(fixture, 'sheet', null);
      emit('confirmed', { target: 'financing', source: 'sheet' });
    }
    return { confirmUpload };
  },
  template: `
    <div v-if="open" data-test="upload-drawer">
      <button type="button" data-test="confirm-upload" @click="confirmUpload">确认测试上传</button>
    </div>
  `
};

describe('FinancingView 前端闭环', () => {
  beforeEach(() => {
    localStorage.clear();
    reportEditMock.stream.mockReset().mockResolvedValue('AI 改写后的融资报告');
    unifiedAgentMock.chat.mockReset();
    window.echarts = undefined;
    if (!window.requestAnimationFrame) {
      window.requestAnimationFrame = callback => window.setTimeout(callback, 0);
    }
  });

  afterEach(() => {
    localStorage.clear();
  });

  it('从空态打开上传入口，确认数据后切换为业务看板', async () => {
    const { default: FinancingView } = await import('./FinancingView.vue');
    const wrapper = mount(FinancingView, {
      global: {
        stubs: {
          AgentRail: true,
          UploadReviewDrawer: UploadReviewDrawerStub,
          ToastNotice: true,
          RouterLink: { template: '<a><slot /></a>' }
        }
      }
    });

    await nextTick();
    expect(wrapper.text()).toContain('暂无可用业务数据');
    expect(wrapper.text()).toContain('上传资料');

    await wrapper.get('.back-upload-btn').trigger('click');
    expect(wrapper.find('[data-test="upload-drawer"]').exists()).toBe(true);

    await wrapper.get('[data-test="confirm-upload"]').trigger('click');
    await new Promise(resolve => setTimeout(resolve, 30));
    await nextTick();

    expect(wrapper.text()).toContain('存量融资总额');
    expect(wrapper.text()).not.toContain('暂无可用业务数据');
    expect(wrapper.find('.ledger-table tbody tr').exists()).toBe(true);

    for (const key of ['nextDate', 'principal', 'interest', 'other'] as const) {
      await wrapper.get(`.alert-mini[data-alert="${key}"]`).trigger('click');
      await nextTick();
      expect(wrapper.find('.financing-pivot-modal').exists()).toBe(true);
      await wrapper.get('.financing-pivot-modal .close-btn').trigger('click');
      await nextTick();
    }

    const botConfig = agentBotOptions.buildConfig({
      id: 'financing',
      ui: { title: '测试', subtitle: '测试', avatar: '' },
      transport: { type: 'fastgpt' },
      capabilities: ['fastgpt-chat']
    });
    const variables = botConfig.variables;
    expect(typeof variables).toBe('function');
    if (typeof variables !== 'function') throw new Error('融资机器人未配置动态 AI 上下文');
    const buildAiVariables = variables;
    const aiVariables = buildAiVariables(agentBotOptions.getContext?.() || {});
    expect(aiVariables).toMatchObject({
      source: 'financing-dashboard',
      page: 'financing',
      dataSource: 'review-dataset',
      kpis: { totalOutstanding: expect.any(Number) },
      ledgers: { loans: { rowCount: expect.any(Number) } }
    });
    expect(aiVariables.store).toBeUndefined();
    expect(botConfig.transport).toMatchObject({
      configKey: 'FASTGPT_UNIFIED_AGENT_CONFIG',
      stream: false,
      detail: true
    });

    const appendMessage = vi.fn(() => document.createElement('div'));
    const requestConfirmation = vi.fn();
    const runtime = {
      appendMessage,
      requestConfirmation
    } as unknown as BotRuntimeLike;
    unifiedAgentMock.chat.mockImplementation(async (options: { text?: string }) => {
      const turn = JSON.parse(String(options.text || '{}'));
      return {
        answer: JSON.stringify({
          schemaVersion: 'scene-result.v1',
          kind: 'answer',
          sceneId: 'financing',
          basedOnRevision: turn.runtime.stateRevision,
          answer: JSON.stringify(turn.sceneSnapshot.resources['financing.lpr.current'].data),
          references: [{ readerId: 'financing.lpr.current', operation: 'get_current' }]
        }),
        raw: null
      };
    });
    await agentBotOptions.send?.('当前 LPR 是多少？', { files: [], runtime });
    const firstChatId = unifiedAgentMock.chat.mock.calls[0]?.[0]?.chatId;
    expect(firstChatId).toMatch(/^financing-agent-/);
    const unifiedRequest = JSON.parse(String(unifiedAgentMock.chat.mock.calls[0]?.[0]?.text || '{}'));
    expect(unifiedRequest).toMatchObject({
      request: { sceneId: 'financing', utterance: '当前 LPR 是多少？' },
      runtime: { stage: 'dashboard' },
      sceneSnapshot: {
        resources: {
          'financing.lpr.current': { data: { effectiveDate: expect.any(String) } }
        }
      }
    });
    expect(unifiedRequest.sceneSnapshot.resources['financing.lpr.current'].data).toHaveProperty('y1');
    expect(unifiedRequest.sceneSnapshot.resources['financing.lpr.current'].data).toHaveProperty('y5');
    for (const resourceId of [
      'financing.lpr.history',
      'financing.kpis',
      'financing.loans',
      'financing.bonds',
      'financing.others',
      'financing.credit',
      'financing.repayments',
      'financing.alerts',
      'financing.bankExposure',
      'financing.entities',
      'financing.report.current'
    ]) {
      expect(unifiedRequest.sceneSnapshot.resources).toHaveProperty(resourceId);
    }
    expect(JSON.stringify(unifiedRequest)).not.toContain('sourceRecord');
    expect(appendMessage).toHaveBeenCalledWith(expect.stringContaining('当前 LPR'), 'bot');

    const lprBefore = String((buildAiVariables(agentBotOptions.getContext?.() || {}).lpr as { y1: string }).y1);
    unifiedAgentMock.chat.mockImplementation(async (options: { text?: string }) => {
      const turn = JSON.parse(String(options.text || '{}'));
      const current = turn.sceneSnapshot.resources['financing.lpr.current'].data;
      return {
        answer: JSON.stringify({
          schemaVersion: 'scene-result.v1',
          kind: 'action_candidate',
          sceneId: 'financing',
          basedOnRevision: turn.runtime.stateRevision,
          actionId: 'financing.lpr.update_rate',
          arguments: { term: 'y1', ratePercent: 3.5 },
          confirmation: { required: true },
          preview: { before: current.y1, after: 3.5 }
        }),
        raw: null
      };
    });
    await agentBotOptions.send?.('把 1 年期 LPR 改成 3.5%', { files: [], runtime });
    expect(unifiedAgentMock.chat.mock.calls[1]?.[0]?.chatId).toBe(firstChatId);
    expect(requestConfirmation).toHaveBeenCalledTimes(1);
    expect((buildAiVariables(agentBotOptions.getContext?.() || {}).lpr as { y1: string }).y1).toBe(lprBefore);
    const confirmation = requestConfirmation.mock.calls[0]?.[0] as { onConfirm: () => Promise<void> | void };
    await confirmation.onConfirm();
    expect((buildAiVariables(agentBotOptions.getContext?.() || {}).lpr as { y1: string }).y1).toBe('3.50%');

    const intent = botConfig.intents?.[0];
    const matched = intent?.test?.('请把首笔贷款余额修改为 500 万元');
    expect(matched).toEqual({ type: 'update-loan-balance', amountWan: 500 });
    const reply = vi.fn();
    await intent?.onConfirm?.('请把首笔贷款余额修改为 500 万元', matched, {
      reply,
      runtime: {} as BotRuntimeLike
    });
    expect(reply).toHaveBeenCalledWith(expect.stringContaining('已将'));
    const updatedVariables = buildAiVariables(agentBotOptions.getContext?.() || {});
    expect((updatedVariables.kpis as { totalOutstanding: number }).totalOutstanding).not.toBe(
      (aiVariables.kpis as { totalOutstanding: number }).totalOutstanding
    );

    const reportIntent = botConfig.intents?.find(intent => (
      intent.test?.('请把融资报告改写得更保守')
    ));
    const reportMatched = reportIntent?.test?.('请把融资报告改写得更保守');
    const reportReply = vi.fn();
    await reportIntent?.onConfirm?.('请把融资报告改写得更保守', reportMatched, {
      reply: reportReply,
      runtime: {} as BotRuntimeLike
    });
    expect(reportEditMock.stream).toHaveBeenCalledWith(expect.objectContaining({
      instruction: '请把融资报告改写得更保守',
      report: expect.stringContaining('当前存量融资'),
      context: expect.objectContaining({ source: 'financing-dashboard' })
    }), expect.any(Function), expect.any(AbortSignal));
    expect(reportReply).toHaveBeenCalledWith(expect.stringContaining('AI 修改草案已生成'));
    expect(JSON.stringify(JSON.parse(localStorage.getItem('bon_financing_revision_v1') || '{}'))).not.toContain('AI 改写后的融资报告');

    const adoptButton = wrapper.findAll('button').find(button => button.text().includes('采纳 AI 修改'));
    expect(adoptButton).toBeTruthy();
    await adoptButton?.trigger('click');
    expect(localStorage.getItem('bon_financing_revision_v1')).toContain('AI 改写后的融资报告');

    wrapper.unmount();
  });
});
