// 票据管理页 · 层级轨道接入（I6）前端闭环测试
// 覆盖：轨道层级结构（父层视图锚点 / 子层类型 / 孙层主体 / 孙层到期窗口 parent 条件跳出）、
//       类型切换联动、视图切换窗口跳出、主体筛选孙层、快照区数据源三态。
// 勘探依据：v3/docs/ux改造/bill-轨道接入-勘探与实施.md（横纵关系 → 层级映射）。
import { nextTick, ref, shallowRef } from 'vue';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';
import fixture from '../../public/data/fixtures/bill/standard-dataset.json';
import BillStatsPanel from '../components/bill/BillStatsPanel.vue';
import BillChartsPanel from '../components/bill/BillChartsPanel.vue';
import { createBillStore } from '../services/bill/bill-store';
import type { BillRecord } from '../types/bill';

// 确认数据 key（正式确认数据链路：bon_review_confirmed_dataset_v3_<scene>）
const CONFIRMED_KEY = 'bon_review_confirmed_dataset_v3_bill';

// 图表联动回归断言：记录每次 setOption 调用（BillChartsPanel 过滤切换后应再次触发）。
const chartCalls = vi.hoisted(() => ({ setOption: [] as unknown[] }));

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
      setOption: (option: unknown) => { chartCalls.setOption.push(option); },
      resize: vi.fn(),
      dispose: vi.fn(),
      on: vi.fn(),
      off: vi.fn()
    });
    window.echarts = { init: chart, getInstanceByDom: vi.fn() };
  })
}));

