<template>
    <!-- F-07 未来半年融资到期分布图（本币） → chartsRoot 观察此首卡，进入图表区前即预加载 -->
    <section ref="chartsRoot" class="panel chart-card" aria-label="未来半年融资到期分布图-本币">
      <div class="chart-head">
        <div>
          <h2>未来半年融资到期分布图 · 本币</h2>
          <p>单位：万元 · 从下个月起 6 个月</p>
        </div>
      </div>
      <div class="chart-body">
        <ChartEmptyState v-if="!diagOf('maturityLocal').ok" :kind="diagOf('maturityLocal').kind" :message="diagOf('maturityLocal').message" />
        <div v-else class="chart-box" ref="maturityLocalEl"></div>
      </div>
    </section>

    <!-- F-07 未来半年融资到期分布图（外币，不折算） -->
    <section class="panel chart-card" aria-label="未来半年融资到期分布图-外币">
      <div class="chart-head">
        <div>
          <h2>未来半年融资到期分布图 · 外币</h2>
          <p>单位：原币金额 · 不折算人民币</p>
        </div>
      </div>
      <div class="chart-body">
        <ChartEmptyState v-if="!diagOf('maturityForeign').ok" :kind="diagOf('maturityForeign').kind" :message="diagOf('maturityForeign').message" />
        <div v-else class="chart-box" ref="maturityForeignEl"></div>
      </div>
    </section>

    <!-- 利息成本测算 -->
    <section class="panel chart-card interest-chart-card" aria-label="利息成本测算图">
      <div class="chart-head">
        <div>
          <h2>利息成本测算图</h2>
          <p>单位：万元 · 柱顶为利息加总数</p>
        </div>
        <!-- k1 顶部栏状态：期间切换已上收 ScopeRails period 层。 -->
      </div>
      <div class="chart-body">
        <ChartEmptyState v-if="!diagOf('interest').ok" :kind="diagOf('interest').kind" :message="diagOf('interest').message" />
        <div v-else class="chart-box" ref="interestEl"></div>
      </div>
    </section>

    <!-- 授信企业分布 -->
    <section class="panel chart-card" aria-label="授信企业分布图">
      <div class="chart-head">
        <div>
          <h2>授信企业分布图</h2>
          <p>单位：万元 · 授信额度按主体分布</p>
        </div>
      </div>
      <div class="chart-body">
        <ChartEmptyState v-if="!diagOf('company').ok" :kind="diagOf('company').kind" :message="diagOf('company').message" />
        <div v-else class="chart-box" ref="companyEl"></div>
      </div>
    </section>

    <!-- F-09 融资余额分布（按银行）：横向柱状图，放页面最下方 -->
    <section class="panel chart-card exposure-chart-card" aria-label="融资余额分布统计">
      <div class="chart-head">
        <div>
          <h2>融资余额分布（按银行）</h2>
          <p>单位：万元 · 各银行融资余额（欠多少钱）</p>
        </div>
      </div>
      <div class="chart-body">
        <ChartEmptyState v-if="!diagOf('exposure').ok" :kind="diagOf('exposure').kind" :message="diagOf('exposure').message" />
        <div v-else class="chart-box" ref="exposureEl"></div>
      </div>
    </section>
</template>

<script setup lang="ts">
import { nextTick, onBeforeUnmount, onMounted, ref } from 'vue';
import { useFinancingCharts, type FinancingInterestPeriod } from '../../composables/financing/useFinancingCharts';
import { diagnoseChart, type ChartDiagnosis } from '../../composables/useChartGuard';
import ChartEmptyState, { type ChartEmptyKind } from '../common/ChartEmptyState.vue';
import type { FinancingStore } from '../../types/financing';

