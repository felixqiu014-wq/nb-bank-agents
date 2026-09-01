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
    window.echarts = { init: chart, getInstanceByDom: () => undefined };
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
    expect(wrapper.text()).toContain('待上传');

    await wrapper.get('.back-upload-btn').trigger('click');
    expect(wrapper.find('[data-test="upload-drawer"]').exists()).toBe(true);

    await wrapper.get('[data-test="confirm-upload"]').trigger('click');
    await new Promise(resolve => setTimeout(resolve, 30));
    await nextTick();

    expect(wrapper.text()).toContain('业务数据');
    expect(wrapper.text()).not.toContain('暂无可用业务数据');
    expect(wrapper.find('.ledger-table tbody tr').exists()).toBe(true);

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
    expect(JSON.stringify(JSON.parse(localStorage.getItem('bon_financing_revision_v3') || '{}'))).not.toContain('AI 改写后的融资报告');

    const adoptButton = wrapper.findAll('button').find(button => button.text().includes('采纳 AI 修改'));
    expect(adoptButton).toBeTruthy();
    await adoptButton?.trigger('click');
    expect(localStorage.getItem('bon_financing_revision_v3')).toContain('AI 改写后的融资报告');

    wrapper.unmount();
  });

  it('FN-03 台账 contenteditable 编辑 → dirty 胶囊 → 2s 自动暂存 → ✓已保存', async () => {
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
    await wrapper.get('.back-upload-btn').trigger('click');
    await wrapper.get('[data-test="confirm-upload"]').trigger('click');
    await new Promise(resolve => setTimeout(resolve, 30));
    await nextTick();

    // 快照胶囊 info 态：替代原 stage-pill 展示台账看板来源
    expect(wrapper.find('.snap-capsule.is-info').exists()).toBe(true);
    expect(wrapper.text()).toContain('台账看板');

    // 编辑台账单元格（contenteditable）→ 触发 dirty
    const editableTd = wrapper.find('.ledger-table tbody td[contenteditable="true"]');
    expect(editableTd.exists()).toBe(true);
    editableTd.element.textContent = '某测试银行';
    await editableTd.trigger('focusout');
    await nextTick();
    expect(wrapper.find('.snap-capsule.is-dirty').exists()).toBe(true);
    expect(wrapper.text()).toContain('未保存修改');

    // 2s debounce 自动暂存 → dirty 复位 → saved 胶囊
    await new Promise(resolve => setTimeout(resolve, 2100));
    await nextTick();
    expect(wrapper.find('.snap-capsule.is-saved').exists()).toBe(true);
    expect(wrapper.text()).toContain('已保存');
    expect(JSON.parse(localStorage.getItem('bon_financing_draft_v3') || '{}').payload).toContain('某测试银行');

    wrapper.unmount();
  });

  it('横向切片按钮复原：台账 8-sheet/字段/币种/图表期间/测算参数回到面板内原位并驱动联动', async () => {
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
    await wrapper.get('.back-upload-btn').trigger('click');
    await wrapper.get('[data-test="confirm-upload"]').trigger('click');
    await new Promise(resolve => setTimeout(resolve, 30));
    await nextTick();

    // k1 顶部多层轨道：module + 台账子层/参数 + 图表期间 + 测算参数
    const rail = wrapper.find('.financing-rails');
    expect(rail.exists()).toBe(true);
    const railTexts = () => wrapper.findAll('.financing-rails button').map(button => button.text());
    expect(railTexts()).toContain('概览');
    expect(railTexts()).toContain('台账');
    expect(railTexts()).toContain('图表');
    expect(railTexts()).not.toContain('测算');
    expect(railTexts()).not.toContain('产品分类');
    expect(railTexts()).not.toContain('核心字段');
    expect(railTexts()).not.toContain('月');
    expect(railTexts()).not.toContain('360 天');

    // 先点击顶部 module「台账」，再显示 k1 的台账子层与参数层。
    await wrapper.findAll('.financing-rails button').find(button => button.text() === '台账')!.trigger('click');
    await nextTick();
    const railTextsAfterLedger = railTexts();
    expect(railTextsAfterLedger).toContain('产品分类');
    expect(railTextsAfterLedger).toContain('核心字段');

    // 字段视图由顶部 ledger-params 参数层驱动。
    const allFields = wrapper.findAll('.financing-rails .sr-chip').find(button => button.text().includes('全部字段'));
    expect(allFields).toBeDefined();
    await allFields!.trigger('click');
    await nextTick();

    // 台账分类切换由顶部 ledger-sheet 子层驱动；切到产品台账后参数层变为本币/外币。
    const ledgerButton = wrapper.findAll('.financing-rails button').find(button => button.text() === '产品分类');
    expect(ledgerButton).toBeDefined();
    await ledgerButton!.trigger('click');
    await nextTick();
    expect(wrapper.find('.product-ledger').exists()).toBe(true);
    const local = wrapper.findAll('.financing-rails .sr-chip').find(button => button.text().includes('本币'));
    expect(local).toBeDefined();

    // 图表期间仍在顶部轨道，面板内不再有可切换 tabs；利息计算配置已隐藏。
    expect(wrapper.findAll('.interest-chart-card .seg-mini button')).toHaveLength(0);
    expect(wrapper.findAll('.calc-mode')).toHaveLength(0);
    expect(wrapper.find('#fn-calculator').exists()).toBe(false);
    // 统计大卡保留，预警小卡已下线。
    expect(wrapper.find('.alert-strip').exists()).toBe(false);

    wrapper.unmount();
  });
});

