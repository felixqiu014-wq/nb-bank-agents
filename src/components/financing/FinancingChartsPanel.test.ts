// FinancingChartsPanel 图表渲染测试：
// ① 挂载后「数据就绪即初始化」路径（无 IntersectionObserver 兜底）5 张图全部初始化，
//    外币到期分布图 ChartGuard 通过（无空态占位）且渲染真实数据（非 renderEmpty 空态）；
// ② useFinancingCharts.renderMaturityChart 外币数据非 0 时不走 renderEmpty（series 有非 0 柱）。

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';
import { ref } from 'vue';
import fixture from '../../../tests/fixtures/financing/standard-dataset.json';
import { agentData } from '../../domain/agent-data';
import { buildFinancingLedgerTabs } from '../../services/financing/financing-ledger-template';
import { createFinancingStore } from '../../services/financing/financing-store';
import { useFinancingCharts } from '../../composables/financing/useFinancingCharts';
import FinancingChartsPanel from './FinancingChartsPanel.vue';

interface RenderedOption {
  label: string;
  option: { series?: Array<{ name?: string; type?: string; data?: unknown[] }>; graphic?: Array<{ style?: { text?: string } }> } | null;
}

describe('FinancingChartsPanel 图表渲染', () => {
  beforeEach(() => {
    localStorage.clear();
    // 强制走「数据就绪即初始化」路径（jsdom 无 IntersectionObserver）。
    vi.stubGlobal('IntersectionObserver', undefined);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    localStorage.clear();
  });

  function createStore() {
    const model = agentData.buildFinancingModel(fixture, { today: '2026-07-29' });
    return createFinancingStore({
      tabs: buildFinancingLedgerTabs(),
      model,
      dataset: fixture,
      sourceType: 'review-dataset',
      today: '2026-07-29'
    });
  }

  function stubEcharts(): { rendered: RenderedOption[]; initMock: ReturnType<typeof vi.fn> } {
    const rendered: RenderedOption[] = [];
    const initMock = vi.fn((element: HTMLElement) => {
      const label = element?.closest('.chart-card')?.getAttribute('aria-label') || '';
      const instance = { setOption: vi.fn(), resize: vi.fn(), dispose: vi.fn() };
      (instance.setOption as ReturnType<typeof vi.fn>).mockImplementation((option: unknown) => {
        rendered[rendered.length - 1].option = option as RenderedOption['option'];
      });
      rendered.push({ label, option: null });
      return instance;
    });
    vi.stubGlobal('echarts', {
      init: initMock,
      getInstanceByDom: vi.fn(() => null)
    });
    return { rendered, initMock };
  }

  it('挂载后数据就绪即初始化：外币到期分布图 ChartGuard 通过且渲染真实数据（非空态）', async () => {
    const { rendered, initMock } = stubEcharts();
    const wrapper = mount(FinancingChartsPanel, { props: { store: createStore() } });
    await flushPromises();

    // 5 张图均无空态占位（ChartGuard 全部通过），均挂载 chart-box。
    expect(wrapper.findAll('.chart-empty-state')).toHaveLength(0);
    expect(wrapper.findAll('.chart-box')).toHaveLength(5);
    expect(initMock).toHaveBeenCalledTimes(5);

    // 「未来半年融资到期分布图 · 外币」渲染真实堆叠柱（外币贷款/国际证/押汇 + 到期合计折线），
    // 数值非 0，且无 graphic 占位（不是 renderEmpty 空态）。
    const foreign = rendered.find(item => item.label === '未来半年融资到期分布图-外币');
    expect(foreign?.option?.graphic ?? []).toHaveLength(0);
    const series = foreign?.option?.series || [];
    const foreignBars = series.filter(item => item.type === 'bar');
    expect(foreignBars.length).toBeGreaterThanOrEqual(3);
    const values = foreignBars.flatMap(item => (item.data || []).map(Number));
    expect(values.some(value => value > 0)).toBe(true);

    // 本币图同理：有到期合计折线且数值非 0。
    const local = rendered.find(item => item.label === '未来半年融资到期分布图-本币');
    const localValues = (local?.option?.series || []).flatMap(item => (item.data || []).map(Number));
    expect(localValues.some(value => value > 0)).toBe(true);

    wrapper.unmount();
  });

  it('useFinancingCharts.renderMaturityChart：外币数据非 0 时不走 renderEmpty', async () => {
    const { rendered, initMock } = stubEcharts();
    const store = createStore();
    const localEl = ref<HTMLElement | null>(document.createElement('div'));
    const foreignEl = ref<HTMLElement | null>(document.createElement('div'));
    const charts = useFinancingCharts({
      store,
      exposureEl: ref(null),
      companyEl: ref(null),
      interestEl: ref(null),
      maturityLocalEl: localEl,
      maturityForeignEl: foreignEl
    });

    await charts.init();

    // 只渲染了两张到期分布图（其余 element 为 null 不 init）。
    expect(initMock).toHaveBeenCalledTimes(2);
    expect(rendered[1].option?.graphic ?? []).toHaveLength(0);

    const foreignSeries = rendered[1].option?.series || [];
    const totals = foreignSeries.find(item => item.name === '到期合计');
    expect((totals?.data || []).some(value => Number(value) > 0)).toBe(true);

    charts.dispose();
  });
});
