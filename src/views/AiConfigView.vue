<template>
  <div class="platform-page ai-config-page">
    <PlatformRail active="operator" />
    <main class="platform-main ai-config-main">
      <PlatformHeader :title="`Agent 配置 · ${operatorAgent.name}`" subtitle="维护当前 Agent 的提示词、知识库和数据映射关系" />

      <section class="ai-config-toolbar">
        <div class="ai-config-context">
          <RouterLink class="ai-config-back" to="/operator">← 返回 Agent 运维</RouterLink>
          <div class="ai-config-agent-title"><span class="agent-mark">{{ operatorAgent.mark }}</span><div><h2>{{ operatorAgent.name }}</h2><p>{{ operatorAgent.shortDescription }}</p></div></div>
        </div>
        <div class="ai-config-actions"><span class="save-status" :class="saveState">{{ saveStatus }}</span><UiButton @click="resetCurrent">恢复默认</UiButton><UiButton @click="exportConfig">导出配置</UiButton><UiButton variant="primary" @click="saveConfig">保存配置</UiButton></div>
      </section>

      <div class="ai-config-layout">
        <section class="ai-config-editor">
          <div class="config-section">
            <button class="config-section-head config-section-toggle" type="button" :aria-expanded="basicProfileVisible" @click="basicProfileVisible = !basicProfileVisible">
              <span><span class="config-section-no">01</span><span class="config-section-title" role="heading" aria-level="2">基本资料</span></span>
              <span>身份与交互入口<i class="config-section-chevron" :class="{ open: basicProfileVisible }" aria-hidden="true"></i></span>
            </button>
            <template v-if="basicProfileVisible">
              <div class="config-fields config-fields-3">
              <label class="config-field"><span>Agent 名称</span><input :value="operatorAgent.name" type="text" readonly /></label>
              <label class="config-field"><span>副标题</span><input :value="operatorAgent.shortDescription" type="text" readonly /></label>
              <label class="config-field"><span>头像地址</span><input v-model="currentBot.avatar" type="text" @input="markDirty()" /></label>
              <label class="config-field"><span>Agent 分类</span><UiSelect :model-value="agentTemplate" :options="templateOptions" @update:model-value="changeTemplate" /><small>{{ templateMeta.description }}</small></label>
              <template v-if="isChatTemplate">
                <label class="config-field config-field-wide"><span>首次欢迎语</span><textarea v-model="currentBot.welcome" rows="2" @input="markDirty()" /></label>
                <label class="config-field"><span>输入框提示</span><input v-model="currentBot.ui.placeholder" type="text" @input="markDirty()" /></label>
                <label class="config-field"><span>打开方式</span><UiSelect v-model="currentBot.ui.mode" :options="modeOptions" /></label>
                <label class="config-field"><span>出现位置</span><UiSelect v-model="currentBot.ui.placement" :options="placementOptions" /></label>
              </template>
              <template v-else>
                <label class="config-field config-field-wide"><span>{{ templateMeta.detailLabel }}</span><textarea v-model="currentBot.basicProfile.detail" rows="2" @input="markDirty()" /></label>
              </template>
              </div>
              <div v-if="isChatTemplate" class="config-subsection"><div class="config-subsection-head"><strong>悬浮招呼语</strong><span>第一条作为默认招呼</span></div><form class="greeting-add" @submit.prevent="addGreeting"><input v-model="greetingInput" type="text" placeholder="输入一句招呼语，回车添加" /><UiButton type="submit">添加</UiButton></form><div v-for="(greeting, index) in currentBot.greetings" :key="`${index}-${greeting}`" class="greeting-row"><span>{{ String(index + 1).padStart(2, '0') }}</span><p>{{ greeting }}</p><button type="button" title="编辑招呼语" @click="editGreeting(index)">编辑</button><button class="danger-text" type="button" title="删除招呼语" @click="deleteGreeting(index)">删除</button></div></div>
            </template>
          </div>

          <div class="config-section">
            <div class="config-section-head"><div><span class="config-section-no">02</span><h2>提示词配置</h2></div><span>角色口径与回答边界</span></div>
            <div class="config-fields"><label class="config-field config-field-wide"><span>系统提示词</span><textarea v-model="currentBot.prompt.system" rows="6" @input="markDirty()" /></label></div>
            <div class="prompt-run-row"><span :class="{ 'is-good': mockRan }">{{ mockRan ? '示例已完成 · 已按当前配置生成示例' : '等待调试 · 本地样例不调用接口' }}</span><UiButton variant="secondary" @click="runMock">运行示例</UiButton></div>
            <div class="mock-response"><div><span>响应示例</span><strong>本地样例</strong></div><p>{{ mockResponse }}</p><div class="config-tags"><span>{{ mountedKnowledgeCount }} 个知识库</span><span>{{ mappingStats.coverage }}% 映射覆盖</span></div></div>
          </div>

          <div class="config-section">
            <div class="config-section-head"><div><span class="config-section-no">03</span><h2>知识库配置</h2></div><span>{{ mountedKnowledgeCount }} 个业务知识来源已挂载</span></div>
            <div class="knowledge-config-toolbar"><div><strong>{{ knowledgeProfile.libraryName }}</strong><span>当前 Agent 的业务制度、资料和规则来源</span></div><UiButton variant="secondary" @click="openUploadDrawer">上传知识库</UiButton></div>
            <div class="knowledge-grid">
              <article v-for="knowledgeBase in businessKnowledgeCatalog" :key="knowledgeBase.id" class="knowledge-item" :class="{ active: currentBot.knowledgeBaseIds.includes(knowledgeBase.id) }">
                <div class="knowledge-item-top"><label class="knowledge-source-select"><input v-model="currentBot.knowledgeBaseIds" type="checkbox" :value="knowledgeBase.id" @change="markDirty()" /><i>✓</i><em>业务文档</em></label><span class="knowledge-item-type">{{ knowledgeBase.source.split('.').pop()?.toUpperCase() }}</span></div>
                <strong>{{ knowledgeBase.label }}</strong><p>{{ knowledgeBase.description }}</p><small>{{ knowledgeBase.chunks }} chunks · {{ knowledgeBase.updatedAt }}</small>
                <div class="knowledge-item-foot"><span>{{ currentBot.knowledgeBaseIds.includes(knowledgeBase.id) ? '已挂载' : '未挂载' }}</span><UiButton size="sm" @click="previewCatalogDocument(knowledgeBase.id)">预览</UiButton></div>
              </article>
              <article v-for="document in uploadedDocumentsForAgent" :key="document.id" class="knowledge-item knowledge-item-uploaded active">
                <div class="knowledge-item-top"><span class="knowledge-source-select is-uploaded"><i>✓</i><em>已上传</em></span><span class="knowledge-item-type">{{ document.type }}</span></div>
                <strong>{{ document.name }}</strong><p>{{ document.description }}</p><small>{{ document.chunks }} chunks · {{ document.updatedAt }} · {{ document.sizeLabel }}</small>
                <div class="knowledge-item-foot"><span>{{ knowledgeStatusLabel(document.status) }}</span><UiButton size="sm" @click="previewUploadedDocument(document.id)">预览</UiButton></div>
              </article>
            </div>
          </div>

          <div class="config-section">
            <div class="config-section-head"><div><span class="config-section-no">04</span><h2>数据映射模板管理</h2></div><span>{{ mappingDetailVisible ? `${mappingStats.tableCount} 张映射表 · 必选 ${mappingStats.requiredMappedFields}/${mappingStats.requiredFields} · ${mappingStats.coverage}% 覆盖` : '选择模板查看映射详情' }}</span></div>
            <div class="mapping-workspace">
              <div class="mapping-template-sidebar">
                <div class="mapping-template-toolbar">
                  <div><strong>模板清单</strong><span>{{ mappingCoverageUpdatedAt ? `最近更新覆盖度：${mappingCoverageUpdatedAt}` : '维护来源文件、字段关系和运行要求' }}</span></div>
                  <div class="mapping-template-actions"><UiButton variant="secondary" @click="openNewMappingTemplate">新增模板</UiButton><UiButton variant="secondary" @click="refreshMappingCoverage">更新覆盖度</UiButton><UiSelect :model-value="mappingTemplateId" :options="mappingTemplateOptions" @update:model-value="selectMappingTemplate" /></div>
                </div>
                <div class="mapping-legend"><span><i class="is-required">!</i>必选字段：缺失会影响 Agent 运行</span><span><i class="is-optional">!</i>可选字段：缺失不影响正常运行</span></div>
                <div class="mapping-template-list">
                  <button v-for="template in mappingTemplates" :key="template.id" class="mapping-template-option" :class="{ active: template.id === mappingTemplateId }" type="button" :aria-pressed="template.id === mappingTemplateId" @click="selectMappingTemplate(template.id)">
                    <span class="mapping-template-main"><strong>{{ template.name }} <i class="mapping-template-kind">{{ isSystemMappingTemplate(activeKey, template.id) ? '系统模板' : '自定义模板' }}</i></strong><small>{{ template.source }} · {{ template.version }} · 更新于 {{ template.updatedAt }}</small><em>{{ template.description }}</em></span>
                    <span class="mapping-template-stat"><strong>{{ mappingTemplateStats(template).coverage }}%</strong><small>必选 {{ mappingTemplateStats(template).requiredMappedFields }}/{{ mappingTemplateStats(template).requiredFields }} · 可选 {{ mappingTemplateStats(template).optionalMappedFields }}/{{ mappingTemplateStats(template).optionalFields }}</small></span>
                    <span class="mapping-template-action">{{ template.id === mappingTemplateId ? '当前使用' : '切换' }}</span>
                  </button>
                </div>
              </div>

              <div v-if="mappingDetailVisible" class="mapping-template-detail">
                <div class="mapping-detail-head"><span>模板详情</span><strong>{{ selectedMappingTemplate.name }}</strong><small>{{ selectedMappingTemplate.source }} · {{ selectedMappingTemplate.version }} · 更新于 {{ selectedMappingTemplate.updatedAt }}</small></div>
                <div class="mapping-summary-grid">
                  <div :class="{ 'is-blocked': !mappingStats.canRun }"><strong>{{ mappingStats.requiredMappedFields }}/{{ mappingStats.requiredFields }}</strong><span>必选字段覆盖</span></div>
                  <div><strong>{{ mappingStats.optionalMappedFields }}/{{ mappingStats.optionalFields }}</strong><span>可选字段覆盖</span></div>
                  <div><strong>{{ mappingStats.mappedFields }}/{{ mappingStats.totalFields }}</strong><span>标准字段已映射</span></div>
                  <div :class="{ 'is-blocked': !mappingStats.canRun }"><strong>{{ mappingStats.coverage }}%</strong><span>总映射覆盖度</span></div>
                </div>
                <div class="mapping-template-manage-bar">
                  <span>{{ selectedMappingTemplate.name }} · {{ selectedMappingTemplate.tables.length }} 张业务表</span>
                  <div>
                    <UiButton size="sm" variant="secondary" @click="openEditMappingTemplate">编辑模板</UiButton>
                    <UiButton size="sm" @click="duplicateMappingTemplate">复制模板</UiButton>
                    <UiButton v-if="isSystemMappingTemplate(activeKey, selectedMappingTemplate.id)" size="sm" @click="resetSelectedMappingTemplate">恢复基线</UiButton>
                    <UiButton v-else size="sm" @click="requestDeleteMappingTemplate">{{ pendingDeleteId === selectedMappingTemplate.id ? '再次确认删除' : '删除模板' }}</UiButton>
                    <button v-if="pendingDeleteId === selectedMappingTemplate.id" class="mapping-cancel-delete" type="button" @click="pendingDeleteId = ''">取消</button>
                  </div>
                </div>
                <div class="mapping-coverage" :class="{ 'is-blocked': !mappingStats.canRun }"><div><span>当前模板映射覆盖度</span><strong>{{ mappingStats.canRun ? '满足 Agent 最小运行要求' : `缺少 ${mappingStats.missingRequiredFields} 个必选字段` }}</strong></div><div class="mapping-coverage-track"><span :style="{ width: `${mappingStats.coverage}%` }"></span></div><div class="mapping-coverage-breakdown"><span>必选 {{ mappingStats.requiredMappedFields }}/{{ mappingStats.requiredFields }}</span><span>可选 {{ mappingStats.optionalMappedFields }}/{{ mappingStats.optionalFields }}</span><span>总计 {{ mappingStats.mappedFields }}/{{ mappingStats.totalFields }}</span></div></div>
                <div class="mapping-table-list"><div v-for="table in selectedMappingTemplate.tables" :key="table.id" class="mapping-table"><button class="mapping-table-head" type="button" :aria-expanded="expandedMappingTables.includes(table.id)" @click="toggleMappingTable(table.id)"><span><strong>{{ table.label }}</strong><small>{{ table.id }}</small></span><span>必选 {{ table.fields.filter(field => field.requirement === 'required' && field.mapped).length }}/{{ table.fields.filter(field => field.requirement === 'required').length }} · 可选 {{ table.fields.filter(field => field.requirement === 'optional' && field.mapped).length }}/{{ table.fields.filter(field => field.requirement === 'optional').length }} <i :class="{ open: expandedMappingTables.includes(table.id) }" aria-hidden="true"></i></span></button><div v-if="expandedMappingTables.includes(table.id)" class="mapping-field-list"><div v-for="field in table.fields" :key="`${table.id}-${field.targetKey}`" class="mapping-field-row"><span class="mapping-field-label"><i :class="`is-${field.requirement}`">{{ field.requirement === 'required' ? '必选' : '可选' }}</i><span>{{ field.sourceLabel }}</span></span><b>→</b><code>{{ field.targetKey }}</code><em class="mapping-field-status" :class="{ mapped: field.mapped, 'is-required': !field.mapped && field.requirement === 'required', 'is-optional': !field.mapped && field.requirement === 'optional' }"><i v-if="!field.mapped">!</i>{{ field.mapped ? '前端已映射' : field.requirement === 'required' ? '必选字段缺失' : '可选字段未映射' }}</em></div></div></div></div>
              </div>
              <div v-else class="mapping-detail-empty"><strong>选择一个模板</strong><span>点击左侧模板查看字段映射和覆盖度。</span></div>
            </div>
          </div>

          <div class="config-section">
            <div class="config-section-head"><div><span class="config-section-no">05</span><h2>猜你想问配置</h2></div><span>{{ currentBot.suggestedQuestions.length }} 条问题</span></div>
            <div class="suggested-question-config">
              <form class="suggested-question-add" @submit.prevent="addSuggestedQuestion">
                <input v-model="suggestionInput" type="text" maxlength="120" placeholder="输入用户可能会问的问题" required />
                <UiButton variant="secondary" type="submit">添加问题</UiButton>
              </form>
              <div v-if="currentBot.suggestedQuestions.length" class="suggested-question-list">
                <div v-for="(question, index) in currentBot.suggestedQuestions" :key="`${index}-${question}`" class="suggested-question-row">
                  <span>{{ String(index + 1).padStart(2, '0') }}</span>
                  <input v-model="currentBot.suggestedQuestions[index]" type="text" maxlength="120" :aria-label="`猜你想问 ${index + 1}`" @input="markDirty()" />
                  <button class="suggested-question-delete" type="button" :aria-label="`删除猜你想问 ${index + 1}`" title="删除问题" @click="deleteSuggestedQuestion(index)">×</button>
                </div>
              </div>
              <div v-else class="suggested-question-empty">暂无配置问题</div>
            </div>
          </div>
        </section>
      </div>
    </main>
    <KnowledgeUploadDrawer :open="uploadDrawerOpen" :agent-key="activeKey" :agent-name="operatorAgent.name" :library-name="knowledgeProfile.libraryName" @close="uploadDrawerOpen = false" @uploaded="handleUploadedDocument" />
    <MappingTemplateEditorDrawer :open="mappingEditorOpen" :agent-name="operatorAgent.name" :template="mappingEditorTemplate" :is-new="mappingEditorIsNew" @close="closeMappingEditor" @save="saveMappingEditor" />
  </div>
