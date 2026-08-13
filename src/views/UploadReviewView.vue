<template>
  <div class="upload-review-view" :class="viewClasses">
    <aside class="rail">
      <a class="rail-logo" href="/#/" aria-label="返回首页"><img src="/assets/bon-logo.png" alt="宁波银行标志" /></a>
      <nav class="rail-nav" aria-label="主导航">
        <a href="/#/" data-nav="home"><i>首</i><span>首页</span></a>
        <a class="active" href="/#/upload-review"><i>传</i><span>上传资料</span></a>
        <button class="rail-nav-queue" type="button" @click="toggleTaskQueue"><i>队</i><span>任务队列</span></button>
        <a href="/#/ai-config"><i>置</i><span>AI配置</span></a>
      </nav>
      <span class="rail-foot">BANK OF NINGBO</span>
    </aside>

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
import UploadReviewPanel, { type UploadReviewTarget } from '../components/upload-review/UploadReviewPanel.vue';
import { useTaskQueue } from '../composables/useTaskQueue';

const { toggle: toggleTaskQueue } = useTaskQueue();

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
  min-height: 100vh;
}
</style>
