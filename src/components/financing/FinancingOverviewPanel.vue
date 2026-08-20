<template>
    <!-- 核心 KPI -->
    <section class="panel-ink kpi-band" aria-label="核心融资指标">
      <div class="kpi-cell">
        <div class="kpi-title">存量融资总额 <span class="info-tip" data-tip="全部存续融资业务本金合计">ⓘ</span></div>
        <div class="kpi-value" ref="kpiTotal">--</div>
      </div>
      <div class="kpi-cell">
        <div class="kpi-title">加权平均成本率 <span class="info-tip" data-tip="按融资金额加权的年化综合成本">ⓘ</span></div>
        <div class="kpi-value" ref="kpiCost">--</div>
      </div>
      <div class="kpi-cell">
        <div class="kpi-title">授信总额度 <span class="info-tip" data-tip="各合作银行批复授信额度合计">ⓘ</span></div>
        <div class="kpi-value" ref="kpiCredit">--</div>
      </div>
      <div class="kpi-cell">
        <div class="kpi-title">本月到期规模 <span class="info-tip" data-tip="本月需兑付本金与利息合计">ⓘ</span></div>
        <div class="kpi-value" ref="kpiDue">--</div>
      </div>
    </section>

    <!-- 到期预警 -->
    <section class="alert-strip" aria-label="到期预警">
      <div
        v-for="alertKey in alertKeys"
        :key="alertKey"
        class="alert-mini"
        :class="{ 'is-urgent': alertKey === 'nextDate' }"
        :data-alert="alertKey"
        role="button"
        tabindex="0"
        @click="emit('alert-detail', alertKey)"
        @keydown.enter="emit('alert-detail', alertKey)"
      >
        <span class="am-label">{{ alertLabels[alertKey] }}</span>
        <span class="am-value" :ref="element => setAmValue(alertKey, element)">--</span>
        <span class="am-hint">明细 →</span>
      </div>
    </section>

    <!-- 预警分析 -->
    <section class="panel" aria-label="预警分析">
      <div class="section-head">
        <div><h2>预警分析</h2></div>
      </div>
      <div class="panel-pad">
        <div class="insight-grid">
          <div class="insight-card">
            <div class="ic-head"><span class="ic-title">期限结构</span><span ref="termGrade" class="ic-grade">--</span></div>
            <p ref="termText">暂无期限结构数据。</p>
          </div>
          <div class="insight-card">
            <div class="ic-head"><span class="ic-title">健康度</span><span ref="healthGrade" class="ic-grade">--</span></div>
            <p ref="healthText">暂无成本和利率数据。</p>
          </div>
          <div class="insight-card">
            <div class="ic-head"><span class="ic-title">分散度</span><span ref="diversificationGrade" class="ic-grade">--</span></div>
            <p ref="diversificationText">暂无机构敞口数据。</p>
          </div>
        </div>
        <div class="risk-analysis" ref="riskAnalysisText">暂无可用于风险分析的业务数据。</div>
      </div>
    </section>
</template>

<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue';
import { sanitizeDomTemplateHtml } from '../../utils/html';
import { useFinancingInsights } from '../../composables/financing/useFinancingInsights';
import type { FinancingAlertKey, FinancingStore } from '../../types/financing';

const props = defineProps<{ store: FinancingStore }>();
const emit = defineEmits<{ 'alert-detail': [key: FinancingAlertKey] }>();

const kpiTotal = ref<HTMLElement | null>(null);
const kpiCost = ref<HTMLElement | null>(null);
const kpiCredit = ref<HTMLElement | null>(null);
const kpiDue = ref<HTMLElement | null>(null);
const amValues: Record<string, HTMLElement> = {};
const termGrade = ref<HTMLElement | null>(null);
const termText = ref<HTMLElement | null>(null);
const healthGrade = ref<HTMLElement | null>(null);
const healthText = ref<HTMLElement | null>(null);
const diversificationGrade = ref<HTMLElement | null>(null);
const diversificationText = ref<HTMLElement | null>(null);
const riskAnalysisText = ref<HTMLElement | null>(null);

const alertKeys: FinancingAlertKey[] = ['nextDate', 'principal', 'interest', 'other'];
const alertLabels: Record<(typeof alertKeys)[number], string> = {
  nextDate: '下一个到期日',
  principal: '到期本金',
  interest: '到期利息',
  other: '其他到期'
};
const insights = useFinancingInsights({
  store: props.store,
  termGrade,
  termText,
  healthGrade,
  healthText,
  diversificationGrade,
  diversificationText,
  riskAnalysisText
});
let unsubscribe: (() => void) | null = null;

function setAmValue(key: string, element: unknown): void {
  if (element instanceof HTMLElement) amValues[key] = element;
}

function fmt(value: unknown): string {
  return Number(value || 0).toLocaleString('zh-CN');
}

function render(): void {
  const kpis = props.store.getKpis();
  const alerts = props.store.getAlerts();
  const nextDate = alerts.nextDate.sub?.split(' · ')[0] || '--';
  if (kpiTotal.value) kpiTotal.value.innerHTML = sanitizeDomTemplateHtml(`${fmt(kpis.totalOutstanding)}<i>万元</i>`);
  if (kpiCost.value) kpiCost.value.innerHTML = sanitizeDomTemplateHtml(`${kpis.weightedCostRate.toFixed(2)}<i>%</i>`);
  if (kpiCredit.value) kpiCredit.value.innerHTML = sanitizeDomTemplateHtml(`${fmt(kpis.totalCredit)}<i>万元</i>`);
  if (kpiDue.value) kpiDue.value.innerHTML = sanitizeDomTemplateHtml(`${fmt(kpis.currentMonthDue)}<i>万元</i>`);
  if (amValues.nextDate) amValues.nextDate.textContent = nextDate !== '--' ? nextDate.slice(5) : '--';
  if (amValues.principal) amValues.principal.textContent = `${fmt(alerts.totals.principal)}万`;
  if (amValues.interest) amValues.interest.textContent = `${fmt(alerts.totals.interest)}万`;
  if (amValues.other) amValues.other.textContent = `${alerts.totals.other} 笔`;
  insights.render();
}

onMounted(() => {
  render();
  unsubscribe = props.store.subscribe((_state, event) => {
    if (event.type !== 'report-draft-update') render();
  });
});

onBeforeUnmount(() => {
  unsubscribe?.();
  unsubscribe = null;
});
</script>
