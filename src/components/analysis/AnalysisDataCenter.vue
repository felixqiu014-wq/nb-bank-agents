<template>
  <aside class="analysis-data-center" aria-label="数据中心">
    <section class="panel">
      <div class="section-head">
        <div>
          <h2>数据中心</h2>
          <p>本期 / 对比期间 / 历史数据</p>
        </div>
      </div>
      <div class="dc-body">
        <RouterLink v-if="!readonly" class="primary-btn dc-upload" :to="{ name: 'upload-review', query: { target: 'analysis' } }">＋ 上传资料</RouterLink>

        <div class="dc-group" v-for="group in groups" :key="group.key">
          <h3>{{ group.title }}</h3>
          <ul class="dc-list">
            <li v-for="file in group.files" :key="file.name">
              <div class="dc-file">
                <b>{{ file.name }}</b>
                <span>{{ file.category }} · {{ file.period }}</span>
                <em v-if="file.completeness !== '完整' && !file.completeness.startsWith('可用')" class="dc-note">{{ file.completeness }}</em>
              </div>
              <i class="dc-status" :class="{ 'is-cache': file.status === '已缓存' }">{{ file.status }}</i>
            </li>
          </ul>
          <p v-if="group.key === 'history'" class="dc-hint">历史数据已缓存，可直接选为对比期间，无需重新上传。</p>
        </div>

        <!-- 数据完整度提示（PRD 附录一提示规则） -->
        <div class="dc-completeness">
          <h3>数据完整度：{{ completeness.level }}</h3>
          <p v-for="note in completeness.notes" :key="note">· {{ note }}</p>
        </div>
      </div>
    </section>
  </aside>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { RouterLink } from 'vue-router';
import type { AnalysisStore } from '../../types/business-analysis';

const props = defineProps<{ store: AnalysisStore; tick?: number; /** 只读查看模式：隐藏上传入口。 */ readonly?: boolean }>();

const dataCenter = computed(() => {
  void props.tick;
  return props.store.getState().model?.dataCenter;
});
const completeness = computed(() => props.store.getState().model?.completeness || { level: '--', notes: [] });

const groups = computed(() => [
  { key: 'current', title: '本期数据', files: dataCenter.value?.current || [] },
  { key: 'previous', title: '对比期间数据', files: dataCenter.value?.previous || [] },
  { key: 'history', title: '历史数据', files: dataCenter.value?.history || [] }
]);
</script>
