<template>
  <div class="upload-review-view" :class="viewClasses">
    <AgentRail active="agents" />
    <header v-if="!viewClasses['is-embedded'] && !viewClasses['is-drawer']" class="upload-review-page-head">
      <AgentBackButton :to="backRoute" label="返回 Agent" />
    </header>

    <UploadReviewPanel
      :target="target"
      :source="queryValue('source')"
      :scene="queryValue('scene')"
      mode="page"
      :embedded="route.query.embedded === '1'"
    />
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { useRoute, type RouteLocationRaw } from 'vue-router';
import AgentBackButton from '../components/AgentBackButton.vue';
import AgentRail from '../components/AgentRail.vue';
import UploadReviewPanel, { type UploadReviewTarget } from '../components/upload-review/UploadReviewPanel.vue';

const route = useRoute();
type SupportedUploadTarget = Exclude<UploadReviewTarget, 'unknown'>;
const supportedTargets: SupportedUploadTarget[] = ['forecast', 'financing', 'analysis', 'audit', 'reimburse', 'bill'];

const target = computed<SupportedUploadTarget>(() => {
  const value = String(route.query.target || '');
  return supportedTargets.includes(value as SupportedUploadTarget)
    ? value as SupportedUploadTarget
    : 'forecast';
});

const agentRoutes: Record<SupportedUploadTarget, RouteLocationRaw> = {
  forecast: { name: 'forecast' },
  financing: { name: 'financing' },
  analysis: { name: 'analysis' },
  audit: { name: 'audit' },
  reimburse: { name: 'reimburse' },
  bill: { name: 'bill' }
};
const backRoute = computed(() => agentRoutes[target.value]);

const viewClasses = computed(() => ({
  'is-embedded': route.query.embedded === '1',
  'is-drawer': route.query.drawer === '1'
}));

function queryValue(key: string): string {
  const value = route.query[key];
  return Array.isArray(value) ? String(value[0] || '') : String(value || '');
}
</script>

<style scoped>
.upload-review-view {
  min-height: 100vh;
  background: var(--surface-page, var(--paper));
}
.upload-review-page-head {
  display: flex;
  align-items: center;
  height: 64px;
  margin-left: 220px;
  padding: 0 var(--stage-gutter, 42px);
  border-bottom: 1px solid var(--border-default, var(--line));
  background: var(--surface-page, var(--paper));
}
.upload-review-page-head .agent-title-back {
  position: relative;
  z-index: var(--z-popover);
}
</style>
