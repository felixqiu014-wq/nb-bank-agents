<template>
  <div class="migration-placeholder">
    <p class="eyebrow">V3 MIGRATION</p>
    <h1>{{ title }}</h1>
    <p>该页面尚未进入 Vue 迁移范围，当前仅保留路由占位。</p>
    <p class="source">v2 基线：{{ source }}</p>
    <RouterLink class="btn" to="/">返回首页 <span class="arr">→</span></RouterLink>
  </div>
</template>

<script setup>
import { computed } from 'vue';
import { RouterLink, useRoute } from 'vue-router';

const route = useRoute();
const title = computed(() => route.meta.title || '未迁移页面');
const source = computed(() => route.meta.source || '待确认');
</script>

<style scoped>
.migration-placeholder {
  min-height: 100vh;
  display: grid;
  place-content: center;
  gap: 18px;
  padding: 32px;
  color: var(--ink);
  background: var(--paper);
  text-align: center;
}
.migration-placeholder h1 { margin: 0; font-size: clamp(32px, 5vw, 64px); }
.migration-placeholder p { margin: 0; color: var(--ink-mute); line-height: 1.8; }
.migration-placeholder .source { font-family: var(--mono); font-size: 12px; }
.migration-placeholder .btn { justify-self: center; margin-top: 12px; }
</style>
