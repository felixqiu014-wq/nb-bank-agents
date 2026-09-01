<template>
  <div class="platform-page">
    <PlatformRail :active="activeTab === 'permissions' ? 'operator-permissions' : 'operator'" />
    <main class="platform-main">
      <PlatformHeader
        :title="activeTab === 'permissions' ? '权限分配' : 'Agent 运维'"
        :subtitle="activeTab === 'permissions' ? permissionSubtitle : '配置、测试和发布平台内的全部 Agent'"
      />

      <template v-if="activeTab === 'permissions'">
        <div class="operator-permission-meta">
          <span class="ops-badge">{{ assignableMembers.length }} 位可分配</span>
        </div>
        <table class="platform-table operator-member-table" :class="{ 'has-admin-permission': canAssignDepartmentPermissions }">
          <thead><tr><th>姓名</th><th>所属部门</th><th>岗位</th><th>状态</th><th>分配运维权限</th><th v-if="canAssignDepartmentPermissions">分配部门管理权限</th></tr></thead>
          <tbody>
            <tr v-for="member in operatorMembers" :key="member.userId">
              <td><strong>{{ member.displayName }}</strong></td>
              <td>{{ departmentName(member.departmentId) }}</td>
              <td>{{ member.title }}</td>
              <td><span class="task-status done">在职</span></td>
              <td>
                <div class="permission-cell">
                  <UiToggle
                    :model-value="Boolean(member.agentOpsGranted)"
                    :aria-label="`${member.displayName}的运维权限${member.agentOpsGranted ? '已开启' : '未开启'}`"
                    :disabled="!isAssignableMember(member)"
                    @update:model-value="setAgentOpsGranted(member.userId, $event)"
                  />
                  <span class="permission-state">{{ permissionState(member) }}</span>
                </div>
              </td>
              <td v-if="canAssignDepartmentPermissions">
                <div class="permission-cell">
                  <UiToggle
                    :model-value="Boolean(member.departmentAdminGranted || member.roles.includes('department_admin'))"
                    :aria-label="`${member.displayName}的部门管理权限${departmentPermissionState(member)}`"
                    :disabled="!isDepartmentPermissionAssignable(member)"
                    @update:model-value="setDepartmentAdminGranted(member.userId, $event)"
                  />
                  <span class="permission-state">{{ departmentPermissionState(member) }}</span>
                </div>
              </td>
            </tr>
          </tbody>
        </table>
      </template>

      <template v-else>
      <section class="platform-toolbar operator-agent-toolbar">
        <div class="operator-agent-heading"><h2>Agent 列表</h2><p>运维人员可维护全部 Agent</p></div>
        <div class="operator-agent-filters" role="search" aria-label="Agent 列表筛选">
          <label class="operator-agent-search">
            <span>搜索</span>
            <UiInput v-model="operatorSearch" aria-label="搜索 Agent 名称、描述或所属部门" placeholder="搜索 Agent 名称、描述..." />
          </label>
          <UiSelect v-model="operatorCategory" label="分类" aria-label="按分类筛选" :width="132" :options="operatorCategoryOptions" />
          <UiSelect v-model="operatorStatus" label="状态" aria-label="按状态筛选" :width="132" :options="operatorStatusOptions" />
          <UiSelect v-model="operatorDepartment" label="所属部门" aria-label="按所属部门筛选" :width="164" :options="operatorDepartmentOptions" />
        </div>
      </section>

      <table class="platform-table operator-agent-table">
        <thead><tr><th>Agent</th><th>分类</th><th>模板</th><th>状态</th><th>所属部门</th><th>操作</th></tr></thead>
        <tbody>
          <tr v-for="agent in filteredOperatorAgents" :key="agent.key">
            <td><strong>{{ agent.name }}</strong><div class="table-subtext">{{ agent.shortDescription }}</div></td>
            <td>{{ agent.category }}</td>
            <td>{{ templateLabel(agent.template) }}</td>
            <td><span class="ops-badge" :class="{ 'is-testing': agent.status === 'testing', 'is-pending': agent.status === 'pending-release' }">{{ statusLabel(agent.status) }}</span></td>
            <td>{{ agent.owner }}</td>
            <td>
              <div class="table-actions">
                <UiButton size="sm" @click="openConfig(agent)">配置</UiButton>
                <UiButton size="sm" variant="secondary" @click="runSample(agent)">测试样例</UiButton>
                <UiButton v-if="agent.status === 'pending-release'" size="sm" variant="primary" @click="publishAgent(agent)">发布</UiButton>
                <UiButton v-if="agent.status === 'published'" size="sm" @click="openLogs(agent)">查看日志</UiButton>
              </div>
            </td>
          </tr>
          <tr v-if="filteredOperatorAgents.length === 0">
            <td colspan="6" class="operator-agent-empty">没有匹配的 Agent</td>
          </tr>
        </tbody>
      </table>

      <section class="platform-section">
        <div class="platform-section-head"><div><h2>最近测试</h2><p>使用平台维护的脱敏样例，不产生正式业务任务</p></div></div>
        <div class="ops-list">
          <article v-for="item in recentTests" :key="item.id" class="ops-row">
            <div class="ops-main"><strong>{{ item.name }}</strong><span>{{ item.agent }} · {{ item.time }}</span></div>
            <span class="task-status done">{{ item.status }}</span>
          </article>
        </div>
      </section>
      </template>
    </main>

    <div v-if="modal" class="ops-modal-layer" role="presentation" @click.self="closeModal">
      <section class="ops-modal" :class="{ 'ops-modal-wide': modal === 'logs' }" role="dialog" aria-modal="true" aria-labelledby="operatorModalTitle">
        <header class="ops-modal-head">
          <div><span class="ops-modal-kicker">AGENT OPERATIONS</span><h2 id="operatorModalTitle">{{ modalTitle }}</h2></div>
          <button class="ops-modal-close" type="button" aria-label="关闭弹窗" @click="closeModal">×</button>
        </header>

        <div v-if="modal === 'test' && selectedAgent" class="ops-modal-body">
          <div class="ops-result-intro"><div><strong>{{ selectedAgent.name }}</strong><span>脱敏样例 · 不产生正式业务任务</span></div><span class="ops-result-status" :class="{ 'is-failed': !samplePassed }">{{ samplePassed ? '通过' : '未通过' }}</span></div>
          <p class="ops-modal-copy">已使用平台维护的标准样例运行 {{ selectedAgent.name }}，以下为本次检查结果。</p>
          <div class="ops-check-list">
            <div v-for="check in sampleChecks" :key="check.name" class="ops-check-row"><span class="ops-check-icon" :class="{ 'is-failed': !check.passed }">{{ check.passed ? '✓' : '!' }}</span><div><strong>{{ check.name }}</strong><span>{{ check.detail }}</span></div><em :class="{ 'is-failed': !check.passed }">{{ check.passed ? '通过' : '未通过' }}</em></div>
          </div>
          <footer class="ops-modal-foot"><span class="ops-run-time">完成于 {{ sampleCompletedAt }}</span><UiButton @click="runSample(selectedAgent)">重新运行</UiButton><UiButton v-if="samplePassed && selectedAgent.status === 'pending-release'" variant="primary" @click="publishAgent(selectedAgent); closeModal()">提交发布</UiButton><UiButton v-else variant="primary" @click="closeModal">完成</UiButton></footer>
        </div>

        <div v-else-if="modal === 'logs' && selectedAgent" class="ops-modal-body">
          <div class="ops-log-summary"><div><strong>{{ selectedAgent.name }}</strong><span>{{ selectedAgent.owner }}</span></div><span class="ops-badge">最近 24 小时</span></div>
          <div class="ops-log-list">
            <div v-for="entry in logEntries" :key="entry.id" class="ops-log-row"><time>{{ entry.time }}</time><span class="ops-log-level" :class="`is-${entry.level.toLowerCase()}`">{{ entry.level }}</span><p>{{ entry.message }}</p></div>
          </div>
          <footer class="ops-modal-foot"><UiButton @click="closeModal">关闭</UiButton></footer>
        </div>
      </section>
    </div>

    <div v-if="toastVisible" class="ops-toast" role="status" aria-live="polite">{{ toastText }}</div>
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import PlatformHeader from '../components/PlatformHeader.vue';
import PlatformRail from '../components/PlatformRail.vue';
import UiButton from '../components/ui/UiButton.vue';
import UiInput from '../components/ui/UiInput.vue';
import UiSelect from '../components/ui/UiSelect.vue';
import UiToggle from '../components/ui/UiToggle.vue';
import { loadAgentTemplateOverrides } from '../domain/agent-platform';
import type { AgentManifest, AgentStatus, AgentTemplate, DirectoryUser } from '../domain/agent-platform';
import { AGENT_CATEGORY_ORDER } from '../domain/agent-identity';
import { allBotConfigs, composePrompt, loadConfig, normalizeBotConfig } from '../bot/ai-config-data';
import { mappingTemplateStats, mappingTemplatesForAgent } from '../domain/agent-mapping-config';
import { useAgentPlatform } from '../composables/useAgentPlatform';

