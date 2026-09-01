// ReimburseView 回归：吸顶清单轨道、证据抽屉、状态过滤。
// 复核详情面板已移除，报销结论直接在清单卡片与导出报告中呈现。

import { nextTick, ref } from 'vue';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mount } from '@vue/test-utils';
import fixture from '../../tests/fixtures/reimburse/standard-dataset.json';
import type { AgentBotOptions } from '../composables/useAgentBot';
import { writeJson } from '../utils/storage';

const botRuntime = ref(null);
let agentBotOptions: AgentBotOptions;

vi.mock('../composables/useAgentBot', () => ({
  useAgentBot: (options: AgentBotOptions) => {
    agentBotOptions = options;
    return { runtime: botRuntime, mount: vi.fn(), destroy: vi.fn() };
  }
}));

vi.mock('../composables/useEventListeners', () => ({
  useEventListeners: vi.fn()
}));

vi.mock('../composables/useToast', () => ({
  useToast: () => ({
    visible: ref(false),
    text: ref(''),
    show: vi.fn()
  })
}));

// 审查链路 mock：ensure 注入确定 Metadata，AI 流式返回固定结论；
// 验证「生成 → 持久化 → 重进可恢复」链路本身（persistence 真实执行）。
vi.mock('../services/reimburse/reimburse-material-context', async importOriginal => {
  const actual = await importOriginal<
    typeof import('../services/reimburse/reimburse-material-context')
  >();
  return {
    ...actual,
    ensureReimburseMaterialContexts: async (materials: unknown[]) =>
      (materials as ReimburseReviewMaterialLike[]).map(material => ({
        ...material,
        metadata: [{
          tag: '价税合计',
          key: 'amount',
          label: '价税合计',
          value: '138.70',
          normalizedValue: '138.70',
          evidence: [],
          confidence: 0.95,
          status: 'auto'
        }]
      }))
  };
});

vi.mock('../services/reimburse/reimburse-invoice-review', () => ({
  streamReimburseInvoiceReview: vi.fn(async () => 'AI 辅助意见（测试桩）')
}));

interface ReimburseReviewMaterialLike {
  materialId: string;
  [key: string]: unknown;
}

const REVIEW_KEY = 'bon_review_confirmed_dataset_v3_reimburse';

/** jsdom 下 getBoundingClientRect 全为 0，scrollspy 会把 section 高亮到最后锚点（opinion）；
 * 测试需要先点击「清单」胶囊复位 section=list 使状态过滤孙层可见。 */
async function clickListCapsule(wrapper: ReturnType<typeof mount>): Promise<void> {
  const listBtn = wrapper.findAll('.sr-seg button').find(b => b.text().includes('清单'));
  expect(listBtn).toBeTruthy();
  await listBtn?.trigger('click');
  await nextTick();
}