</template>

<script setup>
import { computed, onMounted, reactive, ref, watch } from 'vue';
import { RouterLink, useRoute, useRouter } from 'vue-router';
import PlatformHeader from '../components/PlatformHeader.vue';
import PlatformRail from '../components/PlatformRail.vue';
import UiButton from '../components/ui/UiButton.vue';
import UiSelect from '../components/ui/UiSelect.vue';
import KnowledgeUploadDrawer from '../components/knowledge/KnowledgeUploadDrawer.vue';
import MappingTemplateEditorDrawer from '../components/mapping/MappingTemplateEditorDrawer.vue';
import { loadAgentTemplateOverrides, saveAgentTemplateOverride } from '../domain/agent-platform';
import { STORAGE_KEY, allBotConfigs, knowledgeBaseCatalog, loadConfig, normalizeBotConfig } from '../bot/ai-config-data';
import { deleteMappingTemplate, isSystemMappingTemplate, mappingTemplateStats, mappingTemplatesForAgent, refreshMappingTemplateCoverage, resetMappingTemplate, saveMappingTemplate } from '../domain/agent-mapping-config';
import { getAgentKnowledgeProfile, knowledgeStatusLabel, loadAgentKnowledgeDocuments, saveAgentKnowledgeDocuments } from '../domain/agent-knowledge-base';
import { useAgentPlatform } from '../composables/useAgentPlatform';
import '../styles/ai-config.css';
import '../styles/knowledge-base.css';