const props = defineProps<{ store: FinancingStore }>();
const chartsRoot = ref<HTMLElement | null>(null);
const exposureEl = ref<HTMLElement | null>(null);
const companyEl = ref<HTMLElement | null>(null);
const interestEl = ref<HTMLElement | null>(null);
const maturityLocalEl = ref<HTMLElement | null>(null);
const maturityForeignEl = ref<HTMLElement | null>(null);
const charts = useFinancingCharts({
  store: props.store,
  exposureEl,
  companyEl,
  interestEl,
  maturityLocalEl,
  maturityForeignEl
});
const { activeInterestPeriod, init, refresh, setInterestPeriod: setInterestPeriodInternal } = charts;
/** 图表期间由顶部 ScopeRails period 层驱动，仅影响利息成本测算图。 */
let unsubscribe: (() => void) | null = null;
let observer: IntersectionObserver | null = null;
let mounted = false;
let initStarted = false;
let chartInitEpoch = 0;
/** requestIdleCallback 兜底：页面空闲时提前拉取 echarts vendor，避免滚动到图表区才下载。 */
let idleTaskId: number | null = null;

/* ---------- 统一图表校验层（ChartGuard）：每张图渲染前诊断，不通过显示 ChartEmptyState ---------- */
const CHART_KEYS = ['maturityLocal', 'maturityForeign', 'interest', 'company', 'exposure'] as const;
type ChartKey = (typeof CHART_KEYS)[number];
const EMPTY_DIAG: ChartDiagnosis = { ok: true };

/** 由 store 数据构造 5 张图的诊断输入（与 useFinancingCharts 渲染同源）。 */
function buildDiagnoses(): Record<ChartKey, ChartDiagnosis> {
  const store = props.store;
  const maturity = store.getMaturityDistribution();
  const interest = store.getInterest(activeInterestPeriod.value);
  const creditRows = store.getCreditDistribution().slice(0, 8);
  const bankRows = store.getBankBalanceDistribution().slice(0, 10);
  return {
    maturityLocal: diagnoseChart({
      title: '未来半年融资到期分布图 · 本币',
      categories: maturity.points.map(point => point.label),
      series: [
        ...maturity.localTypes.map(type => ({ name: type, values: maturity.points.map(point => point.localByType[type] || 0) })),
        { name: '到期合计', values: maturity.points.map(point => point.local) }
      ]
    }),
    maturityForeign: diagnoseChart({
      title: '未来半年融资到期分布图 · 外币',
      categories: maturity.points.map(point => point.label),
      series: [
        ...maturity.foreignTypes.map(type => ({ name: type, values: maturity.points.map(point => point.foreignByType[type] || 0) })),
        { name: '到期合计', values: maturity.points.map(point => point.foreign) }
      ]
    }),
    interest: diagnoseChart({
      title: '利息成本测算图',
      categories: interest.x,
      series: [
        { name: '总利息', values: interest.total },
        ...Object.entries(interest.banks).map(([name, values]) => ({ name, values }))
      ]
    }),
    company: diagnoseChart({
      title: '授信企业分布图',
      categories: creditRows.map(row => row.entity),
      series: [{ name: '授信企业分布', values: creditRows.map(row => row.amount) }]
    }),
    exposure: diagnoseChart({
      title: '融资余额分布（按银行）',
      categories: bankRows.map(row => row.bank),
      series: [{ name: '融资余额', values: bankRows.map(row => row.balance) }]
    })
  };
}

/** 当前诊断结果（ref：subscribe 事件驱动更新，模板据此切换空态/画布）。 */
const diags = ref<Record<ChartKey, ChartDiagnosis>>(buildDiagnoses());
/** 上一轮诊断：用于识别「失败 → 恢复」的图表（需重建实例）。 */
let prevDiags = { ...diags.value };

function isDiagOk(diag: ChartDiagnosis | undefined): boolean {
  return !diag || diag.ok;
}

/** 模板友好的诊断读取：未命中视为通过。 */
function diagOf(key: ChartKey): { ok: boolean; kind?: ChartEmptyKind; message: string } {
  const diag = diags.value[key] ?? EMPTY_DIAG;
  if (!diag.ok) return diag;
  return { ok: true, message: '' };
}

