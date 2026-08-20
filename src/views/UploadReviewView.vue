<template>
  <div class="upload-review-view" :class="viewClasses">
    <AgentRail active="upload-review" />

    <AgentBackButton
      v-if="!viewClasses['is-embedded'] && !viewClasses['is-drawer']"
      class="upload-page-back"
      label="返回 Agent 首页"
    />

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
import { useRoute } from 'vue-router';
import AgentRail from '../components/AgentRail.vue';
import AgentBackButton from '../components/AgentBackButton.vue';
import UploadReviewPanel, { type UploadReviewTarget } from '../components/upload-review/UploadReviewPanel.vue';
import { SUPPORTED_UPLOAD_REVIEW_TARGETS } from '../pages/upload-review/upload-review-targets';

const route = useRoute();
const supportedTargets: readonly UploadReviewTarget[] = SUPPORTED_UPLOAD_REVIEW_TARGETS;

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
  min-height: 100vh;
}

.upload-page-back {
  position: fixed;
  top: 64px;
  left: max(188px, calc(50% - 436px));
  z-index: 20;
}

@media (max-width: 760px) {
  .upload-page-back {
    top: 52px;
    left: 78px;
  }
}
</style>