type ModalKind = 'test' | 'logs' | null;
interface RecentTest { id: string; name: string; agent: string; time: string; status: string }
interface SampleCheck { name: string; detail: string; passed: boolean }
interface LogEntry { id: string; time: string; level: 'INFO' | 'WARN'; message: string }

const { user, agents, directoryUsers, departments, canAssignAgentOpsPermissions, canAssignDepartmentPermissions, setAgentStatus, setAgentOpsGranted, setDepartmentAdminGranted } = useAgentPlatform();
const route = useRoute();
const router = useRouter();
const activeTab = computed(() => route.query.tab === 'permissions' && canAssignAgentOpsPermissions.value && !user.value.roles.includes('super_admin') ? 'permissions' : 'agents');
const permissionSubtitle = computed(() => user.value.roles.includes('super_admin')
  ? '为各部门成员分配运维和部门管理能力'
  : '为各部门成员分配 Agent 运维能力');
const operatorAgents = computed(() => agents.value.map(agent => ({ ...cloneAgent(agent), template: loadAgentTemplateOverrides()[agent.key] || agent.template })));
const operatorSearch = ref('');
const operatorCategory = ref('');
const operatorStatus = ref('');
const operatorDepartment = ref('');
const operatorCategoryOptions = computed(() => {
  const categories = Array.from(new Set(operatorAgents.value.map(agent => agent.category).filter(Boolean)));
  const orderedCategories = AGENT_CATEGORY_ORDER.filter(category => categories.includes(category));
  const additionalCategories = categories.filter(category => !AGENT_CATEGORY_ORDER.includes(category as typeof AGENT_CATEGORY_ORDER[number]));
  return [
    { value: '', label: '全部分类' },
    ...[...orderedCategories, ...additionalCategories].map(category => ({ value: category, label: category }))
  ];
});
const operatorStatusOptions = computed(() => {
  const statusOrder: AgentStatus[] = ['published', 'pending-release', 'testing', 'draft', 'disabled', 'planned'];
  return [
    { value: '', label: '全部状态' },
    ...statusOrder.filter(status => operatorAgents.value.some(agent => agent.status === status)).map(status => ({ value: status, label: statusLabel(status) }))
  ];
});
const operatorDepartmentOptions = computed(() => [
  { value: '', label: '全部部门' },
  ...Array.from(new Set(operatorAgents.value.map(agent => agent.owner).filter(Boolean))).map(owner => ({ value: owner, label: owner }))
]);
const filteredOperatorAgents = computed(() => {
  const keyword = operatorSearch.value.trim().toLocaleLowerCase();
  return operatorAgents.value.filter(agent => {
    const searchableText = [agent.name, agent.shortDescription, agent.category, templateLabel(agent.template), statusLabel(agent.status), agent.owner]
      .join(' ')
      .toLocaleLowerCase();
    return (!keyword || searchableText.includes(keyword))
      && (!operatorCategory.value || agent.category === operatorCategory.value)
      && (!operatorStatus.value || agent.status === operatorStatus.value)
      && (!operatorDepartment.value || agent.owner === operatorDepartment.value);
  });
});
const modal = ref<ModalKind>(null);
const selectedAgentKey = ref('');
const toastVisible = ref(false);
const toastText = ref('');
const sampleCompletedAt = ref('');
let toastTimer: number | undefined;