describe('FinancingView · 只读查看模式（任务链路进入）', () => {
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

  it('mode=readonly 时隐藏全部上传与维护入口，保留查看与导出', async () => {
    saveMergedFinancingData(fixture, 'sheet', null);
    const { default: FinancingView } = await import('./FinancingView.vue');
    const { routeLocationKey } = await import('vue-router');
    const wrapper = mount(FinancingView, {
      global: {
        provide: {
          [routeLocationKey as symbol]: { query: { mode: 'readonly' } }
        },
        stubs: {
          AgentRail: true,
          UploadReviewDrawer: UploadReviewDrawerStub,
          ToastNotice: true,
          RouterLink: { template: '<a><slot /></a>' }
        }
      }
    });
    await nextTick();
    await new Promise(resolve => setTimeout(resolve, 30));
    await nextTick();

    // 页头「智能上传台账」隐藏
    expect(wrapper.find('.back-upload-btn').exists()).toBe(false);
    // 侧栏上传/生成入口全部隐藏
    expect(wrapper.text()).not.toContain('智能上传合同');
    expect(wrapper.text()).not.toContain('智能上传文件');
    expect(wrapper.text()).not.toContain('智能上传报告模版');
    expect(wrapper.text()).not.toContain('一键生成报告');
    // 子组件维护入口隐藏（维护明细 / 更新）
    expect(wrapper.text()).not.toContain('维护明细');
    expect(wrapper.text()).not.toContain('智能上传 LPR');
    // 快照回滚胶囊隐藏
    expect(wrapper.find('.snap-capsule').exists()).toBe(false);
    // 业务看板数据仍正常渲染（只读查看）
    expect(wrapper.find('.ledger-table tbody tr').exists()).toBe(true);

    wrapper.unmount();
  });

  it('无 mode=readonly 时保持完整功能（对照组）', async () => {
    saveMergedFinancingData(fixture, 'sheet', null);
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
    await new Promise(resolve => setTimeout(resolve, 30));
    await nextTick();

    expect(wrapper.find('.back-upload-btn').exists()).toBe(true);
    expect(wrapper.text()).toContain('一键生成报告');
    expect(wrapper.text()).toContain('维护明细');

    wrapper.unmount();
  });
});
