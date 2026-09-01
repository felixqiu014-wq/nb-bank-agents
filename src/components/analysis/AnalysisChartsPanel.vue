<template>
  <section ref="rootEl" class="analysis-charts" aria-label="图表分析">
    <div v-if="!charts.length" class="chart-empty chart-empty-block">该模块暂无图表数据</div>
    <div v-else class="analysis-chart-grid" :class="[`analysis-chart-grid--${moduleKey}`, { 'is-cashflow': moduleKey === 'cashflow' }]">
      <section v-for="chart in charts" :key="chart.key" class="panel chart-card analysis-chart-card" :class="`analysis-chart-card--${chart.key}`">
        <div class="chart-head">
          <div>
            <h2>{{ chart.title }}</h2>
            <p>{{ chart.sub }}</p>
          </div>
        </div>
        <div class="chart-body">
          <!-- 统一图表校验层：诊断不通过时展示明确提示，不渲染空白画布。 -->
          <ChartEmptyState v-if="!diagOf(chart).ok" :kind="diagOf(chart).kind" :message="diagOf(chart).message" />
          <div v-else class="chart-box analysis-chart-box" :ref="setChartEl(chart.key)"></div>
        </div>
        <!-- AI 图表分析卡：融入图表下方（PRD 3.1：不设独立 AI 侧边栏） -->
        <p class="chart-insight">{{ chart.insight }}</p>
      </section>
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import type { AnalysisChart, AnalysisModuleKey, AnalysisStore } from '../../types/business-analysis';
import { diagnoseChart, type ChartDiagnosis } from '../../composables/useChartGuard';
import ChartEmptyState, { type ChartEmptyKind } from '../common/ChartEmptyState.vue';

interface EChartsInstance {
  setOption(option: unknown): void;
  resize(): void;
  on(event: string, handler: (params: unknown) => void): void;
  dispose(): void;
}
interface EChartsGlobal { init(el: HTMLElement): EChartsInstance }

const props = defineProps<{ store: AnalysisStore; tick?: number }>();
const emit = defineEmits<{ drilldown: [anomalyKey: string] }>();

const rootEl = ref<HTMLElement | null>(null);
const chartEls = new Map<string, HTMLElement>();
const instances = new Map<string, EChartsInstance>();
let echarts: EChartsGlobal | null = null;
let observer: IntersectionObserver | null = null;
let unsubscribe: (() => void) | null = null;
let inited = false;
let unmounted = false;

const moduleKey = computed<AnalysisModuleKey>(() => {
  void props.tick;
  return props.store.getState().activeModule;
});
const charts = computed<AnalysisChart[]>(() => {
  void props.tick;
  return props.store.getCharts(moduleKey.value);
});

/** 每张图的统一诊断结果，空态组件与 render 共用同一判定。 */
const diags = computed<Map<string, ChartDiagnosis>>(() => {
  const map = new Map<string, ChartDiagnosis>();
  charts.value.forEach(chart => map.set(chart.key, diagnoseChart(chart)));
  return map;
});

function diagOf(chart: AnalysisChart): { ok: boolean; kind?: ChartEmptyKind; message: string } {
  const diag = diags.value.get(chart.key) || diagnoseChart(chart);
  return diag.ok ? { ok: true, message: '' } : diag;
}

const COLORS = ['#ff8503', '#2f6fdd', '#16853a', '#8a5cf6', '#c8932a', '#d14'];

function setChartEl(key: string) {
  return (el: unknown) => {
    if (el instanceof HTMLElement) chartEls.set(key, el);
    else chartEls.delete(key);
  };
}

const AXIS_LABEL = { fontSize: 10 };

