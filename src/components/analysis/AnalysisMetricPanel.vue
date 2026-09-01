<template>
  <section class="panel analysis-metrics" aria-label="指标看板">
    <div class="section-head">
      <div>
        <h2>{{ module?.label || '' }}</h2>
        <p>本期（{{ periods.current.label }}） vs 对比期（{{ periods.previous.label }}）· {{ periods.relation }}</p>
      </div>
      <!-- 指标组切换按钮（PRD 5.x：客户可自行切换指标组） -->
      <div class="seg-mini" role="tablist">
        <button
          v-for="group in module?.groups || []"
          :key="group.key"
          type="button"
          role="tab"
          :class="{ active: activeGroupKey === group.key }"
          @click="activeGroupKey = group.key"
        >{{ group.label }}</button>
      </div>
    </div>

    <div class="metric-grid">
      <article
        v-for="metric in activeGroup?.metrics || []"
        :key="metric.key"
        class="metric-card"
        :class="{ 'is-missing': metric.completeness === 'missing' && !manualValue(metric.key), 'is-clickable': metric.anomalyKey }"
        @click="onCardClick(metric)"
      >
        <header class="metric-head">
          <span class="metric-label">{{ metric.label }}</span>
          <!-- i 图标：公式 / 代入数值 / 数据来源 / 完整度 -->
          <span
            class="info-tip"
            tabindex="0"
            :data-tip="`公式：${metric.formula}｜代入：${metric.substitution}｜来源：${metric.dataSource}｜完整度：${completenessLabel(metric)}`"
            @click.stop
          >i</span>
          <span v-if="metric.completeness === 'approx'" class="metric-flag">近似</span>
          <span v-else-if="metric.completeness === 'missing' && !manualValue(metric.key)" class="metric-flag is-gray">缺数据</span>
        </header>

        <template v-if="metric.completeness !== 'missing' || manualValue(metric.key)">
          <div class="metric-value">
            <b>{{ displayValue(metric) }}</b><span class="metric-unit">{{ metric.unit }}</span>
          </div>
          <div class="metric-compare">
            <span>对比期 {{ formatNumber(metric.previous) }}{{ metric.unit }}</span>
            <i class="metric-change" :class="trendClass(metric)">{{ metric.changeText }}</i>
          </div>
          <p class="metric-reading">{{ metric.reading }}</p>
          <p v-if="manualValue(metric.key)" class="metric-manual-note">{{ manualNote(metric.key) }}</p>
          <span v-if="metric.anomalyKey" class="metric-drill">异动穿透 →</span>
        </template>

          <!-- 缺数据置灰 + 手动补录（PRD 附录一提示规则 5）；只读模式下不开放补录 -->
          <template v-else>
            <div class="metric-value is-missing"><b>--</b></div>
            <p class="metric-reading">缺失：{{ metric.missingData }}，该指标暂不可计算</p>
            <div v-if="metric.manualInput && !readonly" class="metric-manual" @click.stop>
              <label>{{ metric.manualInput.label }}</label>
              <div class="metric-manual-row">
                <input v-model.number="manualDraft" type="number" min="0" placeholder="输入数值" />
                <button type="button" class="mini-btn is-primary" @click="applyManual(metric)">计算</button>
              </div>
            </div>
          </template>
      </article>
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import type { AnalysisMetric, AnalysisStore } from '../../types/business-analysis';

const props = defineProps<{ store: AnalysisStore; tick?: number; /** 只读查看模式：关闭人工补录。 */ readonly?: boolean }>();
const emit = defineEmits<{
  drilldown: [anomalyKey: string];
  toast: [message: string];
}>();

/** store 为非响应式，父级传入递增 tick 触发重算。 */
const state = computed(() => {
  void props.tick;
  return props.store.getState();
});
const module = computed(() => props.store.getModule(state.value.activeModule));
const periods = computed(() => state.value.model?.periods || { current: { label: '--' }, previous: { label: '--' }, relation: '' });

const activeGroupKey = ref('');
const manualDraft = ref<number | null>(null);

watch(
  module,
  value => {
    if (value && !value.groups.some(group => group.key === activeGroupKey.value)) {
      activeGroupKey.value = value.groups[0]?.key || '';
    }
  },
  { immediate: true }
);

const activeGroup = computed(() => module.value?.groups.find(group => group.key === activeGroupKey.value));

function manualValue(metricKey: string): number | undefined {
  return state.value.manualMetrics[metricKey]?.value;
}

function manualNote(metricKey: string): string {
  return state.value.manualMetrics[metricKey]?.note || '';
}

function formatNumber(value: number | null): string {
  return value == null ? '--' : value.toLocaleString('zh-CN');
}

function displayValue(metric: AnalysisMetric): string {
  const manual = manualValue(metric.key);
  if (manual != null) return manual.toLocaleString('zh-CN');
  return formatNumber(metric.current);
}

function completenessLabel(metric: AnalysisMetric): string {
  if (metric.completeness === 'missing') return `缺失（${metric.missingData || '数据不足'}）`;
  if (metric.completeness === 'approx') return '部分可用（近似口径）';
  return '完整';
}

function trendClass(metric: AnalysisMetric): string {
  if (metric.trend === 'down' || metric.trend === 'up-bad') return 'is-bad';
  if (metric.trend === 'up') return 'is-good';
  return 'is-flat';
}

function onCardClick(metric: AnalysisMetric): void {
  if (metric.anomalyKey) emit('drilldown', metric.anomalyKey);
}

function applyManual(metric: AnalysisMetric): void {
  const input = Number(manualDraft.value);
  const result = props.store.applyManualMetric(metric.key, input);
  emit('toast', result.message);
  if (result.ok) manualDraft.value = null;
}
</script>