async function mountView(): Promise<ReturnType<typeof mount>> {
  const { default: BillView } = await import('./BillView.vue');
  const wrapper = mount(BillView, {
    global: {
      stubs: {
        AgentRail: true,
        ToastNotice: true,
        RouterLink: { template: '<a><slot /></a>' }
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

describe('BillView 层级轨道接入（I6）', () => {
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
    // 无数据时轨道无层级项（只保留快照区，避免空 segment 除零）
    expect(wrapper.findAll('.sr-seg')).toHaveLength(0);
    wrapper.unmount();
  });

  it('业务态：轨道视图层 + 类型层 + 主体孙层（k1 顶部栏状态）', async () => {
    localStorage.setItem(CONFIRMED_KEY, JSON.stringify(fixture));
    const wrapper = await mountView();

    expect(wrapper.text()).toContain('业务数据');
    // 可见 segment：view（统计/预警/台账/图表）+ type（票据类型）
    expect(wrapper.findAll('.sr-seg')).toHaveLength(2);
    const viewButtons = segButtons(wrapper, 0);
    expect(viewButtons.map(item => item.text)).toEqual(['统计', '预警', '台账', '图表']);
    const typeButtons = segButtons(wrapper, 1);
    expect(typeButtons.map(item => item.text)).toEqual(['银行承兑汇票8', '商业承兑汇票6', '财务公司承兑汇票4']);
    expect(wrapper.find('.bill-status-rails').exists()).toBe(true);
    // 孙层主体参数胶囊（全部主体 + 3 家主体）；到期窗口在 view≠warning 时由 parent 契约隐藏
    const chips = wrapper.findAll('.sr-chip');
    expect(chips.length).toBeGreaterThanOrEqual(4);
    expect(chips.map(chip => chip.text()).join('|')).toContain('全部主体');
    expect(wrapper.find('.snap-capsule.is-saved').exists()).toBe(true);
    wrapper.unmount();
  });

  it('类型切换：点击顶部类型轨道 → activeType 联动（统计/预警/图表/导出同源）', async () => {
    localStorage.setItem(CONFIRMED_KEY, JSON.stringify(fixture));
    const wrapper = await mountView();

    const typeButtons = segButtons(wrapper, 1);
    const commercial = typeButtons.find(item => item.text.includes('商业承兑汇票'));
    expect(commercial).toBeDefined();
    await (commercial!.el as HTMLButtonElement).click();
    await nextTick();

    // 顶部类型轨道高亮 + 台账行切换（activeType 联动统计/预警/图表/导出）
    const activeTab = wrapper.findAll('.bill-rails .sr-seg button.is-active').find(button => button.text().includes('商业承兑汇票'));
    expect(activeTab).toBeDefined();
    wrapper.unmount();
  });

  it('视图切换：点击「预警」→ 到期窗口孙层 parent 条件跳出（逾期/本月临近/下月到期）', async () => {
    localStorage.setItem(CONFIRMED_KEY, JSON.stringify(fixture));
    const wrapper = await mountView();
    // 主体胶囊 + 状态胶囊，预警窗口默认隐藏。
    expect(wrapper.findAll('.sr-chip').map(chip => chip.text()).join('|')).toContain('全部主体');

    const viewButtons = segButtons(wrapper, 0);
    (viewButtons.find(item => item.text.includes('预警'))!.el as HTMLButtonElement).click();
    await nextTick();

    const chips = wrapper.findAll('.sr-chip').map(chip => chip.text());
    expect(chips.join('|')).toContain('逾期');
    expect(chips.join('|')).toContain('本月/临近');
    expect(chips.join('|')).toContain('下月到期');
    const allChipText = wrapper.findAll('.sr-chip').map(chip => chip.text()).join('|');
    expect(allChipText).toContain('全部主体');
    expect(wrapper.findAll('.sr-chip').length).toBeGreaterThanOrEqual(11);
    wrapper.unmount();
  });

  it('主体筛选：点击轨道内主体胶囊 → 选中高亮（空语义回写「全部主体」由页面受控）', async () => {
    localStorage.setItem(CONFIRMED_KEY, JSON.stringify(fixture));
    const wrapper = await mountView();

    const entityChip = wrapper.findAll('.bill-rails .sr-chip').find(chip => chip.text().includes('A子公司'));
    expect(entityChip).toBeDefined();
    (entityChip!.element as HTMLButtonElement).click();
    await nextTick();

    const activeChips = wrapper.findAll('.bill-rails .sr-chip.is-active');
    expect(activeChips).toHaveLength(1);
    expect(activeChips[0].text()).toContain('A子公司');
    wrapper.unmount();
  });
});

describe('BillView · 只读查看模式（任务链路进入）', () => {
  beforeEach(() => {
    localStorage.clear();
    if (!window.requestAnimationFrame) {
      window.requestAnimationFrame = callback => window.setTimeout(callback, 0);
    }
  });

  afterEach(() => {
    localStorage.clear();
  });

  it('mode=readonly 时隐藏上传/录入/状态流转/编辑，保留下载与查看', async () => {
    localStorage.setItem(CONFIRMED_KEY, JSON.stringify(fixture));
    const { default: BillView } = await import('./BillView.vue');
    const { routeLocationKey } = await import('vue-router');
    const wrapper = mount(BillView, {
      global: {
        provide: {
          [routeLocationKey as symbol]: { query: { mode: 'readonly' } }
        },
        stubs: {
          AgentRail: true,
          ToastNotice: true,
          RouterLink: { template: '<a><slot /></a>' }
        }
      }
    });
    await nextTick();

    // 页头上传菜单、「手动录入」隐藏
    expect(wrapper.find('.rails-upload').exists()).toBe(false);
    expect(wrapper.find('.bill-actions').exists() ? wrapper.find('.bill-actions').text() : '').not.toContain('手动录入');
    // 台账行内「更新状态 / 编辑」隐藏，「详情 / 展开」保留
    const rowOps = wrapper.findAll('.bill-row-ops button').map(button => button.text());
    expect(rowOps).not.toContain('更新状态');
    expect(rowOps).not.toContain('编辑');
    expect(rowOps).toContain('详情');
    // 快照回滚胶囊隐藏
    expect(wrapper.find('.snap-capsule').exists()).toBe(false);
    // 导出台账（只读能力）保留在页头；回顶按钮在吸顶轨道工具区（随滚动冻结）
    const headerActions = wrapper.find('.bill-actions');
    expect(headerActions.text()).toContain('导出台账');
    expect(headerActions.find('[aria-label="回到顶部"]').exists()).toBe(false);
    expect(wrapper.find('.sr-tools [aria-label="回到顶部"]').exists()).toBe(true);

    wrapper.unmount();
  });

  it('无 mode=readonly 时保持完整功能（对照组）', async () => {
    localStorage.setItem(CONFIRMED_KEY, JSON.stringify(fixture));
    const wrapper = await mountView();

    // 上传 / 导出 / 手动录入位于页头动作区；回顶在吸顶轨道工具区
    const headerActions = wrapper.find('.bill-actions');
    expect(headerActions.find('.rails-upload').exists()).toBe(true);
    expect(headerActions.text()).toContain('手动录入');
    expect(headerActions.text()).toContain('导出台账');
    expect(headerActions.find('[aria-label="回到顶部"]').exists()).toBe(false);
    expect(wrapper.find('.sr-tools [aria-label="回到顶部"]').exists()).toBe(true);
    const rowOps = wrapper.findAll('.bill-row-ops button').map(button => button.text());
    expect(rowOps).toContain('更新状态');
    expect(rowOps).toContain('编辑');

    wrapper.unmount();
  });
});

/* ---------- 票据统计 / 图表联动回归（store 事件驱动 + typeFilter prop 驱动） ---------- */

/** 统计卡测试数据：2 持有 + 1 已兑付（today 2026-08-17，本月均到期）。 */
function statsRecords(): BillRecord[] {
  return [
    { __id: 'r1', holder: '集团本级', billType: 'bank', billNo: 'B1', amount: 100000, issueDate: '2026-01-01', dueDate: '2026-08-20', drawerName: 'D1', payeeName: 'P1', acceptorName: '工行', receiveDate: '2026-01-02', status: 'holding', flowLog: [] },
    { __id: 'r2', holder: '集团本级', billType: 'bank', billNo: 'B2', amount: 200000, issueDate: '2026-01-01', dueDate: '2026-08-10', drawerName: 'D2', payeeName: 'P2', acceptorName: '工行', receiveDate: '2026-01-02', status: 'paid', flowLog: [] },
    { __id: 'r3', holder: 'A子公司', billType: 'commercial', billNo: 'B3', amount: 300000, issueDate: '2026-01-01', dueDate: '2026-08-25', drawerName: 'D3', payeeName: 'P3', acceptorName: '桐昆', receiveDate: '2026-01-02', status: 'holding', flowLog: [] }
  ];
}

/** 图表测试数据：bank 1 条 + commercial 1 条（均持有，4 张图均有数据）。 */
function chartRecords(): BillRecord[] {
  return [
    { __id: 'c1', holder: '集团本级', billType: 'bank', billNo: 'C1', amount: 100000, issueDate: '2026-01-01', dueDate: '2026-08-20', drawerName: 'D1', payeeName: 'P1', acceptorName: '工行', receiveDate: '2026-01-02', status: 'holding', flowLog: [] },
    { __id: 'c2', holder: 'A子公司', billType: 'commercial', billNo: 'C2', amount: 200000, issueDate: '2026-01-01', dueDate: '2026-09-01', drawerName: 'D2', payeeName: 'P2', acceptorName: '桐昆', receiveDate: '2026-01-02', status: 'holding', flowLog: [] }
  ];
}

describe('BillStatsPanel 统计卡联动（store 事件驱动）', () => {
  it('编辑 / 状态流转 / 新增后统计卡实时刷新', async () => {
    const store = createBillStore({ records: statsRecords(), today: '2026-08-17' });
    const wrapper = mount(BillStatsPanel, { props: { store } });
    await nextTick();

    const cards = () => wrapper.findAll('.bill-stat-card').map(card => card.text());
    // 初始：持有 2 张（r1/r3，r2 已兑付不计）；本月待兑付 40 万（r1+r3）
    expect(cards()[0]).toContain('2 张');
    expect(cards()[4]).toContain('40 万');

    // 编辑：r1 票面金额 10 万 → 20 万 → 持有总额 / 待兑付 50 万
    store.updateRecord('r1', { amount: 200000 });
    await nextTick();
    expect(cards()[1]).toContain('50 万');
    expect(cards()[4]).toContain('50 万');

    // 状态流转：r1 持有 → 托收 → 兑付 → 持有 1 张、待兑付 30 万
    store.changeStatus('r1', 'collected');
    store.changeStatus('r1', 'paid');
    await nextTick();
    expect(cards()[0]).toContain('1 张');
    expect(cards()[4]).toContain('30 万');

    // 新增：holding 本月到期 5 万 → 持有 2 张、待兑付 35 万
    store.addRecord({ holder: '集团本级', billType: 'finance', billNo: 'B4', amount: 50000, issueDate: '2026-01-01', dueDate: '2026-08-28', drawerName: 'D4', payeeName: 'P4', acceptorName: '财务公司', receiveDate: '2026-01-02', status: 'holding' });
    await nextTick();
    expect(cards()[0]).toContain('2 张');
    expect(cards()[4]).toContain('35 万');
    wrapper.unmount();
  });
});

describe('BillChartsPanel 图表联动（typeFilter prop 驱动）', () => {
  it('typeFilter 切换后图表重绘：setOption 再次调用', async () => {
    const store = createBillStore({ records: chartRecords(), today: '2026-08-17' });
    chartCalls.setOption.length = 0;
    const wrapper = mount(BillChartsPanel, { props: { store, typeFilter: 'bank' } });
    // 等待异步 init（动态 import vendor-loader + ensureEcharts）与首轮 paint
    await flushPromises();
    await nextTick();
    await flushPromises();
    const before = chartCalls.setOption.length;
    // 4 张图（持票主体 / 类型 / 到期月份 / 承兑人）均有数据 → 各 setOption 一次
    expect(before).toBe(4);

    // 类型过滤切换（响应式 prop）→ 图表重绘
    await wrapper.setProps({ typeFilter: 'commercial' });
    await flushPromises();
    await nextTick();
    await flushPromises();
    expect(chartCalls.setOption.length).toBeGreaterThan(before);
    wrapper.unmount();
  });
});
