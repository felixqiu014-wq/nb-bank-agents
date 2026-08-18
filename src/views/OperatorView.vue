<template>
  <div class="platform-page">
    <PlatformRail active="operator" />
    <main class="platform-main">
      <PlatformHeader title="Agent 运维" subtitle="配置、测试和发布平台内的全部 Agent" />

      <section class="platform-toolbar">
        <div><h2>Agent 列表</h2><p>运维人员可维护全部 Agent</p></div>
        <UiButton variant="primary" @click="openCreate">新建 Agent</UiButton>
      </section>

      <table class="platform-table">
        <thead><tr><th>Agent</th><th>模板</th><th>当前版本</th><th>状态</th><th>负责人</th><th>操作</th></tr></thead>
        <tbody>
          <tr v-for="agent in operatorAgents" :key="agent.key">
            <td><strong>{{ agent.name }}</strong><div class="table-subtext">{{ agent.shortDescription }}</div></td>
            <td>{{ templateLabel(agent.template) }}</td>
            <td>{{ agent.version }}</td>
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
    </main>

    <div v-if="modal" class="ops-modal-layer" role="presentation" @click.self="closeModal">
      <section class="ops-modal" :class="{ 'ops-modal-wide': modal === 'logs' }" role="dialog" aria-modal="true" aria-labelledby="operatorModalTitle">
        <header class="ops-modal-head">
          <div><span class="ops-modal-kicker">AGENT OPERATIONS</span><h2 id="operatorModalTitle">{{ modalTitle }}</h2></div>
          <button class="ops-modal-close" type="button" aria-label="关闭弹窗" @click="closeModal">×</button>
        </header>

        <form v-if="modal === 'create'" class="ops-modal-body ops-agent-form" @submit.prevent="saveAgent">
          <div class="ops-form-grid">
            <label class="ops-field ops-field-wide"><span>Agent 名称</span><input v-model.trim="form.name" required placeholder="例如：合同要素抽取" /></label>
            <label class="ops-field"><span>业务分类</span><input v-model.trim="form.category" required placeholder="例如：内控审核" /></label>
            <label class="ops-field"><span>负责人</span><input v-model.trim="form.owner" required placeholder="负责人或团队" /></label>
            <label class="ops-field"><span>版本号</span><input v-model.trim="form.version" required placeholder="v1.0" /></label>
            <div class="ops-field"><span>模板类型</span><UiSelect v-model="form.template" :width="260" :options="templateOptions" /></div>
            <div class="ops-field"><span>业务入口</span><UiSelect v-model="form.entry" :width="260" :options="entryOptions" /></div>
            <label class="ops-field ops-field-wide"><span>描述</span><textarea v-model.trim="form.shortDescription" required rows="3" placeholder="说明这个 Agent 解决什么问题" /></label>
          </div>
          <div class="ops-check-grid">
            <label><input v-model="form.requiresUpload" type="checkbox" />需要上传资料</label>
            <label><input v-model="form.needsConfirmation" type="checkbox" />结果需要人工确认</label>
          </div>
          <footer class="ops-modal-foot"><UiButton type="button" @click="closeModal">取消</UiButton><UiButton variant="primary" type="submit">创建 Agent</UiButton></footer>
        </form>

        <div v-else-if="modal === 'test' && selectedAgent" class="ops-modal-body">
          <div class="ops-result-intro"><div><strong>{{ selectedAgent.name }}</strong><span>脱敏样例 · 不产生正式业务任务</span></div><span class="ops-result-status" :class="{ 'is-failed': !samplePassed }">{{ samplePassed ? '通过' : '未通过' }}</span></div>
          <p class="ops-modal-copy">已使用平台维护的标准样例运行 {{ selectedAgent.name }}，以下为本次检查结果。</p>
          <div class="ops-check-list">
            <div v-for="check in sampleChecks" :key="check.name" class="ops-check-row"><span class="ops-check-icon" :class="{ 'is-failed': !check.passed }">{{ check.passed ? '✓' : '!' }}</span><div><strong>{{ check.name }}</strong><span>{{ check.detail }}</span></div><em :class="{ 'is-failed': !check.passed }">{{ check.passed ? '通过' : '未通过' }}</em></div>
          </div>
          <footer class="ops-modal-foot"><span class="ops-run-time">完成于 {{ sampleCompletedAt }}</span><UiButton @click="runSample(selectedAgent)">重新运行</UiButton><UiButton v-if="samplePassed && selectedAgent.status === 'pending-release'" variant="primary" @click="publishAgent(selectedAgent); closeModal()">提交发布</UiButton><UiButton v-else variant="primary" @click="closeModal">完成</UiButton></footer>
        </div>

        <div v-else-if="modal === 'logs' && selectedAgent" class="ops-modal-body">
          <div class="ops-log-summary"><div><strong>{{ selectedAgent.name }}</strong><span>{{ selectedAgent.version }} · {{ selectedAgent.owner }}</span></div><span class="ops-badge">最近 24 小时</span></div>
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
import { computed, onBeforeUnmount, onMounted, reactive, ref } from 'vue';
import { useRouter } from 'vue-router';
import PlatformHeader from '../components/PlatformHeader.vue';
import PlatformRail from '../components/PlatformRail.vue';
import UiButton from '../components/ui/UiButton.vue';
import UiSelect from '../components/ui/UiSelect.vue';
import { loadAgentTemplateOverrides } from '../domain/agent-platform';
import type { AgentManifest, AgentStatus, AgentTemplate } from '../domain/agent-platform';
import { allBotConfigs, loadConfig, normalizeBotConfig } from '../bot/ai-config-data';
import { mappingTemplateStats, mappingTemplatesForAgent } from '../domain/agent-mapping-config';
import { useAgentPlatform } from '../composables/useAgentPlatform';