const recentTests = ref<RecentTest[]>([
  { id: 'recent-financing', name: '融资资料主流程', agent: '融资管理助手', time: '今天 09:42', status: '通过' },
  { id: 'recent-audit', name: '审核意见输出', agent: '方案预审', time: '昨天 16:18', status: '通过' }
]);
const selectedAgent = computed(() => operatorAgents.value.find(agent => agent.key === selectedAgentKey.value) || null);
const operatorMembers = computed(() => directoryUsers.value.filter(member => member.status === 'active'
  && !member.roles.includes('operator') && !member.roles.includes('super_admin')
  && member.roles.some(role => role === 'business' || role === 'department_admin')
  && (!user.value.roles.includes('department_admin') || member.departmentId === user.value.departmentId)));
const assignableMembers = computed(() => operatorMembers.value.filter(isAssignableMember));
const modalTitle = computed(() => modal.value === 'test' ? `测试结果 · ${selectedAgent.value?.name || ''}` : `运行日志 · ${selectedAgent.value?.name || ''}`);
function checksForAgent(agent: AgentManifest | null): SampleCheck[] {
  if (!agent) return [];
  const savedConfig = loadConfig().bots[agent.key] || normalizeBotConfig(allBotConfigs[agent.key] || allBotConfigs.home);
  const templates = mappingTemplatesForAgent(agent.key);
  const mappingTemplate = templates.find(template => template.id === savedConfig.mappingTemplateId) || templates[0];
  const mapping = mappingTemplate ? mappingTemplateStats(mappingTemplate) : { totalFields: 0, mappedFields: 0, coverage: 100, requiredMappedFields: 0, requiredFields: 0, canRun: true };
  return [
    { name: '模板加载', detail: `${templateLabel(agent.template)}模板已载入`, passed: true },
    { name: '基本资料', detail: `${agent.name} 的名称和副标题已配置`, passed: Boolean(agent.name.trim() && agent.shortDescription.trim()) },
    { name: '提示词与知识库', detail: `系统提示词已配置，已挂载 ${savedConfig.knowledgeBaseIds.length} 个知识库来源`, passed: Boolean(composePrompt(savedConfig.prompt).trim() && savedConfig.knowledgeBaseIds.length) },
    { name: '数据映射覆盖度', detail: mapping.totalFields ? `必选字段 ${mapping.requiredMappedFields}/${mapping.requiredFields}，总覆盖度 ${mapping.coverage}%` : '当前入口不要求数据映射模板', passed: mapping.totalFields === 0 || mapping.canRun },
    { name: '结果输出', detail: `${agent.needsConfirmation ? '生成待确认结果卡' : '生成标准结果摘要'}，耗时 1.8 秒`, passed: true }
  ];
}
const sampleChecks = computed<SampleCheck[]>(() => checksForAgent(selectedAgent.value));
const samplePassed = computed(() => sampleChecks.value.length > 0 && sampleChecks.value.every(check => check.passed));
const logEntries = computed<LogEntry[]>(() => selectedAgent.value ? [
  { id: `${selectedAgent.value.key}-1`, time: '10:32:18', level: 'INFO', message: `加载 ${selectedAgent.value.name} 配置` },
  { id: `${selectedAgent.value.key}-2`, time: '10:32:19', level: 'INFO', message: `模板校验通过，使用${templateLabel(selectedAgent.value.template)}运行时` },
  { id: `${selectedAgent.value.key}-3`, time: '10:32:20', level: 'INFO', message: '健康检查通过，当前实例可接受业务调用' },
  { id: `${selectedAgent.value.key}-4`, time: '10:31:47', level: 'WARN', message: '最近一次配置变更尚未发布到生产环境' }
] : []);

