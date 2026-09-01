<template>
    <!-- 预警分析（主内容区末尾区块：期限结构 / 健康度 / 分散度 + 综合分析，全部由 Store 活数据派生） -->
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
import { useFinancingInsights } from '../../composables/financing/useFinancingInsights';
import type { FinancingStore } from '../../types/financing';

const props = defineProps<{ store: FinancingStore }>();

const termGrade = ref<HTMLElement | null>(null);
const termText = ref<HTMLElement | null>(null);
const healthGrade = ref<HTMLElement | null>(null);
const healthText = ref<HTMLElement | null>(null);
const diversificationGrade = ref<HTMLElement | null>(null);
const diversificationText = ref<HTMLElement | null>(null);
const riskAnalysisText = ref<HTMLElement | null>(null);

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

function render(): void {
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
