<template>
  <div class="upload-review-view" :class="viewClasses">
    <AgentRail active="upload-review" />

    <RouterLink v-if="!viewClasses['is-embedded'] && !viewClasses['is-drawer']" class="upload-page-back back-upload-btn" to="/" aria-label="返回我的 Agent">
      <span aria-hidden="true">←</span> 返回我的 Agent
    </RouterLink>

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
import { RouterLink, useRoute } from 'vue-router';
import AgentRail from '../components/AgentRail.vue';
import UploadReviewPanel, { type UploadReviewTarget } from '../components/upload-review/UploadReviewPanel.vue';

const route = useRoute();
const supportedTargets: UploadReviewTarget[] = ['forecast', 'financing', 'analysis', 'audit', 'reimburse'];

const target = computed<UploadReviewTarget>(() => {
  const value = String(route.query.target || '');
  return supportedTargets.includes(value as UploadReviewTarget)
    ? value as UploadReviewTarget
    : 'forecast';
});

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
  position: relative;
  min-height: 100vh;
  overflow-x: hidden;
}

.upload-page-back {
  position: fixed;
  top: 28px;
  left: max(188px, calc(50% - 436px));
  z-index: 20;
  gap: 7px;
}

.upload-page-back span {
  font-size: 16px;
  line-height: 1;
}

@media (max-width: 760px) {
  .upload-page-back {
    top: 18px;
    left: 82px;
  }
}
</style>