function cloneAgent(agent: AgentManifest): AgentManifest {
  return { ...agent, capabilities: agent.capabilities.map(item => ({ ...item })), tags: [...agent.tags] };
}
function templateLabel(value: AgentTemplate): string { return ({ task: '任务型', review: '审核型', dashboard: '看板型', chat: '对话型' } as Record<AgentTemplate, string>)[value]; }
function statusLabel(value: AgentStatus): string { return ({ draft: '草稿', testing: '测试中', 'pending-release': '待发布', published: '已发布', disabled: '已停用', planned: '待建设' } as Record<AgentStatus, string>)[value]; }
function departmentName(departmentId: string): string { return departments.value.find(department => department.departmentId === departmentId)?.name || '未分配部门'; }
function isAssignableMember(member: DirectoryUser): boolean {
  return member.roles.some(role => role === 'business' || role === 'department_admin') && !member.roles.includes('operator') && !member.roles.includes('super_admin');
}
function permissionState(member: DirectoryUser): string {
  return isAssignableMember(member) && member.agentOpsGranted ? '已开启' : '未开启';
}
function isDepartmentPermissionAssignable(member: DirectoryUser): boolean {
  return member.roles.includes('business') && !member.roles.includes('department_admin') && !member.roles.includes('operator') && !member.roles.includes('super_admin');
}
function departmentPermissionState(member: DirectoryUser): string {
  if (member.roles.includes('department_admin')) return '已开启';
  if (!isDepartmentPermissionAssignable(member)) return '未开启';
  return member.departmentAdminGranted ? '已开启' : '未开启';
}
function openConfig(agent: AgentManifest): void { router.push({ name: 'ai-config', query: { agent: agent.key } }); }
function runSample(agent: AgentManifest): void {
  selectedAgentKey.value = agent.key;
  sampleCompletedAt.value = new Date().toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  const checks = checksForAgent(agent);
  const passed = checks.length > 0 && checks.every(check => check.passed);
  if (agent.status !== 'published') setAgentStatus(agent.key, passed ? 'pending-release' : 'testing');
  recentTests.value = [{ id: `recent-${Date.now()}`, name: `${agent.name}标准样例`, agent: agent.name, time: '刚刚', status: passed ? '通过' : '未通过' }, ...recentTests.value].slice(0, 4);
  modal.value = 'test';
}
function publishAgent(agent: AgentManifest): void {
  const checks = checksForAgent(agent);
  if (agent.status !== 'pending-release' || checks.length === 0 || !checks.every(check => check.passed)) return;
  setAgentStatus(agent.key, 'published');
  showToast(`${agent.name} 已发布，等待部门授权`);
}
function openLogs(agent: AgentManifest): void { selectedAgentKey.value = agent.key; modal.value = 'logs'; }
function closeModal(): void { modal.value = null; }
function showToast(message: string): void { toastText.value = message; toastVisible.value = true; window.clearTimeout(toastTimer); toastTimer = window.setTimeout(() => { toastVisible.value = false; }, 2400); }
function handleKeydown(event: KeyboardEvent): void { if (event.key === 'Escape' && modal.value) closeModal(); }
onMounted(() => window.addEventListener('keydown', handleKeydown));
onBeforeUnmount(() => { window.removeEventListener('keydown', handleKeydown); window.clearTimeout(toastTimer); });
</script>

