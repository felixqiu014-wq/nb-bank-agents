<template>
  <aside class="platform-rail">
    <div class="platform-rail-brand">
      <RouterLink class="platform-rail-logo" to="/" aria-label="平台首页"><img :src="platformLogo" alt="平台标志" /></RouterLink>
      <div class="platform-rail-brand-copy">
        <strong>宁波银行</strong>
        <span>财资智能体平台</span>
      </div>
    </div>
    <nav class="platform-rail-nav" aria-label="主导航">
      <RouterLink v-for="item in items" :key="item.key" :to="item.to" :class="{ active: activeKey === item.key }" :aria-current="activeKey === item.key ? 'page' : undefined">
        <span class="platform-rail-icon" aria-hidden="true">
          <svg viewBox="0 0 20 20" focusable="false">
            <path v-if="item.icon === 'agents'" d="M4 4.5h4v4H4zM12 4.5h4v4h-4zM4 11.5h4v4H4zM12 11.5h4v4h-4z" />
            <path v-else-if="item.icon === 'tasks'" d="M5 4.5h10M5 9.5h10M5 14.5h10M2.5 4.5h.01M2.5 9.5h.01M2.5 14.5h.01" />
            <path v-else-if="item.icon === 'department'" d="M3.5 16V7.5h5V16M11.5 16V4h5v12M2 16h16M5.5 10h1M5.5 12.5h1M13.5 7h1M13.5 9.5h1" />
            <path v-else-if="item.icon === 'platform'" d="M3 16h14M4.5 16V8h3v8M8.5 16V5h3v11M12.5 16v-6h3v6M3 5h14M5 3.5h10" />
            <path v-else-if="item.icon === 'permissions'" d="M5 4.5h10v11H5zM8 7.5h4M8 10.5h4M8 13.5h2" />
            <path v-else d="M4 4h12v12H4zM7 7h6v6H7z" />
          </svg>
        </span><span>{{ item.label }}</span>
      </RouterLink>
    </nav>
    <div class="platform-rail-footer">
      <div class="platform-rail-user" aria-label="当前用户">
        <span class="platform-rail-user-avatar" aria-hidden="true">{{ user.displayName.charAt(0) }}</span>
        <span class="platform-rail-user-copy">
          <strong>{{ user.displayName }}</strong>
          <small>{{ roleLabel(user.roles[0]) }}</small>
        </span>
      </div>
    </div>
  </aside>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { RouterLink, type RouteLocationRaw } from 'vue-router';
import { useAgentPlatform } from '../composables/useAgentPlatform';
import { usePlatformAppearance } from '../composables/usePlatformAppearance';
import { roleLabel } from '../domain/agent-platform';
const props = withDefaults(defineProps<{ active?: string }>(), { active: 'agents' });
const { user, canManageDepartment, canOperateAgents } = useAgentPlatform();
const { platformLogo } = usePlatformAppearance();
type RailItem = { key: string; icon: string; label: string; to: RouteLocationRaw };
const activeKey = computed(() => ['tasks', 'department', 'platform', 'operator', 'operator-permissions'].includes(props.active) ? props.active : 'agents');
const items = computed<RailItem[]>(() => {
  if (user.value.roles.includes('super_admin')) return [
    { key: 'operator', icon: 'operator', label: 'Agent 运维', to: '/operator' },
    { key: 'platform', icon: 'platform', label: '平台管理', to: '/platform' }
  ];
  if (user.value.roles.includes('operator') && !user.value.roles.includes('super_admin')) return [
    { key: 'operator', icon: 'operator', label: 'Agent 运维', to: '/operator' },
    { key: 'operator-permissions', icon: 'permissions', label: '权限分配', to: { path: '/operator', query: { tab: 'permissions' } } }
  ];
  if (user.value.roles.includes('department_admin') && !user.value.roles.includes('super_admin')) return [
    { key: 'department', icon: 'department', label: '部门管理', to: '/department' },
    ...(canOperateAgents.value ? [{ key: 'operator', icon: 'operator', label: 'Agent 运维', to: '/operator' }] : [])
  ];
  const base: RailItem[] = [{ key: 'agents', icon: 'agents', label: '我的 Agent', to: '/' }, { key: 'tasks', icon: 'tasks', label: '我的任务', to: '/tasks' }];
  if (canManageDepartment.value) base.push({ key: 'department', icon: 'department', label: '部门管理', to: '/department' });
  if (canOperateAgents.value && (user.value.roles.includes('super_admin') || user.value.agentOpsGranted)) base.push({ key: 'operator', icon: 'operator', label: 'Agent 运维', to: '/operator' });
  if (canOperateAgents.value && user.value.roles.includes('super_admin')) base.push({ key: 'operator-permissions', icon: 'permissions', label: '权限分配', to: { path: '/operator', query: { tab: 'permissions' } } });
  if (canOperateAgents.value && user.value.roles.includes('super_admin')) base.push({ key: 'platform', icon: 'platform', label: '平台管理', to: '/platform' });
  return base;
});
</script>

