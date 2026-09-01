<template>
  <div class="platform-page">
    <PlatformRail active="department" />
    <main class="platform-main">
      <PlatformHeader title="部门管理" subtitle="管理本部门可使用的 Agent" />

      <section class="platform-section">
        <div class="platform-section-head">
          <div><h2>{{ user.departmentName }} · Agent 授权</h2><p>开启后，本部门所有成员都可以使用该 Agent</p></div>
          <span class="ops-badge">{{ enabledCount }} 个已开启</span>
        </div>
        <div class="policy-list">
          <article v-for="agent in publishedAgents" :key="agent.key" class="policy-row">
            <div class="policy-main"><strong>{{ agent.name }}</strong><span>{{ agent.shortDescription }}</span></div>
            <button class="policy-switch" :class="{ 'is-on': policy.enabledAgentKeys.includes(agent.key) }" type="button" :aria-label="`${agent.name}${policy.enabledAgentKeys.includes(agent.key) ? '已开启' : '已关闭'}`" @click="toggleDepartmentAgent(agent.key)"><i /></button>
          </article>
        </div>
      </section>

      <section class="platform-section">
        <div class="platform-section-head">
          <div><h2>本部门成员</h2><p>部门成员自动继承已开启 Agent 的使用权限</p></div>
        </div>
        <table class="platform-table department-member-table">
          <thead><tr><th>姓名</th><th>岗位</th><th>状态</th><th>分配管理员权限</th></tr></thead>
          <tbody>
            <tr v-for="member in members" :key="member.userId">
              <td><strong>{{ member.displayName }}</strong></td>
              <td>{{ member.title }}</td>
              <td><span class="task-status done">在职</span></td>
              <td>
                <div class="permission-cell">
                  <UiToggle
                    :model-value="Boolean(member.departmentAdminGranted || member.roles.includes('department_admin'))"
                    :aria-label="`${member.displayName}的管理员权限${permissionState(member)}`"
                    :disabled="!canAssignDepartmentPermissions || member.userId === user.userId || !isAssignableMember(member)"
                    @update:model-value="setDepartmentAdminGranted(member.userId, $event)"
                  />
                  <span class="permission-state">{{ permissionState(member) }}</span>
                </div>
              </td>
            </tr>
          </tbody>
        </table>
      </section>
    </main>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import PlatformHeader from '../components/PlatformHeader.vue';
import PlatformRail from '../components/PlatformRail.vue';
import UiToggle from '../components/ui/UiToggle.vue';
import type { DirectoryUser } from '../domain/agent-platform';
import { useAgentPlatform } from '../composables/useAgentPlatform';

const { user, agents, policy, directoryUsers, canAssignDepartmentPermissions, toggleDepartmentAgent, setDepartmentAdminGranted } = useAgentPlatform();
const publishedAgents = computed(() => agents.value.filter(agent => agent.status === 'published'));
const enabledCount = computed(() => policy.value.enabledAgentKeys.length);
const members = computed(() => directoryUsers.value.filter(member => member.departmentId === user.value.departmentId && member.status === 'active'));

function isAssignableMember(member: DirectoryUser): boolean {
  return member.roles.includes('business') && !member.roles.includes('department_admin') && !member.roles.includes('operator') && !member.roles.includes('super_admin');
}
function permissionState(member: DirectoryUser): string {
  if (member.roles.includes('department_admin')) return '已开启';
  if (!isAssignableMember(member)) return '未开启';
  return member.departmentAdminGranted ? '已开启' : '未开启';
}
</script>

<style scoped>
.department-member-table th:last-child, .department-member-table td:last-child { width: 230px; }
.permission-cell { display: inline-flex; align-items: center; gap: 10px; min-height: 34px; }
.permission-state { color: var(--ink-mute); font-size: 11px; }
.permission-cell:has(.ui-toggle.is-on) .permission-state { color: var(--brand-deep); }
</style>
