<template>
    <!-- 银行剩余融资敞口 -->
    <section ref="chartsRoot" class="panel chart-card exposure-chart-card" aria-label="银行剩余融资敞口">
      <div class="chart-head">
        <div>
          <h2>银行剩余融资敞口</h2>
          <p>单位：万元</p>
        </div>
      </div>
      <div class="chart-body"><div class="chart-box" ref="exposureEl"></div></div>
    </section>

    <!-- 授信企业分布 -->
    <section class="panel chart-card" aria-label="授信企业分布图">
      <div class="chart-head">
        <div>
          <h2>授信企业分布图</h2>
          <p>单位：万元</p>
        </div>
      </div>
      <div class="chart-body"><div class="chart-box" ref="companyEl"></div></div>
    </section>

    <!-- 利息成本测算 -->
    <section class="panel chart-card interest-chart-card" aria-label="利息成本测算图">
      <div class="chart-head">
        <div>
          <h2>利息成本测算图</h2>
          <p>单位：万元</p>
        </div>
        <div class="chart-toolbar">
          <div class="seg-mini">
            <button
              v-for="period in periods"
              :key="period"
              type="button"
              :class="{ active: activeInterestPeriod === period }"
              @click="setInterestPeriod(period)"
            >
              {{ interestPeriodLabels[period] }}
            </button>
          </div>
        </div>
      </div>
      <div class="chart-body"><div class="chart-box" ref="interestEl"></div></div>
    </section>
</template>

<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue';
import { useFinancingCharts, type FinancingInterestPeriod } from '../../composables/financing/useFinancingCharts';
import type { FinancingStore } from '../../types/financing';

const props = defineProps<{ store: FinancingStore }>();
const chartsRoot = ref<HTMLElement | null>(null);
const exposureEl = ref<HTMLElement | null>(null);
const companyEl = ref<HTMLElement | null>(null);
const interestEl = ref<HTMLElement | null>(null);
const charts = useFinancingCharts({
  store: props.store,
  exposureEl,
  companyEl,
  interestEl
});
const { activeInterestPeriod, init, refresh, setInterestPeriod: setInterestPeriodInternal } = charts;
const periods: FinancingInterestPeriod[] = ['month', 'quarter', 'half', 'year'];
const interestPeriodLabels: Record<FinancingInterestPeriod, string> = {
  month: '月',
  quarter: '季',
  half: '半年',
  year: '年'
};
let unsubscribe: (() => void) | null = null;
let observer: IntersectionObserver | null = null;
let mounted = false;
let initStarted = false;
let chartInitEpoch = 0;

function setInterestPeriod(period: FinancingInterestPeriod): void {
  setInterestPeriodInternal(period);
}

function handleResize(): void {
  charts.resize();
}

async function initializeCharts(): Promise<void> {
  if (initStarted || !mounted) return;
  initStarted = true;
  const epoch = chartInitEpoch;
  observer?.disconnect();
  observer = null;
  try {
    await init();
    if (!mounted || epoch !== chartInitEpoch) {
      charts.dispose();
      return;
    }
    unsubscribe = props.store.subscribe((_state, event) => {
      if (event.type !== 'report-draft-update') refresh();
    });
    window.addEventListener('resize', handleResize);
  } catch (error) {
    console.error('[FinancingChartsPanel] 图表初始化失败：', error);
  }
}

onMounted(() => {
  mounted = true;
  // 图表区域通常位于首屏以下，提前约 240px 加载即可避免滚动到视口时等待，同时不阻塞融资看板首屏。
  if (typeof IntersectionObserver === 'undefined' || !chartsRoot.value) {
    void initializeCharts();
    return;
  }
  observer = new IntersectionObserver(entries => {
    if (entries.some(entry => entry.isIntersecting)) void initializeCharts();
  }, { rootMargin: '240px' });
  observer.observe(chartsRoot.value);
});

onBeforeUnmount(() => {
  mounted = false;
  chartInitEpoch += 1;
  observer?.disconnect();
  observer = null;
  window.removeEventListener('resize', handleResize);
  unsubscribe?.();
  unsubscribe = null;
  charts.dispose();
});
</script>