const route = useRoute();
const router = useRouter();
const requestedAgentKey = computed(() => typeof route.query.agent === 'string' ? route.query.agent : 'financing');
const { agents, setAgentStatus } = useAgentPlatform();
const activeKey = computed(() => allBotConfigs[requestedAgentKey.value] || agents.value.some(agent => agent.key === requestedAgentKey.value) ? requestedAgentKey.value : 'financing');
const state = reactive({ config: loadConfig() });
const greetingInput = ref('');
const suggestionInput = ref('');
const mockRan = ref(false);
const mockResponse = ref('运行后将在此展示当前 Agent 的模拟回答。');
const basicProfileVisible = ref(false);
const saveStatus = ref('未修改');
const saveState = ref('');
const revealed = ref(false);
const uploadDrawerOpen = ref(false);
const uploadedDocuments = ref(loadAgentKnowledgeDocuments());
let saveTimer;

function ensureBotConfig(agentKey) {
  if (state.config.bots[agentKey]) return;
  const base = allBotConfigs[agentKey] || allBotConfigs.home;
  state.config.bots[agentKey] = { ...normalizeBotConfig(base), id: agentKey };
}
ensureBotConfig(activeKey.value);
const currentBot = computed(() => state.config.bots[activeKey.value] || state.config.bots.home);
const templateOptions = [{ value: 'task', label: '任务型' }, { value: 'review', label: '审核型' }, { value: 'dashboard', label: '看板型' }, { value: 'chat', label: '对话型' }];
const manifestAgent = computed(() => agents.value.find(agent => agent.key === activeKey.value));
const fallbackTemplates = { home: 'chat', 'upload-review': 'review', forecast: 'dashboard', financing: 'dashboard', analysis: 'dashboard', audit: 'review', reimburse: 'task' };
const agentTemplate = ref(loadAgentTemplateOverrides()[activeKey.value] || manifestAgent.value?.template || fallbackTemplates[activeKey.value] || 'chat');
const operatorAgent = computed(() => manifestAgent.value ? { ...manifestAgent.value, template: agentTemplate.value } : { name: currentBot.value.name, mark: '智', shortDescription: currentBot.value.subtitle, description: currentBot.value.subtitle, route: { name: activeKey.value }, requiresUpload: false, needsConfirmation: false, template: agentTemplate.value });
function alignAgentIdentity() {
  currentBot.value.name = operatorAgent.value.name;
  currentBot.value.subtitle = operatorAgent.value.shortDescription;
}
alignAgentIdentity();
const isChatTemplate = computed(() => agentTemplate.value === 'chat');
const templateMeta = computed(() => ({
  task: { label: '任务型', description: '以明确任务为入口，提交资料后执行并输出结果。', detailLabel: '任务说明' },
  review: { label: '审核型', description: '以审核材料为入口，生成可复核的审核意见。', detailLabel: '审核说明' },
  dashboard: { label: '看板型', description: '以数据资料为入口，产出看板、指标和风险提示。', detailLabel: '看板说明' },
  chat: { label: '对话型', description: '以连续对话为入口，提供问答和页面协同。', detailLabel: '对话说明' }
}[agentTemplate.value] || {}));
const businessKnowledgeCatalog = computed(() => knowledgeBaseCatalog.filter(item => item.type === 'business'));
const knowledgeProfile = computed(() => getAgentKnowledgeProfile(activeKey.value, operatorAgent.value.name));
const selectedKnowledgeBases = computed(() => businessKnowledgeCatalog.value.filter(item => currentBot.value.knowledgeBaseIds.includes(item.id)));
const uploadedDocumentsForAgent = computed(() => uploadedDocuments.value.filter(document => document.agentKey === activeKey.value));
const mountedKnowledgeCount = computed(() => selectedKnowledgeBases.value.length + uploadedDocumentsForAgent.value.length);
const mappingRevision = ref(0);
const mappingTemplates = computed(() => { void mappingRevision.value; return mappingTemplatesForAgent(activeKey.value); });
const mappingTemplateOptions = computed(() => mappingTemplates.value.map(template => ({ value: template.id, label: template.name })));
const mappingTemplateId = ref('');
const mappingDetailVisible = ref(true);
const mappingCoverageUpdatedAt = ref('');
const expandedMappingTables = ref([]);
const mappingEditorOpen = ref(false);
const mappingEditorTemplate = ref(null);
const mappingEditorIsNew = ref(false);
const pendingDeleteId = ref('');
const emptyMappingTemplate = { id: 'empty', name: '暂无映射模板', source: '', version: '', updatedAt: '', description: '', tables: [] };
const selectedMappingTemplate = computed(() => mappingTemplates.value.find(template => template.id === mappingTemplateId.value) || mappingTemplates.value[0] || emptyMappingTemplate);
const mappingStats = computed(() => mappingTemplateStats(selectedMappingTemplate.value));
const modeOptions = [{ value: 'popover', label: '浮窗' }, { value: 'drawer', label: '侧边抽屉' }, { value: 'side-panel', label: '页面侧栏' }, { value: 'guide-ball', label: '引导气泡' }];
const placementOptions = [{ value: 'bottom-right', label: '右下角' }, { value: 'canvas-right', label: '内容区右侧' }, { value: 'bottom-left', label: '左下角' }];

