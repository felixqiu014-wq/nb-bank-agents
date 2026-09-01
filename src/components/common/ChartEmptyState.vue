<template>
  <div class="chart-empty-state" :class="`is-${kind}`" role="status" aria-live="polite">
    <span class="chart-empty-state-icon" aria-hidden="true">{{ icon }}</span>
    <p class="chart-empty-state-text">{{ message }}</p>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';

export type ChartEmptyKind = 'no-data' | 'missing-meta' | 'all-zero';

const props = defineProps<{
  /** 诊断提示文案（由 useChartGuard.diagnoseChart 生成）。 */
  message: string;
  kind?: ChartEmptyKind;
}>();

const ICONS: Record<ChartEmptyKind, string> = {
  'no-data': '📭',
  'missing-meta': '⚠️',
  'all-zero': '∅'
};

const icon = computed(() => ICONS[props.kind ?? 'no-data']);
</script>

<style scoped>
/* 与 analysis.css 既有 .chart-empty 空态占位统一：虚线框 + 居中灰字。 */
.chart-empty-state {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  min-height: 120px;
  height: 100%;
  margin: 14px 18px;
  border: 1px dashed var(--line, rgba(42, 36, 28, 0.14));
  border-radius: 3px;
  background: rgba(42, 36, 28, 0.02);
  color: var(--ink-mute, #8f8674);
  font-size: 11px;
  text-align: center;
  padding: 10px 14px;
  box-sizing: border-box;
}
.chart-empty-state-icon {
  flex: 0 0 auto;
  font-size: 15px;
  line-height: 1;
}
.chart-empty-state-text {
  margin: 0;
  line-height: 1.6;
}
</style>
