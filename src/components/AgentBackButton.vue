<template>
  <RouterLink
    class="agent-title-back"
    :class="{ 'has-label': label }"
    :to="{ name: 'home' }"
    :aria-label="label || '返回我的 Agent'"
    :title="label || '返回我的 Agent'"
  >
    <svg viewBox="0 0 20 20" focusable="false" aria-hidden="true">
      <path d="M12.5 4.5 7 10l5.5 5.5M7.5 10H17" />
    </svg>
    <span v-if="label">{{ label }}</span>
  </RouterLink>
</template>

<script setup lang="ts">
import { RouterLink } from 'vue-router';

withDefaults(defineProps<{ label?: string }>(), {
  label: ''
});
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