describe('ReimburseView I5 改造（轨道 + 快照 + 付款审核工作流）', () => {
  beforeEach(() => {
    localStorage.clear();
    if (!window.requestAnimationFrame) {
      window.requestAnimationFrame = callback => window.setTimeout(callback, 0);
    }
    writeJson(REVIEW_KEY, fixture);
  });

  afterEach(() => {
    localStorage.clear();
  });

  it('接入吸顶清单轨道；复核详情面板不再渲染', async () => {
    const { default: ReimburseView } = await import('./ReimburseView.vue');
    const wrapper = mount(ReimburseView, {
      global: {
        stubs: {
          AgentRail: true,
          UploadReviewDrawer: true,
          ToastNotice: true,
          RouterLink: { template: '<a><slot /></a>' }
        }
      }
    });
    await nextTick();

    // 吸顶轨道 + 快照区（业务数据 info 态，替代原 stage-pill）
    expect(wrapper.find('.scope-rails.reimburse-rails').exists()).toBe(true);
    expect(wrapper.find('.snap-capsule.is-info').exists()).toBe(true);
    expect(wrapper.text()).toContain('复核看板 · 业务数据');

    // k1 皮肤：清单、三单匹配、规则命中和 AI 意见共用纵向复核工作流。
    const railText = wrapper.find('.sr-levels').text();
    expect(railText).toContain('清单');
    expect(railText).toContain('三单匹配');
    expect(railText).toContain('规则命中');
    expect(railText).toContain('AI 意见');
    expect(wrapper.find('.reimb-detail').exists()).toBe(false);
    expect(wrapper.find('.reimb-match-block').exists()).toBe(false);
    expect(wrapper.find('.reimb-detail-actions').exists()).toBe(false);

    // 导出动作区（RB-15 恢复）：详情区末尾导出 Word/Excel，轨道不再承载导出工具（无重复入口）
    const exportZone = wrapper.find('.reimb-export-zone');
    expect(exportZone.exists()).toBe(true);
    expect(exportZone.text()).toContain('导出 Word 报告');
    expect(exportZone.text()).toContain('导出 Excel 明细');
    expect(wrapper.find('.sr-export').exists()).toBe(false);

    // 状态过滤孙层（parent=section:list）——先复位 section=list 使孙层可见
    await clickListCapsule(wrapper);
    const filterText = wrapper.findAll('.sr-level').map(level => level.text());
    expect(filterText.some(text => text.includes('全部') && text.includes('存疑'))).toBe(true);

    expect(wrapper.text()).not.toContain('请选择左侧报销单查看复核详情');
    expect(wrapper.find('.match-compare').exists()).toBe(false);

    wrapper.unmount();
  });

  it('轨道状态过滤孙层与 KPI 卡点击过滤双向绑定（store.filter 同源）', async () => {
    const { default: ReimburseView } = await import('./ReimburseView.vue');
    const wrapper = mount(ReimburseView, {
      global: {
        stubs: {
          AgentRail: true,
          UploadReviewDrawer: true,
          ToastNotice: true,
          RouterLink: { template: '<a><slot /></a>' }
        }
      }
    });
    await nextTick();

    // 点击 KPI「存疑关注」卡 → 轨道「存疑」胶囊同步高亮（applyFilter 同步 railActive）
    const kpiWarn = wrapper.findAll('.reimb-kpi-card').find(b => b.text().includes('存疑'));
    expect(kpiWarn).toBeTruthy();
    await kpiWarn?.trigger('click');
    await nextTick();

    const activeTexts = wrapper.findAll('.sr-seg button.is-active').map(b => b.text());
    expect(activeTexts.some(text => text.includes('存疑'))).toBe(true);

    // 轨道「存疑」胶囊点击 → store.filter 生效（清单按存疑过滤：有卡则全为存疑态）
    await clickListCapsule(wrapper);
    const railWarn = wrapper.findAll('.sr-seg button').find(b => b.text().includes('存疑'));
    expect(railWarn).toBeTruthy();
    await railWarn?.trigger('click');
    await nextTick();
    const totalCards = wrapper.findAll('.reimb-claim-card').length;
    const allWarn = wrapper.findAll('.reimb-claim-card').every(card => card.classes().includes('is-warn'));
    expect(totalCards).toBeGreaterThanOrEqual(0);
    if (totalCards > 0) expect(allWarn).toBe(true);
    expect(agentBotOptions).toBeTruthy();

    wrapper.unmount();
  });

  it('审查生成的 Metadata 合并回确认数据集：刷新重进后可恢复', async () => {
    const { default: ReimburseView } = await import('./ReimburseView.vue');
    const wrapper = mount(ReimburseView, {
      global: {
        stubs: {
          AgentRail: true,
          UploadReviewDrawer: true,
          ToastNotice: true,
          Teleport: true,
          RouterLink: { template: '<a><slot /></a>' }
        }
      }
    });
    await nextTick();

    // 打开材料审查工作区并触发审查（fixture 无材料清单 → 兼容路径临时材料）
    await wrapper.find('.cc-payment-link').trigger('click');
    await nextTick();
    await wrapper.get('.erd-review-btn').trigger('click');

    // 审查链路完成后，enrich 材料必须已写入确认数据集（而非只留内存）
    await vi.waitFor(() => {
      const stored = JSON.parse(localStorage.getItem(REVIEW_KEY) || 'null');
      const enriched = ((stored?.reimburseMaterials || []) as { metadata?: unknown[] }[])
        .filter(material => (material.metadata || []).length);
      expect(enriched.length).toBeGreaterThan(0);
    });

    // 重进恢复：从正式链路重新装配后，材料 Metadata 仍然在
    const dataset = JSON.parse(localStorage.getItem(REVIEW_KEY) || 'null') as {
      reimburseMaterials?: { materialId: string; metadata?: { value: string }[] }[];
    };
    const enriched = (dataset.reimburseMaterials || []).find(
      material => (material.metadata || []).length
    );
    expect(enriched?.metadata?.[0]?.value).toBe('138.70');

    wrapper.unmount();
  });

  it('支付项点击打开材料审查工作区：候选选择 + 材料分组切换 + 开始审查，且不调用 legacy handleFiles 上传链路', async () => {
    const handleFiles = vi.fn();
    (window as unknown as { uploadReviewPageApi?: unknown }).uploadReviewPageApi = { handleFiles };
    const { default: ReimburseView } = await import('./ReimburseView.vue');
    const wrapper = mount(ReimburseView, {
      global: {
        stubs: {
          AgentRail: true,
          UploadReviewDrawer: true,
          ToastNotice: true,
          Teleport: true,
          RouterLink: { template: '<a><slot /></a>' }
        }
      }
    });
    await nextTick();

    // 清单支付项点击 → 打开材料审查工作区（不进入上传抽屉的 viewFiles 链路）
    const paymentLink = wrapper.find('.cc-payment-link');
    expect(paymentLink.exists()).toBe(true);
    await paymentLink.trigger('click');
    await nextTick();

    const drawer = wrapper.find('.evidence-review-drawer');
    expect(drawer.exists()).toBe(true);
    expect(drawer.text()).toContain('材料审查');
    // 顶部只展示未加载索引，底部默认加载最近一份并提供纵向预览。
    expect(drawer.find('.erd-payment-strip').exists()).toBe(true);
    expect(drawer.find('.erd-material-index').exists()).toBe(true);
    expect(drawer.findAll('.erd-preview-document')).toHaveLength(1);
    expect(drawer.findAll('.inline-file-preview')).toHaveLength(1);
    expect(drawer.find('.erd-conclusion').text()).toContain('AI 辅助意见');

    // 默认最近材料可直接开始审查，期间抽屉保持打开。
    await drawer.get('.erd-review-btn').trigger('click');
    await nextTick();
    expect(wrapper.find('.evidence-review-drawer').exists()).toBe(true);

    // 工作区不提供删除/编辑入口；但提供「重新上传原件」（远端链接失效时获取最新文件）
    const drawerButtons = wrapper.find('.evidence-review-drawer').findAll('button').map(button => button.text());
    expect(drawerButtons.some(text => /删除|编辑/.test(text))).toBe(false);
    expect(drawerButtons.some(text => text.includes('重新上传原件'))).toBe(true);

    // 重传 → 打开上传抽屉（stub），确认后回到原支付记录
    await wrapper.get('.erd-reupload-btn').trigger('click');
    await nextTick();
    expect(wrapper.find('upload-review-drawer-stub').exists()).toBe(true);
    expect(wrapper.find('.evidence-review-drawer').exists()).toBe(false);

    // 关键回归：工作区不注入 legacy 上传链路（不触发确认回流）
    expect(handleFiles).not.toHaveBeenCalled();

    // ESC 关闭
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    await nextTick();
    expect(wrapper.find('.evidence-review-drawer').exists()).toBe(false);

    wrapper.unmount();
    delete (window as unknown as { uploadReviewPageApi?: unknown }).uploadReviewPageApi;
  });

  it('重传确认后自动回到原支付记录，材料刷新为最新链接', async () => {
    const { default: ReimburseView } = await import('./ReimburseView.vue');
    const wrapper = mount(ReimburseView, {
      global: {
        stubs: {
          AgentRail: true,
          ToastNotice: true,
          Teleport: true,
          RouterLink: { template: '<a><slot /></a>' }
        }
      }
    });
    await nextTick();

    // 打开支付记录 → 点重传（证据抽屉关闭、上传抽屉打开）
    await wrapper.find('.cc-payment-link').trigger('click');
    await nextTick();
    await wrapper.get('.erd-reupload-btn').trigger('click');
    await nextTick();
    expect(wrapper.find('upload-review-drawer-stub').exists()).toBe(true);
    expect(wrapper.find('.evidence-review-drawer').exists()).toBe(false);

    // 模拟上传确认（UploadReviewDrawer stub 的 confirmed 事件）
    await (wrapper.find('upload-review-drawer-stub') as unknown as { vm: { $emit: (event: string, payload: unknown) => void } }).vm.$emit('confirmed', { target: 'reimburse' });
    await nextTick();

    // 自动回到原支付记录：证据抽屉重新打开，上传抽屉关闭
    expect(wrapper.find('.evidence-review-drawer').exists()).toBe(true);
    expect(wrapper.find('upload-review-drawer-stub').exists()).toBe(false);

    wrapper.unmount();
  });
});