type ModalKind = 'create' | 'test' | 'logs' | null;
type AgentEntry = 'forecast' | 'financing' | 'analysis' | 'audit' | 'reimburse';
type AgentForm = Pick<AgentManifest, 'name' | 'shortDescription' | 'category' | 'template' | 'version' | 'owner' | 'requiresUpload' | 'needsConfirmation'> & { entry: AgentEntry };
interface RecentTest { id: string; name: string; agent: string; time: string; status: string }
interface SampleCheck { name: string; detail: string; passed: boolean }
interface LogEntry { id: string; time: string; level: 'INFO' | 'WARN'; message: string }

const { agents, upsertAgent, setAgentStatus } = useAgentPlatform();
const router = useRouter();
const operatorAgents = computed(() => agents.value.map(agent => ({ ...cloneAgent(agent), template: loadAgentTemplateOverrides()[agent.key] || agent.template })));
const modal = ref<ModalKind>(null);
const selectedAgentKey = ref('');
const toastVisible = ref(false);
const toastText = ref('');
const sampleCompletedAt = ref('');
let toastTimer: number | undefined;

const templateOptions: Array<{ value: AgentTemplate; label: string }> = [
  { value: 'task', label: '任务型' }, { value: 'review', label: '审核型' }, { value: 'dashboard', label: '看板型' }, { value: 'chat', label: '对话型' }
];
const entryOptions: Array<{ value: AgentEntry; label: string }> = [
  { value: 'forecast', label: '资金预测上传' }, { value: 'financing', label: '融资管理上传' }, { value: 'analysis', label: '经营分析上传' }, { value: 'audit', label: '申请辅助审核' }, { value: 'reimburse', label: '发票报销' }
];
const form = reactive<AgentForm>(emptyForm());
const recentTests = ref<RecentTest[]>([
  { id: 'recent-financing', name: '融资资料主流程', agent: '融资管理 v1.2', time: '今天 09:42', status: '通过' },
  { id: 'recent-audit', name: '审核意见输出', agent: '申请辅助审核 v1.3', time: '昨天 16:18', status: '通过' }
]);
const selectedAgent = computed(() => operatorAgents.value.find(agent => agent.key === selectedAgentKey.value) || null);
const modalTitle = computed(() => modal.value === 'create' ? '新建 Agent' : modal.value === 'test' ? `测试结果 · ${selectedAgent.value?.name || ''}` : `运行日志 · ${selectedAgent.value?.name || ''}`);
function checksForAgent(agent: AgentManifest | null): SampleCheck[] {
  if (!agent) return [];
  const savedConfig = loadConfig().bots[agent.key] || normalizeBotConfig(allBotConfigs[agent.key] || allBotConfigs.home);
  const templates = mappingTemplatesForAgent(agent.key);
  const mappingTemplate = templates.find(template => template.id === savedConfig.mappingTemplateId) || templates[0];
  const mapping = mappingTemplate ? mappingTemplateStats(mappingTemplate) : { totalFields: 0, mappedFields: 0, coverage: 100, requiredMappedFields: 0, requiredFields: 0, canRun: true };
  return [
    { name: '模板加载', detail: `${templateLabel(agent.template)}模板和版本 ${agent.version} 已载入`, passed: true },
    { name: '基本资料', detail: `${agent.name} 的名称和副标题已配置`, passed: Boolean(agent.name.trim() && agent.shortDescription.trim()) },
    { name: '提示词与知识库', detail: `系统提示词已配置，已挂载 ${savedConfig.knowledgeBaseIds.length} 个知识库来源`, passed: Boolean(savedConfig.prompt.system.trim() && savedConfig.knowledgeBaseIds.length) },
    { name: '数据映射覆盖度', detail: mapping.totalFields ? `必选字段 ${mapping.requiredMappedFields}/${mapping.requiredFields}，总覆盖度 ${mapping.coverage}%` : '当前入口不要求数据映射模板', passed: mapping.totalFields === 0 || mapping.canRun },
    { name: '结果输出', detail: `${agent.needsConfirmation ? '生成待确认结果卡' : '生成标准结果摘要'}，耗时 1.8 秒`, passed: true }
  ];
}
const sampleChecks = computed<SampleCheck[]>(() => checksForAgent(selectedAgent.value));
const samplePassed = computed(() => sampleChecks.value.length > 0 && sampleChecks.value.every(check => check.passed));
const logEntries = computed<LogEntry[]>(() => selectedAgent.value ? [
  { id: `${selectedAgent.value.key}-1`, time: '10:32:18', level: 'INFO', message: `加载 ${selectedAgent.value.name} ${selectedAgent.value.version} 配置` },
  { id: `${selectedAgent.value.key}-2`, time: '10:32:19', level: 'INFO', message: `模板校验通过，使用${templateLabel(selectedAgent.value.template)}运行时` },
  { id: `${selectedAgent.value.key}-3`, time: '10:32:20', level: 'INFO', message: '健康检查通过，当前实例可接受业务调用' },
  { id: `${selectedAgent.value.key}-4`, time: '10:31:47', level: 'WARN', message: '最近一次配置变更尚未发布到生产环境' }
] : []);

