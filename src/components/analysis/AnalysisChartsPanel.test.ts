import { nextTick, ref } from 'vue';
import { mount } from '@vue/test-utils';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AnalysisChart, AnalysisModuleKey, AnalysisStore, AnalysisStoreEvent, AnalysisStoreState } from '../../types/business-analysis';

const ensureEcharts = vi.hoisted(() => vi.fn(async () => {
  window.echarts = {
    init(element: HTMLElement) {
      const canvas = document.createElement('canvas');
      element.appendChild(canvas);
      return {
        setOption: vi.fn(),
        resize: vi.fn(),
        on: vi.fn(),
        dispose: () => canvas.remove()
      };
    }
  } as unknown as typeof window.echarts;
}));

vi.mock('../../utils/vendor-loader', () => ({ ensureEcharts }));

const chart = (key: string): AnalysisChart => ({
  key,
  type: 'bar',
  title: key,
  sub: '',
  categories: ['A'],
  series: [{ name: '值', values: [1] }],
  insight: ''
});

function createStore() {
  const state: AnalysisStoreState = {
    model: null,
    scope: 'group',
    activeModule: 'finance',
    manualMetrics: {}
  };
  const charts: Record<AnalysisModuleKey, AnalysisChart[]> = {
    finance: [chart('finance-1'), chart('finance-2'), chart('finance-3')],
    revenue: [chart('revenue-1'), chart('revenue-2'), chart('revenue-3'), chart('revenue-4')],
    cost: [chart('cost-1'), chart('cost-2'), chart('cost-3')],
    cashflow: [chart('cashflow-1'), chart('cashflow-2'), chart('cashflow-3')]
  };
  let listener: ((nextState: AnalysisStoreState, event: AnalysisStoreEvent) => void) | null = null;
  const store = {
    getState: () => state,
    subscribe: (nextListener: (nextState: AnalysisStoreState, event: AnalysisStoreEvent) => void) => {
      listener = nextListener;
      return () => { listener = null; };
    },
    setScope: vi.fn(),
    setActiveModule: (module: AnalysisModuleKey) => {
      state.activeModule = module;
      listener?.(state, { type: 'module-change' });
    },
    applyManualMetric: vi.fn(),
    getModule: vi.fn(),
    getCharts: (module: AnalysisModuleKey) => charts[module],
    getAnomalies: () => [],
    getAnomaly: vi.fn(),
    refresh: vi.fn()
  } as unknown as AnalysisStore;
  return { store, setActiveModule: (module: AnalysisModuleKey) => store.setActiveModule(module) };
}

describe('AnalysisChartsPanel', () => {
  beforeEach(() => {
    window.echarts = undefined;
    vi.stubGlobal('IntersectionObserver', class {
      private readonly callback: IntersectionObserverCallback;
      constructor(callback: IntersectionObserverCallback) { this.callback = callback; }
      observe(): void { this.callback([{ isIntersecting: true } as IntersectionObserverEntry], this as unknown as IntersectionObserver); }
      disconnect(): void {}
    });
    ensureEcharts.mockClear();
  });

  it('连续切换四个模块后，每个模块的图表都完成初始化', async () => {
    const { default: AnalysisChartsPanel } = await import('./AnalysisChartsPanel.vue');
    const { store, setActiveModule } = createStore();
    const tick = ref(0);
    const wrapper = mount(AnalysisChartsPanel, {
      props: { store, tick: tick.value },
      global: { stubs: { } }
    });

    await new Promise(resolve => setTimeout(resolve, 30));
    await nextTick();
    await nextTick();
    expect(ensureEcharts).toHaveBeenCalled();
    expect(wrapper.findAll('canvas')).toHaveLength(3);

    for (const module of ['revenue', 'cost', 'cashflow', 'finance'] as AnalysisModuleKey[]) {
      setActiveModule(module);
      tick.value += 1;
      await wrapper.setProps({ tick: tick.value });
      await nextTick();
      await nextTick();
      expect(wrapper.findAll('canvas')).toHaveLength(module === 'revenue' ? 4 : 3);
    }

    wrapper.unmount();
  });
});
