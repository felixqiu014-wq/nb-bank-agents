<template>
  <section ref="rootEl" class="analysis-charts" aria-label="图表分析">
    <div class="analysis-chart-grid" :class="{ 'is-cashflow': moduleKey === 'cashflow' }">
      <section v-for="chart in charts" :key="chart.key" class="panel chart-card analysis-chart-card">
        <div class="chart-head">
          <div>
            <h2>{{ chart.title }}</h2>
            <p>{{ chart.sub }}</p>
          </div>
        </div>
        <div class="chart-body"><div class="chart-box analysis-chart-box" :ref="setChartEl(chart.key)"></div></div>
        <!-- AI 图表分析卡：融入图表下方（PRD 3.1：不设独立 AI 侧边栏） -->
        <p class="chart-insight">{{ chart.insight }}</p>
      </section>
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import type { AnalysisChart, AnalysisModuleKey, AnalysisStore } from '../../types/business-analysis';
import { createChartTooltip, formatCompactChartTooltip, formatRadarChartTooltip } from '../../utils/chart-tooltip';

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
let renderGeneration = 0;
let disposed = false;

const moduleKey = computed<AnalysisModuleKey>(() => {
  void props.tick;
  return props.store.getState().activeModule;
});
const charts = computed<AnalysisChart[]>(() => {
  void props.tick;
  return props.store.getCharts(moduleKey.value);
});

const COLORS = ['#ff8503', '#2f6fdd', '#16853a', '#8a5cf6', '#c8932a', '#d14'];

function setChartEl(key: string) {
  return (el: unknown) => {
    if (el instanceof HTMLElement) chartEls.set(key, el);
    else chartEls.delete(key);
  };
}

const AXIS_LABEL = { fontSize: 10 };

function chartTooltip(chart: AnalysisChart, trigger: 'axis' | 'item' = 'axis'): Record<string, unknown> {
  const formatter = chart.type === 'radar'
    ? (params: unknown) => formatRadarChartTooltip(params, chart.indicators || [])
    : formatCompactChartTooltip;
  return createChartTooltip(trigger, formatter, chartEls.get(chart.key) || null);
}

function buildOption(chart: AnalysisChart): unknown {
  const legend = chart.series && chart.series.length > 1 ? { top: 0, textStyle: { fontSize: 10 } } : undefined;
  if (chart.type === 'radar') {
    return {
      tooltip: chartTooltip(chart, 'item'),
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
      tooltip: chartTooltip(chart),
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
      tooltip: chartTooltip(chart),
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
      tooltip: chartTooltip(chart),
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
      tooltip: chartTooltip(chart),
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
    tooltip: chartTooltip(chart),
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

/** 点击图表元素 → 打开当前模块的重点异动穿透（PRD 6.2 统一异常穿透路径）。 */
function bindClick(instance: EChartsInstance): void {
  instance.on('click', () => {
    const anomaly = props.store.getAnomalies(moduleKey.value)[0];
    if (anomaly) emit('drilldown', anomaly.key);
  });
}

function render(): void {
  if (!echarts) return;
  // 模块切换后先清掉不再存在的实例
  const aliveKeys = new Set(charts.value.map(chart => chart.key));
  [...instances.entries()].forEach(([key, instance]) => {
    if (!aliveKeys.has(key)) {
      instance.dispose();
      instances.delete(key);
    }
  });
  charts.value.forEach(chart => {
    const el = chartEls.get(chart.key);
    if (!el) return;
    let instance = instances.get(chart.key);
    if (!instance) {
      instance = echarts!.init(el);
      bindClick(instance);
      instances.set(chart.key, instance);
    }
    instance.setOption(buildOption(chart));
  });
}

function scheduleRender(): void {
  const generation = ++renderGeneration;
  void nextTick().then(() => {
    if (disposed || generation !== renderGeneration) return;
    render();
  });
}

async function init(): Promise<void> {
  if (inited) return;
  inited = true;
  const { ensureEcharts } = await import('../../utils/vendor-loader');
  await ensureEcharts();
  echarts = window.echarts || null;
  await nextTick();
  render();
  unsubscribe = props.store.subscribe(() => scheduleRender());
}

watch(charts, () => scheduleRender(), { flush: 'post' });

function handleResize(): void {
  instances.forEach(instance => instance.resize());
}

onMounted(() => {
  disposed = false;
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
  disposed = true;
  renderGeneration += 1;
  observer?.disconnect();
  unsubscribe?.();
  window.removeEventListener('resize', handleResize);
  instances.forEach(instance => instance.dispose());
  instances.clear();
});
</script>
