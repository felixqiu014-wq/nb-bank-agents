<template>
  <section ref="rootEl" class="panel chart-card bill-charts" aria-label="票据统计图表">
    <div class="section-head">
      <div>
        <h2>统计分析图表</h2>
        <p>按持票主体 / 票据类型 / 到期月份 / 承兑行汇总</p>
      </div>
    </div>
    <div class="bill-chart-grid">
      <div class="bill-chart-item">
        <h3>按持票主体汇总</h3>
        <ChartEmptyState v-if="!diagOf(0).ok" :kind="diagOf(0).kind" :message="diagOf(0).message" />
        <div v-else class="chart-box" ref="holderEl"></div>
      </div>
      <div class="bill-chart-item">
        <h3>按票据类型分布</h3>
        <ChartEmptyState v-if="!diagOf(1).ok" :kind="diagOf(1).kind" :message="diagOf(1).message" />
        <div v-else class="chart-box" ref="typeEl"></div>
      </div>
      <div class="bill-chart-item">
        <h3>未来 6 个月到期分布</h3>
        <ChartEmptyState v-if="!diagOf(2).ok" :kind="diagOf(2).kind" :message="diagOf(2).message" />
        <div v-else class="chart-box" ref="monthEl"></div>
      </div>
      <div class="bill-chart-item">
        <h3>按承兑人汇总（Top 8）</h3>
        <ChartEmptyState v-if="!diagOf(3).ok" :kind="diagOf(3).kind" :message="diagOf(3).message" />
        <div v-else class="chart-box" ref="acceptorEl"></div>
      </div>
    </div>
  </section>
</template>

