// 经营分析页 · 层级轨道接入（I4）前端闭环测试
// 覆盖：轨道层级结构（父层口径 / 条件二级子公司 / 子层模块 / 孙层指标组·期间）、
//       模块切换联动（store 契约 + 指标组复位）、口径切换条件二级、快照区数据源三态。
// 勘探依据：v3/docs/ux改造/analysis-轨道接入-勘探与实施.md（横纵关系 → 层级映射）。
import { nextTick, ref, shallowRef } from 'vue';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mount } from '@vue/test-utils';
import fixture from '../../public/data/fixtures/analysis/indicator-dataset.json';

// 确认数据 key（正式确认数据链路：bon_review_confirmed_dataset_v3_<scene>）
const CONFIRMED_KEY = 'bon_review_confirmed_dataset_v3_analysis';

vi.mock('../composables/useAgentBot', () => ({
  useAgentBot: () => ({
    runtime: shallowRef(null),
    mount: vi.fn(),
    destroy: vi.fn()
  })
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

vi.mock('../utils/vendor-loader', () => ({
  ensureEcharts: vi.fn(async () => {
    const chart = () => ({
      setOption: vi.fn(),
      resize: vi.fn(),
      dispose: vi.fn(),
      on: vi.fn(),
      off: vi.fn()
    });
    window.echarts = { init: chart, getInstanceByDom: vi.fn() };
  })
}));

async function mountView(): Promise<ReturnType<typeof mount>> {
  const { default: AnalysisView } = await import('./AnalysisView.vue');
  const wrapper = mount(AnalysisView, {
    global: {
      stubs: {
        AgentRail: true,
        ToastNotice: true,
        RouterLink: { template: '<a><slot /></a>' },
        // 图表面板：真实渲染会触发 init() 异步链（动态 import vendor-loader），
        // 测试在 init 完成前卸载时 render() 会在已卸载组件上以 nextTick 无限重试
        // （chartEls 已清空 → missingEl 恒真 → 微任务风暴，open handle 挂起）。
        // 现有断言均不涉及图表内容，stub 隔离即可（业务侧已加 unmounted 守卫，见 AnalysisChartsPanel）。
        AnalysisChartsPanel: true
      }
    }
  });
  await nextTick();
  return wrapper;
}

/** 取指定 segment 层（.sr-seg）内的按钮列表。 */
function segButtons(wrapper: ReturnType<typeof mount>, index: number): Array<{ text: string; el: unknown }> {
  const seg = wrapper.findAll('.sr-seg')[index];
  return seg
    .findAll('button')
    .map(button => ({ text: button.text(), el: button.element as HTMLButtonElement }));
}

describe('AnalysisView 层级轨道接入（I4）', () => {
  beforeEach(() => {
    localStorage.clear();
    if (!window.requestAnimationFrame) {
      window.requestAnimationFrame = callback => window.setTimeout(callback, 0);
    }
  });

  afterEach(() => {
    localStorage.clear();
  });

  it('空态：轨道层级区隐藏，快照区呈现「待上传数据」引导', async () => {
    const wrapper = await mountView();
    expect(wrapper.text()).toContain('暂无可用业务数据');
    expect(wrapper.find('.snap-capsule').text()).toContain('待上传数据');
    // 无模型时轨道无层级项（只保留快照区，避免空 segment 除零）
    expect(wrapper.findAll('.sr-seg')).toHaveLength(0);
    wrapper.unmount();
  });

  it('业务态：轨道渲染 父层口径 + 子层模块 + 孙层指标组/期间（entity 条件层隐藏）', async () => {
    localStorage.setItem(CONFIRMED_KEY, JSON.stringify(fixture));
    const wrapper = await mountView();

    expect(wrapper.text()).toContain('业务数据');
    // 可见 segment：scope（口径）+ module（模块）；entity（主体）在集团合并口径下由 parent 契约隐藏
    expect(wrapper.findAll('.sr-seg')).toHaveLength(2);
    const scopeButtons = segButtons(wrapper, 0);
    expect(scopeButtons.map(item => item.text)).toEqual(
      expect.arrayContaining(['集团合并口径', '子公司拆分'])
    );
    const moduleButtons = segButtons(wrapper, 1);
    expect(moduleButtons.map(item => item.text)).toEqual(
      expect.arrayContaining(['财务指标', '收入分析', '成本分析', '现金流分析'])
    );
    // 孙层参数胶囊：指标组 + 期间（本期/对比期/历史缓存 disabled）
    const chips = wrapper.findAll('.sr-chip').map(chip => chip.text());
    expect(chips.length).toBeGreaterThanOrEqual(3);
    expect(chips.join('|')).toContain('本期');
    expect(chips.join('|')).toContain('对比期');
    // 快照区：数据源三态 → 业务数据（saved）
    expect(wrapper.find('.snap-capsule.is-saved').exists()).toBe(true);
    wrapper.unmount();
  });

  it('模块切换：点击「收入分析」→ store 契约切换 + 指标组复位默认组 + 内容区重建', async () => {
    localStorage.setItem(CONFIRMED_KEY, JSON.stringify(fixture));
    const wrapper = await mountView();

    const moduleButtons = segButtons(wrapper, 1);
    const revenueButton = moduleButtons.find(item => item.text.includes('收入分析'));
    expect(revenueButton).toBeDefined();
    (revenueButton!.el as HTMLButtonElement).click();
    await nextTick();
    await nextTick();

    // 模块胶囊高亮移到收入分析
    const moduleSeg = wrapper.findAll('.sr-seg')[1];
    const activeModule = moduleSeg.findAll('button.is-active');
    expect(activeModule).toHaveLength(1);
    expect(activeModule[0].text()).toContain('收入分析');
    // 指标面板标题跟随内容区（Transition key 重建）
    expect(wrapper.text()).toContain('收入分析');
    // 指标组复位为收入模块第一组（只统计指标组层；期间层本期/对比期恒 active，规格 §1.1）
    const chips = wrapper.findAll('.sr-chip');
    const activeGroupChips = chips.filter(
      chip => chip.classes().includes('is-active') && !chip.text().includes('本期') && !chip.text().includes('对比期') && !chip.text().includes('历史缓存')
    );
    expect(activeGroupChips).toHaveLength(1);
    expect(activeGroupChips[0].text()).toBe('收入规模与结构');
    wrapper.unmount();
  });

  it('口径切换：选中「子公司拆分」才跳出主体二级（parent 契约），切回集团合并隐藏', async () => {
    localStorage.setItem(CONFIRMED_KEY, JSON.stringify(fixture));
    const wrapper = await mountView();
    expect(wrapper.findAll('.sr-seg')).toHaveLength(2);

    // 点击「子公司拆分」→ entity 层跳出（3 家子公司）
    const scopeButtons = segButtons(wrapper, 0);
    (scopeButtons.find(item => item.text.includes('子公司拆分'))!.el as HTMLButtonElement).click();
    await nextTick();
    expect(wrapper.findAll('.sr-seg')).toHaveLength(3);
    const entityButtons = segButtons(wrapper, 1);
    expect(entityButtons.map(item => item.text)).toEqual(
      expect.arrayContaining(['A 子公司', 'B 子公司', 'C 子公司'])
    );
    // 拆分态默认选中第一家子公司（railActive.entity 归一化）
    expect(wrapper.findAll('.sr-seg')[1].find('button.is-active').text()).toContain('A 子公司');

    // 点击子公司 → 仍走 setScope 契约（演示态内容不变，仅提示）
    (entityButtons.find(item => item.text.includes('B 子公司'))!.el as HTMLButtonElement).click();
    await nextTick();
    expect(wrapper.findAll('.sr-seg')[1].find('button.is-active').text()).toContain('B 子公司');

    // 切回集团合并 → entity 层隐藏
    const scopeButtonsAfter = segButtons(wrapper, 0);
    (scopeButtonsAfter.find(item => item.text.includes('集团合并口径'))!.el as HTMLButtonElement).click();
    await nextTick();
    expect(wrapper.findAll('.sr-seg')).toHaveLength(2);
    wrapper.unmount();
  });

  it('指标组孙层：param 多选 toggle 由页面受控为单选语义（只高亮最后点击项）', async () => {
    localStorage.setItem(CONFIRMED_KEY, JSON.stringify(fixture));
    const wrapper = await mountView();

    const chips = wrapper.findAll('.sr-chip');
    const groupChips = chips.filter(
      chip => !chip.text().includes('本期') && !chip.text().includes('对比期') && !chip.text().includes('历史缓存')
    );
    expect(groupChips.length).toBeGreaterThanOrEqual(2);

    // 点击第二个指标组 → 仅它在指标组层内高亮（期间层胶囊不受影响，恒保持两枚选中）
    (groupChips[1].element as HTMLButtonElement).click();
    await nextTick();
    const activeGroupChips = groupChips.filter(chip => chip.classes().includes('is-active'));
    expect(activeGroupChips).toHaveLength(1);
    expect(activeGroupChips[0].text()).toBe(groupChips[1].text());
    wrapper.unmount();
  });

  it('期间孙层：本期只读 disabled（死控件修复，评审 11），历史缓存 disabled 说明原因', async () => {
    localStorage.setItem(CONFIRMED_KEY, JSON.stringify(fixture));
    const wrapper = await mountView();

    const chips = wrapper.findAll('.sr-chip');
    const currentChip = chips.find(chip => chip.text().includes('本期'));
    const historyChip = chips.find(chip => chip.text().includes('历史缓存'));
    expect(currentChip!.attributes('disabled')).toBeDefined();
    expect(historyChip!.attributes('disabled')).toBeDefined();
    expect(historyChip!.attributes('title')).toContain('B1/L1');
    wrapper.unmount();
  });
});

describe('AnalysisView · 只读查看模式（任务链路进入）', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  afterEach(() => {
    localStorage.clear();
  });

  it('mode=readonly 时隐藏上传入口与人工补录，保留报告导出', async () => {
    localStorage.setItem(CONFIRMED_KEY, JSON.stringify(fixture));
    const { default: AnalysisView } = await import('./AnalysisView.vue');
    const { routeLocationKey } = await import('vue-router');
    const wrapper = mount(AnalysisView, {
      global: {
        provide: {
          [routeLocationKey as symbol]: { query: { mode: 'readonly' } }
        },
        stubs: {
          AgentRail: true,
          ToastNotice: true,
          RouterLink: { template: '<a><slot /></a>' },
          AnalysisChartsPanel: true
        }
      }
    });
    await nextTick();

    // 数据中心「＋ 上传资料」隐藏
    expect(wrapper.find('.dc-upload').exists()).toBe(false);
    // 人工补录「计算」不开放
    expect(wrapper.find('.metric-manual').exists()).toBe(false);
    // 快照回滚胶囊隐藏（数据维护操作）
    expect(wrapper.find('.snap-capsule').exists()).toBe(false);
    // 报告导出与复制全文保留
    expect(wrapper.text()).toContain('一键导出 Word 报告');
    expect(wrapper.text()).toContain('复制全文');

    wrapper.unmount();
  });

  it('无 mode=readonly 时保持完整功能（对照组）', async () => {
    localStorage.setItem(CONFIRMED_KEY, JSON.stringify(fixture));
    const wrapper = await mountView();

    expect(wrapper.find('.dc-upload').exists()).toBe(true);
    expect(wrapper.find('.snap-capsule').exists()).toBe(true);

    wrapper.unmount();
  });
});
