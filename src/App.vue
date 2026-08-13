<template>
  <RouterView :key="viewKey" />
  <AgentStatusPanel />
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted } from 'vue';
import { RouterView, useRoute } from 'vue-router';
import AgentStatusPanel from './components/AgentStatusPanel.vue';
import { useTaskQueue } from './composables/useTaskQueue';

const route = useRoute();
const { close: closeTaskQueue } = useTaskQueue();

/** 只有上传审阅的业务参数变化需要重建 legacy 宿主，普通页面避免无意义整页卸载。 */
const viewKey = computed(() => {
  if (route.name !== 'upload-review') return String(route.name || route.path);
  const query = new URLSearchParams();
  ['target', 'source', 'scene', 'embedded', 'drawer', 'audit-bridge'].forEach(key => {
    const value = route.query[key];
    if (value != null && value !== '') query.set(key, String(value));
  });
  return `${route.path}?${query.toString()}`;
});

function handleKeydown(event: KeyboardEvent): void {
  if (event.key === 'Escape') closeTaskQueue();
}

onMounted(() => window.addEventListener('keydown', handleKeydown));
onBeforeUnmount(() => window.removeEventListener('keydown', handleKeydown));
</script>
