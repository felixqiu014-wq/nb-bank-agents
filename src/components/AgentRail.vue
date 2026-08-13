<template>
  <aside class="rail">
    <RouterLink class="rail-logo" to="/" aria-label="宁波银行首页">
      <img src="/assets/bon-logo.png" alt="宁波银行标志" />
    </RouterLink>
    <nav class="rail-nav" aria-label="主导航">
      <template v-for="item in navItems" :key="item.key">
        <button
          v-if="item.queue"
          class="rail-nav-queue"
          type="button"
          :class="{ active: active === item.key }"
          @click="toggleTaskQueue"
        >
          <i>{{ item.mark }}</i><span>{{ item.label }}</span>
        </button>
        <RouterLink v-else :class="{ active: active === item.key }" :to="item.to || '/'">
          <i>{{ item.mark }}</i><span>{{ item.label }}</span>
        </RouterLink>
      </template>
    </nav>
    <span class="rail-foot">BANK OF NINGBO</span>
  </aside>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { RouterLink } from 'vue-router';
import { useTaskQueue } from '../composables/useTaskQueue';

const { toggle: toggleTaskQueue } = useTaskQueue();

type RailVariant = 'default' | 'audit';

interface RailItem {
  key: string;
  mark: string;
  label: string;
  to?: string;
  queue?: boolean;
}

const props = withDefaults(defineProps<{
  active?: string;
  variant?: RailVariant;
}>(), {
  active: '',
  variant: 'default'
});

const defaultItems: RailItem[] = [
  { key: 'home', mark: '首', label: '首页', to: '/' },
  { key: 'task-queue', mark: '队', label: '任务队列', queue: true },
  { key: 'ai-config', mark: '置', label: 'AI配置', to: '/ai-config' }
];

const auditItems: RailItem[] = [
  { key: 'home', mark: '首', label: '首页', to: '/' },
  { key: 'audit', mark: '审', label: '辅助审核', to: '/audit' },
  { key: 'task-queue', mark: '队', label: '任务队列', queue: true },
  { key: 'ai-config', mark: '置', label: 'AI配置', to: '/ai-config' }
];

const navItems = computed(() => props.variant === 'audit' ? auditItems : defaultItems);
</script>