function buildOption(chart: AnalysisChart): unknown {
  const legend = chart.series && chart.series.length > 1 ? { top: 0, textStyle: { fontSize: 10 } } : undefined;
  if (chart.type === 'radar') {
    return {
      tooltip: {},
      legend: { top: 0, textStyle: { fontSize: 10 } },
      radar: {
        indicator: (chart.indicators || []).map(name => ({ name })),
        radius: '62%',
        axisName: { fontSize: 10, color: '#8f8674' }
      },
      series: [{
        type: 'radar',
        data: (chart.series || []).map((serie, index) => ({
          name: serie.name,
          value: serie.values,
          itemStyle: { color: COLORS[index % COLORS.length] },
          areaStyle: { opacity: 0.12 }
        }))
      }]
    };
  }
  if (chart.type === 'barLine') {
    return {
      tooltip: { trigger: 'axis' },
      legend: { top: 0, textStyle: { fontSize: 10 } },
      grid: { left: 8, right: 12, top: 30, bottom: 8, containLabel: true },
      xAxis: { type: 'category', data: chart.categories, axisLabel: AXIS_LABEL },
      yAxis: [
        { type: 'value', axisLabel: AXIS_LABEL },
        { type: 'value', axisLabel: AXIS_LABEL, splitLine: { show: false } }
      ],
      series: [
        { name: chart.bar?.name, type: 'bar', data: chart.bar?.values, itemStyle: { color: COLORS[0] }, barMaxWidth: 26 },
        { name: chart.line?.name, type: 'line', yAxisIndex: 1, data: chart.line?.values, itemStyle: { color: COLORS[1] }, smooth: true }
      ]
    };
  }
  if (chart.type === 'stackBar') {
    return {
      tooltip: { trigger: 'axis' },
      legend: { top: 0, textStyle: { fontSize: 10 } },
      grid: { left: 8, right: 12, top: 30, bottom: 8, containLabel: true },
      xAxis: { type: 'category', data: chart.categories, axisLabel: AXIS_LABEL },
      yAxis: { type: 'value', axisLabel: AXIS_LABEL },
      series: (chart.series || []).map((serie, index) => ({
        name: serie.name,
        type: 'bar',
        stack: 'total',
        data: serie.values,
        itemStyle: { color: COLORS[index % COLORS.length] },
        barMaxWidth: 30
      }))
    };
  }
  if (chart.type === 'hbar') {
    return {
      tooltip: { trigger: 'axis' },
      grid: { left: 8, right: 30, top: 12, bottom: 8, containLabel: true },
      xAxis: { type: 'value', axisLabel: AXIS_LABEL },
      yAxis: { type: 'category', data: chart.categories, axisLabel: { ...AXIS_LABEL, width: 90, overflow: 'truncate' } },
      series: (chart.series || []).map(serie => ({
        name: serie.name,
        type: 'bar',
        data: serie.values,
        itemStyle: { color: COLORS[3] },
        barMaxWidth: 18,
        label: chart.extra
          ? { show: true, position: 'right', fontSize: 10, formatter: (params: { dataIndex: number }) => `回款率 ${chart.extra?.['回款率']?.[params.dataIndex] || '--'}` }
          : undefined
      }))
    };
  }
  if (chart.type === 'line') {
    return {
      tooltip: { trigger: 'axis' },
      legend,
      grid: { left: 8, right: 12, top: 30, bottom: 8, containLabel: true },
      xAxis: { type: 'category', data: chart.categories, axisLabel: AXIS_LABEL },
      yAxis: { type: 'value', axisLabel: AXIS_LABEL },
      series: (chart.series || []).map((serie, index) => ({
        name: serie.name,
        type: 'line',
        data: serie.values,
        smooth: true,
        symbolSize: 6,
        itemStyle: { color: COLORS[index % COLORS.length] },
        areaStyle: (chart.series || []).length === 1 ? { opacity: 0.1 } : undefined
      }))
    };
  }
  // 普通分组柱状图
  return {
    tooltip: { trigger: 'axis' },
    legend,
    grid: { left: 8, right: 12, top: 30, bottom: 8, containLabel: true },
    xAxis: { type: 'category', data: chart.categories, axisLabel: AXIS_LABEL },
    yAxis: { type: 'value', axisLabel: AXIS_LABEL },
    series: (chart.series || []).map((serie, index) => ({
      name: serie.name,
      type: 'bar',
      data: serie.values,
      itemStyle: { color: COLORS[index % COLORS.length] },
      barMaxWidth: 22
    }))
  };
}

/** 点击图表元素 → 优先穿透系列对应异动，无法匹配时回退模块第一条异动。 */
function bindClick(instance: EChartsInstance, chart: AnalysisChart): void {
  instance.on('click', (params: unknown) => {
    const seriesName = (params as { seriesName?: string } | undefined)?.seriesName;
    const key = (seriesName && chart.drilldownSeries?.[seriesName]) || chart.anomalyKey;
    if (key && props.store.getAnomaly(key)) {
      emit('drilldown', key);
      return;
    }
    const fallback = props.store.getAnomalies(moduleKey.value)[0];
    if (fallback) emit('drilldown', fallback.key);
  });
}

let renderRetryScheduled = false;

function render(): void {
  if (!echarts || unmounted) return;
  // 模块切换后先清掉不再存在的实例
  const aliveKeys = new Set(charts.value.map(chart => chart.key));
  [...instances.entries()].forEach(([key, instance]) => {
    if (!aliveKeys.has(key)) {
      instance.dispose();
      instances.delete(key);
    }
  });
  let missingEl = false;
  charts.value.forEach(chart => {
    const diagnosis = diagOf(chart);
    if (!diagnosis.ok) {
      const staleInstance = instances.get(chart.key);
      staleInstance?.dispose();
      instances.delete(chart.key);
      return;
    }
    const el = chartEls.get(chart.key);
    if (!el) {
      missingEl = true;
      return;
    }
    let instance = instances.get(chart.key);
    if (!instance) {
      instance = echarts!.init(el);
      bindClick(instance, chart);
      instances.set(chart.key, instance);
    }
    instance.setOption(buildOption(chart));
  });
  if (missingEl && !renderRetryScheduled) {
    renderRetryScheduled = true;
    void nextTick(() => {
      renderRetryScheduled = false;
      if (!unmounted) render();
    });
  }
}

async function init(): Promise<void> {
  if (inited) return;
  inited = true;
  const { ensureEcharts } = await import('../../utils/vendor-loader');
  await ensureEcharts();
  if (unmounted) return;
  echarts = window.echarts || null;
  render();
  unsubscribe = props.store.subscribe(() => render());
}

watch(charts, () => render(), { flush: 'post' });

function handleResize(): void {
  instances.forEach(instance => instance.resize());
}

onMounted(() => {
  if (typeof IntersectionObserver === 'undefined' || !rootEl.value) {
    void init();
    return;
  }
  observer = new IntersectionObserver(entries => {
    if (entries.some(entry => entry.isIntersecting)) {
      observer?.disconnect();
      observer = null;
      void init();
    }
  }, { rootMargin: '400px' });
  observer.observe(rootEl.value);
  window.addEventListener('resize', handleResize);
});

onBeforeUnmount(() => {
  unmounted = true;
  observer?.disconnect();
  unsubscribe?.();
  window.removeEventListener('resize', handleResize);
  instances.forEach(instance => instance.dispose());
  instances.clear();
});
</script>
