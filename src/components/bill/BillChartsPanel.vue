<template>
  <section ref="rootEl" class="panel chart-card bill-charts" aria-label="票据统计图表">
    <div class="section-head">
      <div>
        <h2>统计分析图表</h2>
        <p>按持票主体 / 票据类型 / 到期月份 / 承兑行汇总</p>
      </div>
    </div>
    <div class="bill-chart-grid">
      <div class="bill-chart-item"><h3>按持票主体汇总</h3><div class="chart-box" ref="holderEl"></div></div>
      <div class="bill-chart-item"><h3>按票据类型分布</h3><div class="chart-box" ref="typeEl"></div></div>
      <div class="bill-chart-item"><h3>未来 6 个月到期分布</h3><div class="chart-box" ref="monthEl"></div></div>
      <div class="bill-chart-item"><h3>按承兑行汇总（Top 8）</h3><div class="chart-box" ref="acceptorEl"></div></div>
    </div>
  </section>
</template>

<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue';
import type { BillStore } from '../../types/bill';
import { BILL_TYPE_LABELS } from '../../types/bill';
import { createChartTooltip, formatCompactChartTooltip } from '../../utils/chart-tooltip';

const props = defineProps<{ store: BillStore }>();
const rootEl = ref<HTMLElement | null>(null);
const holderEl = ref<HTMLElement | null>(null);
const typeEl = ref<HTMLElement | null>(null);
const monthEl = ref<HTMLElement | null>(null);
const acceptorEl = ref<HTMLElement | null>(null);
interface EchartsInstance { setOption(option: unknown): void; resize(): void; dispose(): void }
interface EchartsApi { init(el: HTMLElement): EchartsInstance }
let echarts: EchartsApi | null = null;
let instances: EchartsInstance[] = [];
let observer: IntersectionObserver | null = null;
let unsubscribe: (() => void) | null = null;
let inited = false;

const COLORS = ['#ff8503', '#2f6fdd', '#16853a', '#8a5cf6', '#d14', '#c8932a', '#57606a', '#0f9b8e'];

function groupSum(records: ReturnType<BillStore['filteredRecords']>, key: 'holder' | 'acceptorName'): Array<[string, number, number]> {
  const map = new Map<string, { amount: number; count: number }>();
  records.forEach(record => {
    const name = record[key] || '未识别';
    const item = map.get(name) || { amount: 0, count: 0 };
    item.amount += record.amount || 0;
    item.count += 1;
    map.set(name, item);
  });
  return [...map.entries()].map(([name, item]) => [name, item.amount / 10000, item.count] as [string, number, number]);
}

function buildOptions(): unknown[] {
  const records = props.store.filteredRecords();
  const alive = records.filter(record => record.status !== 'paid');

  const holderRows = groupSum(alive, 'holder');
  const holderOption = {
    tooltip: createChartTooltip('axis', formatCompactChartTooltip, holderEl.value),
    grid: { left: 8, right: 16, top: 28, bottom: 8, containLabel: true },
    legend: { top: 0, textStyle: { fontSize: 10 } },
    xAxis: { type: 'category', data: holderRows.map(row => row[0]), axisLabel: { fontSize: 10 } },
    yAxis: [
      { type: 'value', name: '万元', axisLabel: { fontSize: 10 } },
      { type: 'value', name: '张数', axisLabel: { fontSize: 10 } }
    ],
    series: [
      { name: '金额(万)', type: 'bar', data: holderRows.map(row => Math.round(row[1])), itemStyle: { color: COLORS[0] } },
      { name: '张数', type: 'line', yAxisIndex: 1, data: holderRows.map(row => row[2]), itemStyle: { color: COLORS[1] } }
    ]
  };

  const typeMap = new Map<string, number>();
  alive.forEach(record => {
    const label = BILL_TYPE_LABELS[record.billType];
    typeMap.set(label, (typeMap.get(label) || 0) + record.amount / 10000);
  });
  const typeOption = {
    tooltip: createChartTooltip('item', params => formatCompactChartTooltip(params, { valueLabel: '金额', valueSuffix: ' 万' }), typeEl.value),
    legend: { bottom: 0, textStyle: { fontSize: 10 } },
    series: [{
      type: 'pie',
      radius: ['38%', '62%'],
      label: { fontSize: 10, formatter: '{b}\n{c} 万' },
      data: [...typeMap.entries()].map(([name, value], index) => ({ name, value: Math.round(value), itemStyle: { color: COLORS[index % COLORS.length] } }))
    }]
  };

  const today = props.store.getState().today;
  const months: string[] = [];
  {
    const [year, month] = today.slice(0, 7).split('-').map(Number);
    for (let index = 0; index < 6; index += 1) {
      const total = month - 1 + index;
      months.push(`${year + Math.floor(total / 12)}-${String((total % 12) + 1).padStart(2, '0')}`);
    }
  }
  const monthCount = months.map(m => alive.filter(record => record.dueDate.startsWith(m)).length);
  const monthAmount = months.map(m => Math.round(alive.filter(record => record.dueDate.startsWith(m)).reduce((sum, record) => sum + record.amount, 0) / 10000));
  const monthOption = {
    tooltip: createChartTooltip('axis', formatCompactChartTooltip, monthEl.value),
    grid: { left: 8, right: 16, top: 28, bottom: 8, containLabel: true },
    legend: { top: 0, textStyle: { fontSize: 10 } },
    xAxis: { type: 'category', data: months, axisLabel: { fontSize: 10 } },
    yAxis: [
      { type: 'value', name: '万元', axisLabel: { fontSize: 10 } },
      { type: 'value', name: '张数', axisLabel: { fontSize: 10 } }
    ],
    series: [
      { name: '到期金额(万)', type: 'bar', data: monthAmount, itemStyle: { color: COLORS[2] } },
      { name: '到期张数', type: 'line', yAxisIndex: 1, data: monthCount, itemStyle: { color: COLORS[0] } }
    ]
  };

  const acceptorRows = groupSum(alive, 'acceptorName').sort((a, b) => b[1] - a[1]).slice(0, 8);
  const acceptorOption = {
    tooltip: createChartTooltip('axis', formatCompactChartTooltip, acceptorEl.value),
    grid: { left: 8, right: 24, top: 12, bottom: 8, containLabel: true },
    xAxis: { type: 'value', name: '万元', axisLabel: { fontSize: 10 } },
    yAxis: { type: 'category', data: acceptorRows.map(row => row[0]), axisLabel: { fontSize: 10, width: 130, overflow: 'truncate' } },
    series: [{ name: '金额(万)', type: 'bar', data: acceptorRows.map(row => Math.round(row[1])), itemStyle: { color: COLORS[3] } }]
  };

  return [holderOption, typeOption, monthOption, acceptorOption];
}

function render(): void {
  if (!echarts) return;
  const els = [holderEl.value, typeEl.value, monthEl.value, acceptorEl.value];
  const options = buildOptions();
  if (!instances.length) {
    instances = els.filter((el): el is HTMLElement => Boolean(el)).map(el => echarts!.init(el));
  }
  instances.forEach((instance, index) => instance.setOption(options[index]));
}

async function init(): Promise<void> {
  if (inited) return;
  inited = true;
  const { ensureEcharts } = await import('../../utils/vendor-loader');
  await ensureEcharts();
  echarts = window.echarts as unknown as EchartsApi;
  render();
  unsubscribe = props.store.subscribe(() => render());
}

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
  observer?.disconnect();
  unsubscribe?.();
  window.removeEventListener('resize', handleResize);
  instances.forEach(instance => instance.dispose());
  instances = [];
});
</script>
