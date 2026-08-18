<template>
  <div class="platform-page"><PlatformRail active="department" /><main class="platform-main"><PlatformHeader title="部门管理" subtitle="管理本部门可使用的 Agent" />
    <section class="platform-section"><div class="platform-section-head"><div><h2>{{ user.departmentName }} · Agent 授权</h2><p>开启后，本部门所有成员都可以使用该 Agent</p></div><span class="ops-badge">{{ enabledCount }} 个已开启</span></div>
      <div class="policy-list"><article v-for="agent in agents.filter(item => item.status === 'published')" :key="agent.key" class="policy-row"><div class="policy-main"><strong>{{ agent.name }}</strong><span>{{ agent.shortDescription }}</span></div><button class="policy-switch" :class="{ 'is-on': policy.enabledAgentKeys.includes(agent.key) }" type="button" :aria-label="`${agent.name}${policy.enabledAgentKeys.includes(agent.key) ? '已开启' : '已关闭'}`" @click="toggleDepartmentAgent(agent.key)"><i /></button></article></div>
    </section>
    <section class="platform-section"><div class="platform-section-head"><div><h2>本部门成员</h2><p>部门成员自动继承已开启 Agent 的使用权限</p></div></div><table class="platform-table"><thead><tr><th>姓名</th><th>岗位</th><th>状态</th></tr></thead><tbody><tr v-for="member in members" :key="member.name"><td>{{ member.name }}</td><td>{{ member.title }}</td><td><span class="task-status done">在职</span></td></tr></tbody></table></section>
  </main></div>
</template>
<script setup lang="ts">
import { computed } from 'vue';
import PlatformHeader from '../components/PlatformHeader.vue'; import PlatformRail from '../components/PlatformRail.vue';
import { useAgentPlatform } from '../composables/useAgentPlatform';
const { user, agents, policy, toggleDepartmentAgent } = useAgentPlatform();
const enabledCount = computed(() => policy.value.enabledAgentKeys.length);
const members = [{ name: '吴跃', title: '财务主管' }, { name: '李娜', title: '资金专员' }, { name: '周宁', title: '核算专员' }];
</script>
