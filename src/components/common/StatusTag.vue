<template>
  <span class="status-tag" :style="tagStyle" :title="label">
    <i class="st-dot" :style="{ background: color }" aria-hidden="true"></i>
    {{ label }}
  </span>
</template>

<script setup lang="ts">
import { computed } from 'vue';

/**
 * 状态标签组件（B-04）
 * - 通过 statusMap 将业务状态映射为 { label, color }
 * - 示例（票据状态）：
 *   hold 持有/蓝、endorse 已背书/紫、discount 已贴现/橙、
 *   collect 已托收/绿、paid 已兑付/灰、overdue 逾期/红
 */
export interface StatusMapItem {
  label: string;
  color: string;
}

const props = defineProps<{
  status: string;
  statusMap: Record<string, StatusMapItem>;
  fallback?: StatusMapItem;
}>();

const meta = computed<StatusMapItem>(() => props.statusMap[props.status] || props.fallback || {
  label: props.status || '未知',
  color: '#9CA3AF'
});

const color = computed(() => meta.value.color);
const label = computed(() => meta.value.label);

/** 深浅色自适应：浅色底 + 同色系文字，比纯色块更贴近全站暖橙浅底风格。 */
const tagStyle = computed(() => ({
  color: color.value,
  background: `${color.value}1A`, // 10% 透明度底色
  borderColor: `${color.value}40`  // 25% 透明度描边
}));
</script>

<style scoped>
.status-tag {
  display: inline-flex; align-items: center; gap: 5px;
  height: 20px; padding: 0 8px;
  border: 1px solid transparent; border-radius: 999px;
  font-size: 11px; font-weight: 600; line-height: 1; white-space: nowrap;
}
.st-dot { width: 6px; height: 6px; border-radius: 50%; flex: 0 0 auto; }
</style>
