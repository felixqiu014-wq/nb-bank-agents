<template>
  <aside class="platform-rail">
    <RouterLink class="platform-rail-logo" to="/" aria-label="平台首页"><img :src="platformLogo" alt="平台标志" /></RouterLink>
    <nav class="platform-rail-nav" aria-label="主导航">
      <RouterLink v-for="item in items" :key="item.key" :to="item.to" :class="{ active: activeKey === item.key }" :aria-current="activeKey === item.key ? 'page' : undefined">
        <span class="platform-rail-icon" aria-hidden="true">
          <svg viewBox="0 0 20 20" focusable="false">
            <path v-if="item.icon === 'agents'" d="M4 4.5h4v4H4zM12 4.5h4v4h-4zM4 11.5h4v4H4zM12 11.5h4v4h-4z" />
            <path v-else-if="item.icon === 'tasks'" d="M5 4.5h10M5 9.5h10M5 14.5h10M2.5 4.5h.01M2.5 9.5h.01M2.5 14.5h.01" />
            <path v-else-if="item.icon === 'department'" d="M3.5 16V7.5h5V16M11.5 16V4h5v12M2 16h16M5.5 10h1M5.5 12.5h1M13.5 7h1M13.5 9.5h1" />
            <path v-else-if="item.icon === 'platform'" d="M3 16h14M4.5 16V8h3v8M8.5 16V5h3v11M12.5 16v-6h3v6M3 5h14M5 3.5h10" />
            <path v-else d="M4 4h12v12H4zM7 7h6v6H7z" />
          </svg>
        </span><span>{{ item.label }}</span>
      </RouterLink>
    </nav>
    <span class="platform-rail-foot">宁波银行</span>
  </aside>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { RouterLink } from 'vue-router';
import { useAgentPlatform } from '../composables/useAgentPlatform';
import { usePlatformAppearance } from '../composables/usePlatformAppearance';
const props = withDefaults(defineProps<{ active?: string }>(), { active: 'agents' });
const { user, canManageDepartment, canOperateAgents } = useAgentPlatform();
const { platformLogo } = usePlatformAppearance();
const activeKey = computed(() => ['tasks', 'department', 'platform', 'operator'].includes(props.active) ? props.active : 'agents');
const items = computed(() => {
  if (user.value.roles.includes('operator') && !user.value.roles.includes('super_admin')) return [{ key: 'operator', icon: 'operator', label: 'Agent 运维', to: '/operator' }];
  const base = [{ key: 'agents', icon: 'agents', label: '我的 Agent', to: '/' }, { key: 'tasks', icon: 'tasks', label: '我的任务', to: '/tasks' }];
  if (canManageDepartment.value) base.push({ key: 'department', icon: 'department', label: '部门管理', to: '/department' });
  if (canOperateAgents.value && user.value.roles.includes('super_admin')) base.push({ key: 'operator', icon: 'operator', label: 'Agent 运维', to: '/operator' });
  if (canOperateAgents.value && user.value.roles.includes('super_admin')) base.push({ key: 'platform', icon: 'platform', label: '平台管理', to: '/platform' });
  return base;
});
</script>

<style scoped>
.platform-rail { position: fixed; inset: 0 auto 0 0; z-index: var(--z-rail); width: 168px; display: flex; flex-direction: column; align-items: stretch; padding: 26px 16px 22px; background: var(--paper-1); border-right: 1px solid var(--line); }
.platform-rail-logo { width: 46px; height: 46px; padding: 3px; overflow: hidden; border: 1px solid var(--line-gold); border-radius: 50%; background: var(--paper-1); }
.platform-rail-logo img { display: block; width: 100%; height: 100%; object-fit: cover; border-radius: 50%; }
.platform-rail-nav { width: 100%; display: flex; flex-direction: column; gap: 4px; margin-top: 30px; }
.platform-rail-nav a { position: relative; display: flex; align-items: center; gap: 11px; min-height: 40px; padding: 0 12px; border-radius: var(--r-ctrl); color: var(--ink-mute); text-decoration: none; font-size: 12px; letter-spacing: .02em; }
.platform-rail-icon { display: inline-grid; place-items: center; width: 18px; height: 18px; flex: 0 0 18px; }
.platform-rail-icon svg { display: block; width: 17px; height: 17px; fill: none; stroke: currentColor; stroke-linecap: round; stroke-linejoin: round; stroke-width: 1.5; }
.platform-rail-nav a::before { content: ''; position: absolute; left: -16px; top: 6px; bottom: 6px; width: 2px; background: var(--brand); opacity: 0; transition: opacity .2s var(--expo); }
.platform-rail-nav a.active, .platform-rail-nav a:hover { color: var(--brand); }
.platform-rail-nav a.active { background: var(--brand-faint); }
.platform-rail-nav a.active::before { opacity: 1; }
.platform-rail-foot { margin-top: auto; color: var(--ink-mute); font-size: 10px; letter-spacing: .18em; }
</style>
