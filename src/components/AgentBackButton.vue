<template>
  <RouterLink
    class="agent-title-back"
    :class="{ 'has-label': resolvedLabel }"
    :to="resolvedTo"
    :aria-label="resolvedLabel"
    :title="resolvedLabel"
  >
    <svg viewBox="0 0 20 20" focusable="false" aria-hidden="true">
      <path d="M12.5 4.5 7 10l5.5 5.5M7.5 10H17" />
    </svg>
    <span v-if="resolvedLabel">{{ resolvedLabel }}</span>
  </RouterLink>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { RouterLink, type RouteLocationRaw } from 'vue-router';
import { useReadonlyView } from '../composables/useReadonlyView';

const props = withDefaults(defineProps<{ label?: string; to?: RouteLocationRaw }>(), {
  label: '',
  to: undefined
});

const { isReadonly } = useReadonlyView();

// 从「我的任务」进入的只读查看 → 返回任务列表；显式传入 to 时以调用方为准（如上传审阅页返回 Agent 页）。
const isTaskEntry = computed(() => isReadonly.value && props.to === undefined);
const resolvedTo = computed<RouteLocationRaw>(() => props.to ?? (isTaskEntry.value ? '/tasks' : '/'));
// 任务链路下通用标签「返回 Agent 列表」不再适用，替换为「返回我的任务」。
const resolvedLabel = computed(() => isTaskEntry.value ? '返回我的任务' : (props.label || '返回我的 Agent'));
</script>

<style scoped>
.agent-title-back {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex: 0 0 32px;
  width: 32px;
  height: 32px;
  border: 1px solid transparent;
  border-radius: var(--r-ctrl);
  color: var(--ink-mute);
  text-decoration: none;
  transition: color .2s var(--expo), border-color .2s var(--expo), background .2s var(--expo), transform .2s var(--expo);
}
.agent-title-back.has-label {
  width: auto;
  padding: 0 8px 0 4px;
  gap: 6px;
  font-size: 13px;
  white-space: nowrap;
}
.agent-title-back svg { width: 18px; height: 18px; fill: none; stroke: currentColor; stroke-linecap: round; stroke-linejoin: round; stroke-width: 1.6; }
.agent-title-back:hover { border-color: var(--line-gold); background: var(--brand-faint); color: var(--brand-deep); transform: translateX(-2px); }
.agent-title-back:active { transform: translateX(-2px) scale(.94); }
.agent-title-back:focus-visible { outline: 2px solid var(--brand); outline-offset: 2px; }
</style>