<script setup lang="ts">
import { nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import type { BillStore, BillType } from '../../types/bill';
import { BILL_TYPE_LABELS } from '../../types/bill';
import { diagnoseChart, type ChartDiagnosis } from '../../composables/useChartGuard';
import ChartEmptyState, { type ChartEmptyKind } from '../common/ChartEmptyState.vue';

interface EchartsInstance { setOption(option: unknown): void; resize(): void; dispose(): void }
interface EchartsApi { init(el: HTMLElement): EchartsInstance }

const props = defineProps<{ store: BillStore; typeFilter?: BillType }>();
const rootEl = ref<HTMLElement | null>(null);
const holderEl = ref<HTMLElement | null>(null);
const typeEl = ref<HTMLElement | null>(null);
const monthEl = ref<HTMLElement | null>(null);
const acceptorEl = ref<HTMLElement | null>(null);
let echarts: EchartsApi | null = null;
/** 每个图表槽位：el 为当前 DOM 节点，instance 为绑定其上的 ECharts 实例。
 *  空态/诊断恢复导致 el 变更时销毁重建，避免实例绑定已移除节点导致图表空白。 */
interface ChartSlot { el: HTMLElement | null; instance: EchartsInstance | null }
const slots: ChartSlot[] = [
  { el: null, instance: null },
  { el: null, instance: null },
  { el: null, instance: null },
  { el: null, instance: null }
];
let observer: IntersectionObserver | null = null;
let unsubscribe: (() => void) | null = null;
let inited = false;

const COLORS = ['#ff8503', '#2f6fdd', '#16853a', '#8a5cf6', '#d14', '#c8932a', '#57606a', '#0f9b8e'];

/* ---------- 统一图表校验层（ChartGuard）：每张图渲染前诊断，不通过显示 ChartEmptyState ---------- */

/** 当前诊断结果（ref：store 事件驱动更新，模板据此切换空态/画布）。 */
const diagStates = ref<ChartDiagnosis[]>(buildChartData().diags);

function isDiagOk(diag: ChartDiagnosis | undefined): boolean {
  return !diag || diag.ok;
}

/** 模板友好的诊断读取：未命中视为通过。 */
function diagOf(index: number): { ok: boolean; kind?: ChartEmptyKind; message: string } {
  const diag = diagStates.value[index];
  if (diag && !diag.ok) return diag;
  return { ok: true, message: '' };
}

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

/** 构建 4 张图的渲染 option 与诊断结果（同一数据源，保证诊断与渲染一致）。 */
function buildChartData(): { options: unknown[]; diags: ChartDiagnosis[] } {
  // B03 子层联动：类型过滤由页面 railActive 传入，与台账/统计/预警同源。
  const records = props.store
    .filteredRecords()
    .filter(record => !props.typeFilter || record.billType === props.typeFilter);
  const alive = records.filter(record => record.status !== 'paid');

  const holderRows = groupSum(alive, 'holder');

  const typeMap = new Map<string, number>();
  alive.forEach(record => {
    const label = BILL_TYPE_LABELS[record.billType];
    typeMap.set(label, (typeMap.get(label) || 0) + record.amount / 10000);
  });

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

  const acceptorRows = groupSum(alive, 'acceptorName').sort((a, b) => b[1] - a[1]).slice(0, 8);

  // 诊断输入（与各 option 同源）
  const diags = [
    diagnoseChart({
      title: '按持票主体汇总',
      categories: holderRows.map(row => row[0]),
      series: [
        { name: '金额(万)', values: holderRows.map(row => row[1]) },
        { name: '张数', values: holderRows.map(row => row[2]) }
      ]
    }),
    diagnoseChart({
      title: '按票据类型分布',
      categories: [...typeMap.keys()],
      series: [{ name: '金额(万)', values: [...typeMap.values()] }]
    }),
    diagnoseChart({
      title: '未来 6 个月到期分布',
      categories: months,
      series: [
        { name: '到期金额(万)', values: monthAmount },
        { name: '到期张数', values: monthCount }
      ]
    }),
    diagnoseChart({
      title: '按承兑人汇总（Top 8）',
      categories: acceptorRows.map(row => row[0]),
      series: [{ name: '金额(万)', values: acceptorRows.map(row => row[1]) }]
    })
  ];

  const holderOption = {
    tooltip: { trigger: 'axis' },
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

  const typeOption = {
    tooltip: { trigger: 'item', formatter: '{b}：{c} 万（{d}%）' },
    legend: { bottom: 0, textStyle: { fontSize: 10 } },
    series: [{
      type: 'pie',
      radius: ['38%', '62%'],
      label: { fontSize: 10, formatter: '{b}\n{c} 万' },
      data: [...typeMap.entries()].map(([name, value], index) => ({ name, value: Math.round(value), itemStyle: { color: COLORS[index % COLORS.length] } }))
    }]
  };

  const monthOption = {
    tooltip: { trigger: 'axis' },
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

  const acceptorOption = {
    tooltip: { trigger: 'axis' },
    grid: { left: 8, right: 24, top: 12, bottom: 8, containLabel: true },
    xAxis: { type: 'value', name: '万元', axisLabel: { fontSize: 10 } },
    yAxis: { type: 'category', data: acceptorRows.map(row => row[0]), axisLabel: { fontSize: 10, width: 130, overflow: 'truncate' } },
    series: [{ name: '金额(万)', type: 'bar', data: acceptorRows.map(row => Math.round(row[1])), itemStyle: { color: COLORS[3] } }]
  };

  return { options: [holderOption, typeOption, monthOption, acceptorOption], diags };
}

function render(): void {
  if (!echarts) return;
  const { options, diags } = buildChartData();
  diagStates.value = diags;
  // 空态/画布分支由 diagStates 驱动切换：等 DOM 就绪（nextTick）后再绑定实例并下刷 option，
  // 避免过滤切换 / 诊断恢复时实例绑定已移除节点导致图表空白。
  void nextTick(() => paint(options, diags));
}

/** 绑定 / 更新 4 个图表实例（DOM 已按 diagStates 就绪后调用）。 */
function paint(options: unknown[], diags: ChartDiagnosis[]): void {
  const els = [holderEl.value, typeEl.value, monthEl.value, acceptorEl.value];
  slots.forEach((slot, index) => {
    const el = els[index];
    // 空态/诊断不通过：元素不存在（或即将被移除），销毁实例避免绑定已移除 DOM。
    if (!el || !isDiagOk(diags[index])) {
      slot.instance?.dispose();
      slot.instance = null;
      slot.el = null;
      return;
    }
    // 诊断恢复后 chart-box 重新挂载（新 DOM）：销毁旧实例后重建。
    if (slot.el !== el) {
      slot.instance?.dispose();
      slot.instance = null;
      slot.el = el;
    }
    if (!slot.instance) slot.instance = echarts!.init(el);
    slot.instance.setOption(options[index]);
  });
}

/* ---------- 过滤条件驱动（回归：activeType/typeFilter 切换后图表不刷新） ----------
 * store 数据变化由 subscribe(render) 驱动；typeFilter 为响应式 prop，此处 watch 补齐 prop 驱动源。 */
watch(() => props.typeFilter, () => render());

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
  slots.forEach(slot => slot.instance?.resize());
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
  slots.forEach(slot => slot.instance?.dispose());
  slots.forEach(slot => { slot.instance = null; slot.el = null; });
});
</script>