function emptyForm(): AgentForm {
  return { name: '', shortDescription: '', category: '业务分析', template: 'task', version: 'v0.1', owner: '财务数字化组', requiresUpload: true, needsConfirmation: true, entry: 'forecast' };
}
function cloneAgent(agent: AgentManifest): AgentManifest {
  return { ...agent, capabilities: agent.capabilities.map(item => ({ ...item })), tags: [...agent.tags] };
}
function templateLabel(value: AgentTemplate): string { return ({ task: '任务型', review: '审核型', dashboard: '看板型', chat: '对话型' } as Record<AgentTemplate, string>)[value]; }
function statusLabel(value: AgentStatus): string { return ({ draft: '草稿', testing: '测试中', 'pending-release': '待发布', published: '已发布', disabled: '已停用' } as Record<AgentStatus, string>)[value]; }
function openCreate(): void { Object.assign(form, emptyForm()); selectedAgentKey.value = ''; modal.value = 'create'; }
function openConfig(agent: AgentManifest): void { router.push({ name: 'ai-config', query: { agent: agent.key } }); }
function saveAgent(): void {
  if (!form.name.trim() || !form.shortDescription.trim()) return;
  const key = `custom-${Date.now()}`;
  const routes: Record<AgentEntry, AgentManifest['route']> = {
    forecast: { name: 'upload-review', query: { target: 'forecast' } },
    financing: { name: 'upload-review', query: { target: 'financing' } },
    analysis: { name: 'upload-review', query: { target: 'analysis' } },
    audit: { name: 'audit' },
    reimburse: { name: 'reimburse' }
  };
  const created: AgentManifest = { ...form, key, status: 'draft', mark: '新', description: form.shortDescription, capabilities: [], tags: [], route: routes[form.entry] };
  upsertAgent(created);
  showToast(`${form.name} 已创建为草稿，请先完成配置和测试`);
  closeModal();
}
function runSample(agent: AgentManifest): void {
  selectedAgentKey.value = agent.key;
  sampleCompletedAt.value = new Date().toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  const checks = checksForAgent(agent);
  const passed = checks.length > 0 && checks.every(check => check.passed);
  if (agent.status !== 'published') setAgentStatus(agent.key, passed ? 'pending-release' : 'testing');
  recentTests.value = [{ id: `recent-${Date.now()}`, name: `${agent.name}标准样例`, agent: `${agent.name} ${agent.version}`, time: '刚刚', status: passed ? '通过' : '未通过' }, ...recentTests.value].slice(0, 4);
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
.ops-badge.is-testing { border-color: var(--line); color: var(--ink-mute); }
.ops-badge.is-pending { border-color: var(--line-gold); color: var(--brand-deep); background: var(--brand-faint); }
.ops-modal-layer { position: fixed; inset: 0; z-index: var(--z-modal); display: flex; align-items: center; justify-content: center; padding: 24px; background: rgba(42, 36, 28, .26); }
.ops-modal { width: min(620px, calc(100vw - 32px)); max-height: min(760px, calc(100vh - 48px)); overflow: auto; border: 1px solid var(--line); border-radius: var(--r-card); background: var(--paper-1); box-shadow: var(--elev-3); }
.ops-modal-wide { width: min(760px, calc(100vw - 32px)); }
.ops-modal-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 20px; padding: 22px 24px 18px; border-bottom: 1px solid var(--line); }
.ops-modal-kicker { color: var(--brand); font-size: 10px; letter-spacing: .2em; }
.ops-modal-head h2 { margin: 7px 0 0; font-family: var(--serif); font-size: 21px; }
.ops-modal-close { border: 0; background: transparent; color: var(--ink-mute); font-size: 24px; line-height: 1; cursor: pointer; }
.ops-modal-close:hover { color: var(--risk); }
.ops-modal-body { padding: 22px 24px 24px; }
.ops-form-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 16px; }
.ops-field { display: grid; gap: 7px; color: var(--ink-mute); font-size: 11px; }
.ops-field-wide { grid-column: 1 / -1; }
.ops-field input, .ops-field select, .ops-field textarea { width: 100%; box-sizing: border-box; border: 1px solid var(--line); border-radius: var(--r-ctrl); background: var(--paper); color: var(--ink); font: inherit; font-size: 12px; outline: none; }
.ops-field input, .ops-field select { height: 36px; padding: 0 10px; }
.ops-field textarea { min-height: 76px; padding: 10px; resize: vertical; line-height: 1.6; }
.ops-field input:focus, .ops-field select:focus, .ops-field textarea:focus { border-color: var(--brand); box-shadow: 0 0 0 3px var(--brand-faint); }
.ops-check-grid { display: flex; flex-wrap: wrap; gap: 18px; margin-top: 20px; padding-top: 16px; border-top: 1px solid var(--line); }
.ops-check-grid label { display: inline-flex; align-items: center; gap: 7px; color: var(--ink-soft); font-size: 12px; cursor: pointer; }
.ops-check-grid input { accent-color: var(--brand); }
.ops-modal-foot { display: flex; align-items: center; justify-content: flex-end; gap: 8px; margin-top: 24px; padding-top: 16px; border-top: 1px solid var(--line); }
.ops-result-intro, .ops-log-summary { display: flex; align-items: center; justify-content: space-between; gap: 16px; padding: 14px; border: 1px solid var(--line-gold); border-radius: var(--r-ctrl); background: var(--brand-faint); }
.ops-result-intro strong, .ops-log-summary strong { display: block; font-size: 14px; }
.ops-result-intro span:not(.ops-result-status), .ops-log-summary span { display: block; margin-top: 5px; color: var(--ink-mute); font-size: 11px; }
.ops-result-status { color: var(--up); font-size: 12px; font-weight: 600; }
.ops-result-status.is-failed, .ops-check-row em.is-failed { color: var(--risk); }
.ops-modal-copy { margin: 18px 0 12px; color: var(--ink-mute); font-size: 12px; line-height: 1.7; }
.ops-check-list { display: grid; gap: 8px; }
.ops-check-row { display: flex; align-items: center; gap: 10px; min-height: 54px; padding: 0 12px; border: 1px solid var(--line); border-radius: var(--r-ctrl); }
.ops-check-icon { display: grid; place-items: center; width: 20px; height: 20px; border-radius: 50%; background: rgba(14, 122, 79, .12); color: var(--up); font-size: 12px; }
.ops-check-icon.is-failed { background: rgba(180, 58, 42, .1); color: var(--risk); }
.ops-check-row div { min-width: 0; flex: 1; }
.ops-check-row strong, .ops-check-row span { display: block; }
.ops-check-row strong { color: var(--ink-soft); font-size: 12px; }
.ops-check-row span { margin-top: 4px; color: var(--ink-mute); font-size: 11px; }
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
@media (max-width: 680px) {
  .ops-modal-layer { align-items: flex-start; padding: 16px; overflow-y: auto; }
  .ops-modal { max-height: calc(100vh - 32px); }
  .ops-modal-head, .ops-modal-body { padding-inline: 18px; }
  .ops-form-grid { grid-template-columns: 1fr; }
  .ops-field-wide { grid-column: auto; }
  .ops-modal-foot { flex-wrap: wrap; }
  .ops-run-time { width: 100%; margin-right: 0; }
  .ops-log-row { grid-template-columns: 64px 46px minmax(0, 1fr); gap: 7px; }
}
</style>