function setInterestPeriod(period: FinancingInterestPeriod): void {
  setInterestPeriodInternal(period);
  diags.value = buildDiagnoses();
}

/* I5：期间选择上收至吸顶轨道孙层后，暴露给父级做双向同步（FinancingView railLevels.period）。 */
defineExpose({ setInterestPeriod });

function handleResize(): void {
  charts.resize();
}

async function initializeCharts(): Promise<void> {
  if (initStarted || !mounted) return;
  initStarted = true;
  const epoch = chartInitEpoch;
  observer?.disconnect();
  observer = null;
  if (idleTaskId !== null) {
    cancelIdleCallback(idleTaskId);
    idleTaskId = null;
  }
  try {
    await init();
    if (!mounted || epoch !== chartInitEpoch) {
      charts.dispose();
      return;
    }
    unsubscribe = props.store.subscribe((_state, event) => {
      if (event.type !== 'report-draft-update') {
        const next = buildDiagnoses();
        // 诊断从「不通过」恢复为「通过」：chart-box 重新挂载（新 DOM），
        // 旧 ECharts 实例绑定已移除节点，需 dispose 后 nextTick 重建，避免图表空白。
        const recovered = CHART_KEYS.some(key => !isDiagOk(prevDiags[key]) && isDiagOk(next[key]));
        prevDiags = next;
        diags.value = next;
        if (recovered) {
          charts.dispose();
          void nextTick(() => { if (mounted) refresh(); });
          return;
        }
        refresh();
      }
    });
    window.addEventListener('resize', handleResize);
  } catch (error) {
    console.error('[FinancingChartsPanel] 图表初始化失败：', error);
  }
}

onMounted(() => {
  mounted = true;
  // 数据就绪即初始化：首卡已在视口（或进入视口前 400px 提前量内 / 已滚过图表区）时立即 init，
  // 消除「图表区空白卡片」观感；IntersectionObserver 仅作首卡远离视口时的滚动兜底。
  const root = chartsRoot.value;
  if (typeof IntersectionObserver === 'undefined' || !root) {
    void initializeCharts();
    return;
  }
  const rect = root.getBoundingClientRect();
  if (rect.top < window.innerHeight + 400 && rect.bottom > -400) {
    // 首卡在视口/近视口（含已滚过图表区）：不等滚动立即初始化。
    void initializeCharts();
  } else {
    // 首卡远离视口（页面顶部时图表区在下方）：观察首卡，rootMargin 400px 进入前即触发。
    observer = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) void initializeCharts();
    }, { rootMargin: '400px' });
    observer.observe(root);
  }

  // 空闲兜底：IntersectionObserver 依赖滚动，若用户未滚动也要提前拉取 vendor。
  // 只预取 echarts 脚本本身，图表实例仍由懒加载触发时创建，不阻塞首屏。
  const scheduleIdle = (): void => {
    if (initStarted || !mounted) return;
    idleTaskId = requestIdleCallback?.(() => {
      idleTaskId = null;
      if (initStarted || !mounted) return;
      void import('../../utils/vendor-loader').then(({ ensureEcharts }) => ensureEcharts());
    }, { timeout: 3000 }) ?? null;
  };
  if (typeof requestIdleCallback !== 'undefined') scheduleIdle();
  else window.setTimeout(() => { if (!initStarted && mounted) void initializeCharts(); }, 2500);
});

onBeforeUnmount(() => {
  mounted = false;
  chartInitEpoch += 1;
  if (idleTaskId !== null) {
    cancelIdleCallback(idleTaskId);
    idleTaskId = null;
  }
  observer?.disconnect();
  observer = null;
  window.removeEventListener('resize', handleResize);
  unsubscribe?.();
  unsubscribe = null;
  charts.dispose();
});
</script>