<style scoped>
.table-subtext { margin-top: 4px; color: var(--ink-mute); font-size: 10px; line-height: 1.5; }
.table-actions { display: flex; align-items: center; gap: 6px; }
.operator-agent-toolbar { align-items: flex-start; }
.operator-agent-heading { flex: 0 0 auto; }
.operator-agent-filters { display: flex; align-items: flex-end; flex-wrap: wrap; justify-content: flex-end; gap: 12px; margin-left: auto; }
.operator-agent-search { display: grid; flex: 0 0 240px; gap: 6px; color: var(--ink-mute); font-size: 11px; }
.operator-agent-search .ui-input { width: 100%; }
.operator-agent-table { table-layout: fixed; }
.operator-agent-table th:nth-child(1), .operator-agent-table td:nth-child(1) { width: 29%; }
.operator-agent-table th:nth-child(2), .operator-agent-table td:nth-child(2) { width: 11%; }
.operator-agent-table th:nth-child(3), .operator-agent-table td:nth-child(3) { width: 9%; }
.operator-agent-table th:nth-child(4), .operator-agent-table td:nth-child(4) { width: 10%; }
.operator-agent-table th:nth-child(5), .operator-agent-table td:nth-child(5) { width: 14%; }
.operator-agent-table th:last-child, .operator-agent-table td:last-child { width: 27%; text-align: left; }
.operator-agent-table .table-actions { justify-content: flex-start; flex-wrap: wrap; }
.operator-agent-empty { padding: 32px 14px !important; color: var(--ink-mute); text-align: center !important; }
.ops-badge.is-testing { border-color: var(--line); color: var(--ink-mute); }
.ops-badge.is-pending { border-color: var(--line-gold); color: var(--brand-deep); background: var(--brand-faint); }
.ops-modal-layer { position: fixed; inset: 0; z-index: var(--z-modal); display: flex; align-items: center; justify-content: center; padding: 24px; background: rgba(17, 24, 36, .26); }
.ops-modal { width: min(620px, calc(100vw - 32px)); max-height: min(760px, calc(100vh - 48px)); overflow: auto; border: 1px solid var(--line); border-radius: var(--r-card); background: var(--paper-1); box-shadow: var(--elev-3); }
.ops-modal-wide { width: min(760px, calc(100vw - 32px)); }
.ops-modal-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 20px; padding: 22px 24px 18px; border-bottom: 1px solid var(--line); }
.ops-modal-kicker { color: var(--brand); font-size: 10px; letter-spacing: .2em; }
.ops-modal-head h2 { margin: 7px 0 0; font-family: var(--serif); font-size: 21px; }
.ops-modal-close { border: 0; background: transparent; color: var(--ink-mute); font-size: 24px; line-height: 1; cursor: pointer; }
.ops-modal-close:hover { color: var(--risk); }
.ops-modal-body { padding: 22px 24px 24px; }
.ops-modal-foot { display: flex; align-items: center; justify-content: flex-end; gap: 8px; margin-top: 24px; padding-top: 16px; border-top: 1px solid var(--line); }
.ops-result-intro, .ops-log-summary { display: flex; align-items: center; justify-content: space-between; gap: 16px; padding: 14px; border: 1px solid var(--line-gold); border-radius: var(--r-ctrl); background: var(--brand-faint); }
.ops-result-intro strong, .ops-log-summary strong { display: block; font-size: 14px; }
.ops-result-intro span:not(.ops-result-status), .ops-log-summary span { display: block; margin-top: 5px; color: var(--ink-mute); font-size: 11px; }
.ops-result-status { color: var(--up); font-size: 12px; font-weight: 600; }
.ops-result-status.is-failed, .ops-check-row em.is-failed { color: var(--risk); }
.ops-modal-copy { margin: 18px 0 12px; color: var(--ink-mute); font-size: 12px; line-height: 1.7; }
.ops-check-list { display: grid; gap: 8px; }
.ops-check-row { display: flex; align-items: center; gap: 10px; min-height: 54px; padding: 0 12px; border: 1px solid var(--line); border-radius: var(--r-ctrl); }
.ops-check-icon { display: inline-flex; align-items: center; justify-content: center; box-sizing: border-box; width: 20px; height: 20px; flex: 0 0 20px; padding: 0; border-radius: 50%; background: rgba(14, 122, 79, .12); color: var(--up); font-size: 12px; line-height: 1; text-align: center; }
.ops-check-icon.is-failed { background: rgba(180, 58, 42, .1); color: var(--risk); }
.ops-check-row div { min-width: 0; flex: 1; }
.ops-check-row strong, .ops-check-row > div > span { display: block; }
.ops-check-row strong { color: var(--ink-soft); font-size: 12px; }
.ops-check-row > div > span { margin-top: 4px; color: var(--ink-mute); font-size: 11px; }
.ops-check-row em { color: var(--up); font-size: 11px; font-style: normal; }
.ops-run-time { margin-right: auto; color: var(--ink-mute); font-size: 11px; }
.ops-log-list { display: grid; gap: 0; margin-top: 16px; border: 1px solid var(--line); border-radius: var(--r-ctrl); overflow: hidden; }
.ops-log-row { display: grid; grid-template-columns: 72px 52px minmax(0, 1fr); align-items: center; gap: 10px; min-height: 46px; padding: 0 12px; border-bottom: 1px solid var(--line); font-size: 11px; }
.ops-log-row:last-child { border-bottom: 0; }
.ops-log-row time { color: var(--ink-mute); font-variant-numeric: tabular-nums; }
.ops-log-level { font-size: 10px; font-weight: 600; }
.ops-log-level.is-info { color: var(--up); }
.ops-log-level.is-warn { color: var(--down); }
.ops-log-row p { margin: 0; color: var(--ink-soft); }
.ops-toast { position: fixed; right: 24px; bottom: 24px; z-index: var(--z-toast); padding: 11px 16px; border: 1px solid var(--line-gold); border-radius: var(--r-ctrl); background: var(--paper-1); color: var(--ink-soft); box-shadow: var(--elev-2); font-size: 12px; }
.operator-permission-meta { display: flex; justify-content: flex-end; margin: 28px 0 10px; }
.operator-member-table th:last-child, .operator-member-table td:last-child { width: 230px; }
.operator-member-table.has-admin-permission th:nth-last-child(-n+2), .operator-member-table.has-admin-permission td:nth-last-child(-n+2) { width: 230px; }
.permission-cell { display: inline-flex; align-items: center; gap: 10px; min-height: 34px; }
.permission-state { color: var(--ink-mute); font-size: 11px; }
.permission-cell:has(.ui-toggle.is-on) .permission-state { color: var(--brand-deep); }
@media (max-width: 680px) {
  .ops-modal-layer { align-items: flex-start; padding: 16px; overflow-y: auto; }
  .ops-modal { max-height: calc(100vh - 32px); }
  .ops-modal-head, .ops-modal-body { padding-inline: 18px; }
  .ops-modal-foot { flex-wrap: wrap; }
  .ops-run-time { width: 100%; margin-right: 0; }
  .ops-log-row { grid-template-columns: 64px 46px minmax(0, 1fr); gap: 7px; }
}
</style>