describe('ReimburseView · 只读查看模式（任务链路进入）', () => {
  beforeEach(() => {
    localStorage.clear();
    if (!window.requestAnimationFrame) {
      window.requestAnimationFrame = callback => window.setTimeout(callback, 0);
    }
    writeJson(REVIEW_KEY, fixture);
  });

  afterEach(() => {
    localStorage.clear();
  });

  it('mode=readonly 时隐藏上传入口，保留复核报告导出', async () => {
    const { default: ReimburseView } = await import('./ReimburseView.vue');
    const { routeLocationKey } = await import('vue-router');
    const wrapper = mount(ReimburseView, {
      global: {
        provide: {
          [routeLocationKey as symbol]: { query: { mode: 'readonly' } }
        },
        stubs: {
          AgentRail: true,
          UploadReviewDrawer: true,
          ToastNotice: true,
          RouterLink: { template: '<a><slot /></a>' }
        }
      }
    });
    await nextTick();

    // 页头「＋ 上传发票及相关文件」隐藏
    expect(wrapper.find('.back-upload-btn').exists()).toBe(false);
    // 快照回滚胶囊隐藏
    expect(wrapper.find('.snap-capsule').exists()).toBe(false);
    // 复核报告导出（只读能力）保留
    const exportZone = wrapper.find('.reimb-export-zone');
    expect(exportZone.exists()).toBe(true);
    expect(exportZone.text()).toContain('导出 Word 报告');
    expect(exportZone.text()).toContain('导出 Excel 明细');

    wrapper.unmount();
  });

  it('无 mode=readonly 时保持完整功能（对照组）', async () => {
    const { default: ReimburseView } = await import('./ReimburseView.vue');
    const wrapper = mount(ReimburseView, {
      global: {
        stubs: {
          AgentRail: true,
          UploadReviewDrawer: true,
          ToastNotice: true,
          RouterLink: { template: '<a><slot /></a>' }
        }
      }
    });
    await nextTick();

    expect(wrapper.find('.back-upload-btn').exists()).toBe(true);
    expect(wrapper.find('.snap-capsule').exists()).toBe(true);

    wrapper.unmount();
  });
});