function changeTemplate(value) { if (!templateOptions.some(option => option.value === value)) return; agentTemplate.value = value; saveAgentTemplateOverride(activeKey.value, value); markDirty(`已切换为${templateMeta.value.label}`); }
function syncMappingTemplate() {
  const availableTemplates = mappingTemplates.value;
  const savedId = currentBot.value.mappingTemplateId;
  mappingTemplateId.value = availableTemplates.some(template => template.id === savedId)
    ? savedId || ''
    : availableTemplates[0]?.id || '';
  currentBot.value.mappingTemplateId = mappingTemplateId.value || undefined;
  mappingCoverageUpdatedAt.value = currentBot.value.mappingCoverageUpdatedAt || '';
  expandedMappingTables.value = [];
}
function selectMappingTemplate(value) {
  if (!mappingTemplates.value.some(template => template.id === value)) return;
  mappingTemplateId.value = value;
  mappingDetailVisible.value = true;
  currentBot.value.mappingTemplateId = value;
  pendingDeleteId.value = '';
  expandedMappingTables.value = [];
  markDirty(`已切换为${selectedMappingTemplate.value.name}`);
}
function refreshMappingCoverage() {
  const refreshedStats = refreshMappingTemplateCoverage(selectedMappingTemplate.value);
  const now = new Date();
  const timestamp = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')} ${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
  mappingCoverageUpdatedAt.value = timestamp;
  currentBot.value.mappingCoverageUpdatedAt = timestamp;
  markDirty(`已更新模板映射覆盖度：${refreshedStats.coverage}%`);
}
function toggleMappingTable(tableId) {
  expandedMappingTables.value = expandedMappingTables.value.includes(tableId)
    ? expandedMappingTables.value.filter(id => id !== tableId)
    : [...expandedMappingTables.value, tableId];
}
function cloneMappingTemplate(template) {
  return {
    ...template,
    tables: template.tables.map(table => ({ ...table, fields: table.fields.map(field => ({ ...field })) }))
  };
}
function newMappingTemplateId() { return `custom-${activeKey.value}-${Date.now()}`; }
function openNewMappingTemplate() {
  const copy = cloneMappingTemplate(selectedMappingTemplate.value);
  mappingEditorTemplate.value = { ...copy, id: newMappingTemplateId(), name: '', source: '', version: '', updatedAt: '', description: '' };
  mappingEditorIsNew.value = true;
  mappingEditorOpen.value = true;
}
function openEditMappingTemplate() {
  mappingEditorTemplate.value = cloneMappingTemplate(selectedMappingTemplate.value);
  mappingEditorIsNew.value = false;
  mappingEditorOpen.value = true;
}
function duplicateMappingTemplate() {
  const copy = cloneMappingTemplate(selectedMappingTemplate.value);
  mappingEditorTemplate.value = { ...copy, id: newMappingTemplateId(), name: `${copy.name}副本`, version: `${copy.version}.1`, updatedAt: '' };
  mappingEditorIsNew.value = true;
  mappingEditorOpen.value = true;
}
function closeMappingEditor() {
  mappingEditorOpen.value = false;
  mappingEditorTemplate.value = null;
}
function saveMappingEditor(template) {
  saveMappingTemplate(activeKey.value, template);
  mappingRevision.value += 1;
  mappingTemplateId.value = template.id;
  currentBot.value.mappingTemplateId = template.id;
  mappingDetailVisible.value = true;
  pendingDeleteId.value = '';
  closeMappingEditor();
  syncMappingTemplate();
  mappingTemplateId.value = template.id;
  currentBot.value.mappingTemplateId = template.id;
  expandedMappingTables.value = [];
  markDirty(`已保存${template.name}`);
}
function requestDeleteMappingTemplate() {
  if (isSystemMappingTemplate(activeKey.value, selectedMappingTemplate.value.id)) {
    markDirty('系统模板不能删除，请复制为自定义模板');
    return;
  }
  if (pendingDeleteId.value !== selectedMappingTemplate.value.id) {
    pendingDeleteId.value = selectedMappingTemplate.value.id;
    return;
  }
  const deletedId = selectedMappingTemplate.value.id;
  deleteMappingTemplate(activeKey.value, deletedId);
  pendingDeleteId.value = '';
  mappingRevision.value += 1;
  const nextTemplate = mappingTemplates.value.find(template => template.id !== deletedId);
  if (!nextTemplate) throw new Error('删除模板后没有可用模板');
  mappingTemplateId.value = nextTemplate.id;
  currentBot.value.mappingTemplateId = mappingTemplateId.value || undefined;
  syncMappingTemplate();
  markDirty('模板已删除');
}
function resetSelectedMappingTemplate() {
  resetMappingTemplate(activeKey.value, selectedMappingTemplate.value.id);
  mappingRevision.value += 1;
  syncMappingTemplate();
  markDirty('已恢复系统模板基线');
}
function addGreeting() { const text = greetingInput.value.trim(); if (!text) return; currentBot.value.greetings.push(text); greetingInput.value = ''; markDirty(); }
function editGreeting(index) { const text = window.prompt('修改招呼语', currentBot.value.greetings[index]); if (text?.trim()) { currentBot.value.greetings[index] = text.trim(); markDirty(); } }
function deleteGreeting(index) { currentBot.value.greetings.splice(index, 1); markDirty(); }
function addSuggestedQuestion() { const text = suggestionInput.value.trim(); if (!text) return; currentBot.value.suggestedQuestions.push(text); suggestionInput.value = ''; markDirty(); }
function deleteSuggestedQuestion(index) { currentBot.value.suggestedQuestions.splice(index, 1); markDirty(); }
function runMock() { mockRan.value = true; mockResponse.value = `已按“${currentBot.value.name}”的系统提示词完成本地模拟。回答将优先引用 ${selectedKnowledgeBases.value[0]?.label || uploadedDocumentsForAgent.value[0]?.name || '当前知识库'}，并保留已确认事实与推测内容的边界。`; }
function openUploadDrawer() { uploadDrawerOpen.value = true; }
function previewCatalogDocument(knowledgeBaseId) { router.push({ name: 'knowledge-preview', query: { agent: activeKey.value, document: `catalog-${activeKey.value}-${knowledgeBaseId}` } }); }
function previewUploadedDocument(documentId) { router.push({ name: 'knowledge-preview', query: { agent: activeKey.value, document: documentId } }); }
function handleUploadedDocument(document) {
  uploadedDocuments.value = [...uploadedDocuments.value, document];
  saveAgentKnowledgeDocuments(uploadedDocuments.value);
  if (!currentBot.value.knowledgeBaseIds.includes(document.id)) currentBot.value.knowledgeBaseIds.push(document.id);
  markDirty('已上传，待保存配置');
}
function markAgentConfigChanged() {
  const agent = agents.value.find(item => item.key === activeKey.value);
  if (agent && ['published', 'pending-release'].includes(agent.status)) setAgentStatus(activeKey.value, 'testing');
}
function resetCurrent() { state.config.bots[activeKey.value] = normalizeBotConfig(allBotConfigs[activeKey.value] || allBotConfigs.home); ensureBotConfig(activeKey.value); alignAgentIdentity(); syncMappingTemplate(); agentTemplate.value = manifestAgent.value?.template || fallbackTemplates[activeKey.value] || 'chat'; saveAgentTemplateOverride(activeKey.value, agentTemplate.value); markAgentConfigChanged(); markDirty('已恢复当前 Agent 默认值，记得保存'); }
function saveConfig() { alignAgentIdentity(); currentBot.value.suggestedQuestions = currentBot.value.suggestedQuestions.map(question => question.trim()).filter(Boolean); currentBot.value.mappingTemplateId = mappingTemplateId.value || undefined; localStorage.setItem(STORAGE_KEY, JSON.stringify(state.config, null, 2)); markAgentConfigChanged(); saveStatus.value = '已保存'; saveState.value = 'saved'; window.clearTimeout(saveTimer); saveTimer = window.setTimeout(() => { saveStatus.value = '本地配置'; saveState.value = ''; }, 1600); }
function exportConfig() { alignAgentIdentity(); currentBot.value.mappingTemplateId = mappingTemplateId.value || undefined; const blob = new Blob([JSON.stringify({ agent: activeKey.value, template: agentTemplate.value, config: currentBot.value }, null, 2)], { type: 'application/json;charset=utf-8' }); const url = URL.createObjectURL(blob); const link = document.createElement('a'); link.href = url; link.download = `${activeKey.value}-ai-config.json`; link.click(); URL.revokeObjectURL(url); }
function markDirty(text = '未保存') { saveStatus.value = text; saveState.value = 'dirty'; }
watch(activeKey, key => { ensureBotConfig(key); const overrides = loadAgentTemplateOverrides(); agentTemplate.value = overrides[key] || agents.value.find(agent => agent.key === key)?.template || fallbackTemplates[key] || 'chat'; alignAgentIdentity(); syncMappingTemplate(); basicProfileVisible.value = false; mappingDetailVisible.value = true; saveStatus.value = '未修改'; saveState.value = ''; document.title = `Agent 配置 · ${operatorAgent.value.name}`; });
syncMappingTemplate();
onMounted(() => { alignAgentIdentity(); document.title = `Agent 配置 · ${operatorAgent.value.name}`; requestAnimationFrame(() => { revealed.value = true; }); });
</script>