<style scoped>
.platform-rail {
  position: fixed;
  inset: 0 auto 0 0;
  z-index: var(--z-rail);
  width: 220px;
  display: flex;
  flex-direction: column;
  align-items: stretch;
  padding: 22px 16px 14px;
  background: var(--rail-bg);
  border-right: 1px solid var(--rail-line);
  box-shadow: 8px 0 28px -24px rgba(15, 23, 42, .7);
}

.platform-rail-brand { display: flex; align-items: center; gap: 12px; min-width: 0; height: 46px; flex: 0 0 46px; }
.platform-rail-logo {
  width: 46px;
  height: 46px;
  flex: 0 0 46px;
  padding: 4px;
  overflow: hidden;
  border: 1px solid var(--rail-line-strong);
  border-radius: 12px;
  background: var(--rail-surface);
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, .12), 0 10px 22px -18px rgba(0, 0, 0, .9);
}

.platform-rail-logo img { display: block; width: 100%; height: 100%; object-fit: cover; border-radius: 8px; }

.platform-rail-brand-copy { min-width: 0; flex: 1 1 auto; display: flex; flex-direction: column; gap: 4px; visibility: visible; opacity: 1; }
.platform-rail-brand-copy strong { overflow: hidden; color: var(--rail-text); font-size: 14px; font-weight: 700; letter-spacing: .04em; text-overflow: ellipsis; white-space: nowrap; }
.platform-rail-brand-copy span { overflow: hidden; color: var(--rail-muted); font-size: 10px; letter-spacing: .08em; text-overflow: ellipsis; white-space: nowrap; }

.platform-rail-nav { width: 100%; display: flex; flex-direction: column; gap: 6px; margin-top: 34px; }

.platform-rail-nav a {
  position: relative;
  display: flex;
  align-items: center;
  gap: 11px;
  min-height: 44px;
  padding: 0 12px;
  border: 1px solid transparent;
  border-radius: var(--r-ctrl);
  color: var(--rail-muted);
  text-decoration: none;
  font-size: 12px;
  font-weight: 550;
  letter-spacing: .02em;
  transition: color var(--dur-fast) var(--expo), background var(--dur-fast) var(--expo), border-color var(--dur-fast) var(--expo);
}

.platform-rail-icon { display: inline-grid; place-items: center; width: 18px; height: 18px; flex: 0 0 18px; }
.platform-rail-icon svg { display: block; width: 17px; height: 17px; fill: none; stroke: currentColor; stroke-linecap: round; stroke-linejoin: round; stroke-width: 1.5; }

.platform-rail-nav a::before {
  content: '';
  position: absolute;
  left: -1px;
  top: 8px;
  bottom: 8px;
  width: 3px;
  border-radius: 0 2px 2px 0;
  background: var(--brand);
  opacity: 0;
  transition: opacity var(--dur-fast) var(--expo);
}

.platform-rail-nav a:hover { color: var(--rail-text); background: var(--rail-surface-hover); }
.platform-rail-nav a.active { color: var(--rail-text); background: var(--rail-surface); border-color: var(--rail-line); box-shadow: inset 0 1px 0 rgba(255, 255, 255, .04); }
.platform-rail-nav a.active::before { opacity: 1; }
.platform-rail-nav a:focus-visible { outline: 0; box-shadow: inset 0 0 0 1px var(--brand-soft); }

.platform-rail-footer { margin-top: auto; padding-top: 14px; border-top: 1px solid var(--rail-line); }

.platform-rail-user {
  display: flex;
  align-items: center;
  gap: 9px;
  min-height: 52px;
  margin-top: 11px;
  padding: 8px;
  border: 1px solid var(--rail-line);
  border-radius: var(--r-card);
  background: var(--rail-surface);
}

.platform-rail-user-avatar {
  display: grid;
  place-items: center;
  width: 28px;
  height: 28px;
  flex: 0 0 28px;
  border: 1px solid rgba(94, 143, 255, .46);
  border-radius: 8px;
  color: #E7EEFF;
  background: rgba(51, 112, 255, .24);
  font-size: 13px;
  font-weight: 700;
}

.platform-rail-user-copy { min-width: 0; display: flex; flex-direction: column; gap: 2px; }
.platform-rail-user-copy strong { overflow: hidden; color: var(--rail-text); font-size: 11px; font-weight: 650; text-overflow: ellipsis; white-space: nowrap; }
.platform-rail-user-copy small { overflow: hidden; color: var(--rail-muted); font-size: 10px; text-overflow: ellipsis; white-space: nowrap; }

@media (max-width: 720px) {
  .platform-rail { width: 64px !important; padding: 18px 10px 12px; }
  .platform-rail-brand { justify-content: center; }
  .platform-rail-brand-copy { display: none; }
  .platform-rail-logo { width: 42px; height: 42px; }
  .platform-rail-nav { margin-top: 28px; }
  .platform-rail-nav a { justify-content: center; gap: 0; padding: 0; }
  .platform-rail-nav a > span:last-child { display: none; }
  .platform-rail-footer { display: flex; flex-direction: column; align-items: center; }
  .platform-rail-user { width: 42px; justify-content: center; margin-top: 0; padding: 6px; }
  .platform-rail-user-copy { display: none; }
}
</style>
