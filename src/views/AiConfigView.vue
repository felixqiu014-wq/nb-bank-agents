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
            <div class="config-section-head"><div><span class="config-section-no">03</span><h2>知识库配置</h2></div><span>业务数据 · 制度规则 · 字段映射，统一管理</span></div>
            <div class="kb-seg" role="tablist" aria-label="知识库分类">
              <span class="kb-seg-pill" :style="{ transform: `translateX(${knowledgeTabIndex * 100}%)` }" aria-hidden="true"></span>
              <button
                v-for="tab in KNOWLEDGE_TABS"
                :id="`knowledge-tab-${tab.key}`"
                :key="tab.key"
                type="button"
                role="tab"
                :aria-selected="knowledgeTab === tab.key"
                :aria-controls="`knowledge-panel-${tab.key}`"
                :class="{ active: knowledgeTab === tab.key }"
                @click="switchKnowledgeTab(tab.key)"
              >{{ tab.label }}</button>
            </div>

            <div class="kb-window">
              <Transition :name="knowledgeTransition" mode="out-in">
                <div :id="`knowledge-panel-${knowledgeTab}`" :key="knowledgeTab" class="kb-panel" role="tabpanel" :aria-labelledby="`knowledge-tab-${knowledgeTab}`">
                  <template v-if="knowledgeTab === 'business'">
                    <div class="kb-actions"><UiButton variant="secondary" @click="openUploadDrawer('business')">上传业务数据</UiButton><span class="kb-tip">支持 Excel / CSV / PDF，上传后可在线预览</span></div>
                    <div v-if="!businessKnowledgeCatalog.length && !uploadedDocumentsForAgent.length" class="kb-empty"><p>暂无业务数据</p><span>上传资金流水、融资台账或预算执行等业务数据，供当前 Agent 使用。</span></div>
                    <div v-else class="kb-card-list">
                      <article v-for="knowledgeBase in businessKnowledgeCatalog" :key="knowledgeBase.id" class="kb-card" :class="{ active: currentBot.knowledgeBaseIds.includes(knowledgeBase.id) }">
                        <div class="kc-head"><span class="kc-icon">数</span><div class="kc-title"><strong>{{ knowledgeBase.label }}</strong><span>{{ knowledgeBase.source }} · {{ knowledgeBase.updatedAt }} · {{ knowledgeBase.chunks }} 个知识片段</span></div><label class="kc-mount"><input v-model="currentBot.knowledgeBaseIds" type="checkbox" :value="knowledgeBase.id" @change="markDirty()" /><i></i><span>{{ currentBot.knowledgeBaseIds.includes(knowledgeBase.id) ? '已挂载' : '挂载' }}</span></label><UiButton size="sm" @click="previewCatalogDocument(knowledgeBase.id)">预览</UiButton></div>
                      </article>
                      <article v-for="document in uploadedDocumentsForAgent" :key="document.id" class="kb-card" :class="{ parsing: document.status === 'processing' }">
                        <div class="kc-head"><span class="kc-icon">数</span><div class="kc-title"><strong>{{ document.name }}</strong><span>{{ document.description }} · {{ document.sizeLabel }} · {{ document.updatedAt }}</span></div><span class="kc-status">{{ knowledgeStatusLabel(document.status) }}</span><UiButton size="sm" @click="previewUploadedDocument(document.id)">预览</UiButton></div>
                      </article>
                    </div>
                  </template>

                  <template v-else-if="knowledgeTab === 'rule'">
                    <div class="kb-actions"><UiButton variant="secondary" @click="openUploadDrawer('rule')">上传制度文档</UiButton><span class="kb-tip">支持 PDF / Word / TXT，上传后可在线预览</span></div>
                    <div v-if="!uploadedDocumentsForCategory('rule').length" class="kb-empty"><p>暂无制度文档</p><span>上传公司规章制度，供当前 Agent 引用审核边界。</span></div>
                    <div v-else class="kb-card-list">
                      <article v-for="document in uploadedDocumentsForCategory('rule')" :key="document.id" class="kb-card" :class="{ parsing: document.status === 'processing' }">
                        <div class="kc-head"><span class="kc-icon">规</span><div class="kc-title"><strong>{{ document.name }}</strong><span>{{ document.description }} · {{ document.sizeLabel }} · {{ document.updatedAt }}</span></div><span class="kc-status">{{ knowledgeStatusLabel(document.status) }}</span><UiButton size="sm" @click="previewUploadedDocument(document.id)">预览</UiButton></div>
                      </article>
                    </div>
                  </template>

                  <template v-else>
                    <div class="kb-actions"><UiButton variant="secondary" @click="openUploadDrawer('mapping')">上传映射文件</UiButton><span class="kb-tip">支持 Excel / JSON / TXT，解析源字段到目标字段的关系</span></div>
                    <div v-if="!mappingKnowledgeCatalog.length && !uploadedDocumentsForCategory('mapping').length" class="kb-empty"><p>暂无映射文件</p><span>上传字段映射模板，供当前 Agent 维护统一字段关系。</span></div>
                    <div v-else class="kb-card-list">
                      <article v-for="knowledgeBase in mappingKnowledgeCatalog" :key="knowledgeBase.id" class="kb-card" :class="{ active: currentBot.knowledgeBaseIds.includes(knowledgeBase.id) }">
                        <div class="kc-head"><span class="kc-icon">映</span><div class="kc-title"><strong>{{ knowledgeBase.label }}</strong><span>{{ knowledgeBase.source }} · {{ knowledgeBase.updatedAt }} · {{ knowledgeBase.chunks }} 个知识片段</span></div><label class="kc-mount"><input v-model="currentBot.knowledgeBaseIds" type="checkbox" :value="knowledgeBase.id" @change="markDirty()" /><i></i><span>{{ currentBot.knowledgeBaseIds.includes(knowledgeBase.id) ? '已挂载' : '挂载' }}</span></label><UiButton size="sm" @click="previewMappingKnowledgeDocument(`catalog-${activeKey}-${knowledgeBase.id}`)">预览</UiButton></div>
                      </article>
                      <article v-for="document in uploadedDocumentsForCategory('mapping')" :key="document.id" class="kb-card" :class="{ parsing: document.status === 'processing' }">
                        <div class="kc-head"><span class="kc-icon">映</span><div class="kc-title"><strong>{{ document.name }}</strong><span>{{ document.description }} · {{ document.sizeLabel }} · {{ document.updatedAt }}</span></div><span class="kc-status">{{ knowledgeStatusLabel(document.status) }}</span><UiButton size="sm" @click="previewMappingKnowledgeDocument(document.id)">预览</UiButton></div>
                      </article>
                    </div>
                  </template>
                </div>
              </Transition>
            </div>
          </div>

          <div class="config-section">
            <div class="config-section-head"><div><span class="config-section-no">04</span><h2>猜你想问配置</h2></div><span>{{ currentBot.suggestedQuestions.length }} 条问题</span></div>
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

          <div v-if="isSuperAdmin" class="config-section">
            <div class="config-section-head"><div><span class="config-section-no">05</span><h2>工作流配置</h2></div><span>{{ currentAgentWorkflows?.length || 0 }} 条工作流</span></div>
            <div v-if="currentAgentWorkflows?.length" class="workflow-config-list">
              <article v-for="(workflow, index) in currentAgentWorkflows" :key="workflow.id" class="workflow-config-row">
                <span class="workflow-config-index">{{ String(index + 1).padStart(2, '0') }}</span>
                <div class="workflow-config-main">
                  <div class="workflow-config-title"><strong>{{ workflow.name }}</strong><span class="workflow-config-status">{{ workflow.status }}</span></div>
                  <p>{{ workflow.description }}</p>
                  <div class="workflow-config-meta"><span>配置键 {{ workflow.configKey }}</span><span>App ID {{ workflow.appId }}</span></div>
                </div>
                <UiButton size="sm" variant="secondary" disabled>跳转配置</UiButton>
              </article>
            </div>
            <div v-else class="workflow-config-empty">当前 Agent 暂无登记的 FastGPT 工作流</div>
          </div>
        </section>
      </div>
    </main>
    <KnowledgeUploadDrawer :open="uploadDrawerOpen" :agent-key="activeKey" :agent-name="operatorAgent.name" :library-name="uploadLibraryName" :category="uploadDrawerCategory" @close="uploadDrawerOpen = false" @uploaded="handleUploadedDocument" />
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
import { loadAgentTemplateOverrides, saveAgentTemplateOverride } from '../domain/agent-platform';
import { STORAGE_KEY, allBotConfigs, knowledgeBaseCatalog, loadConfig, normalizeBotConfig } from '../bot/ai-config-data';
import { mappingTemplateStats, mappingTemplatesForAgent } from '../domain/agent-mapping-config';
import { AGENT_WORKFLOWS } from '../domain/agent-workflows';
import { getAgentKnowledgeProfile, knowledgeStatusLabel, loadAgentKnowledgeDocuments, saveAgentKnowledgeDocuments } from '../domain/agent-knowledge-base';
import { useAgentPlatform } from '../composables/useAgentPlatform';
import '../styles/ai-config.css';
import '../styles/knowledge-base.css';

const route = useRoute();
const router = useRouter();
const requestedAgentKey = computed(() => typeof route.query.agent === 'string' ? route.query.agent : 'financing');
const { agents, setAgentStatus, user } = useAgentPlatform();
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
const uploadDrawerCategory = ref('business');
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
const KNOWLEDGE_TABS = [
  { key: 'business', label: '业务知识' },
  { key: 'rule', label: '规则知识' },
  { key: 'mapping', label: '映射知识' }
];
const knowledgeTab = ref('business');
const knowledgeTabDirection = ref(1);
const isSuperAdmin = computed(() => user.value.roles.includes('super_admin'));
const currentAgentWorkflows = computed(() => AGENT_WORKFLOWS[activeKey.value]);
const businessKnowledgeCatalog = computed(() => knowledgeBaseCatalog.filter(item => item.type === 'business'));
const mappingKnowledgeCatalog = computed(() => knowledgeBaseCatalog.filter(item => item.type === 'mapping'));
const knowledgeProfile = computed(() => getAgentKnowledgeProfile(activeKey.value, operatorAgent.value.name));
const uploadLibraryName = computed(() => ({ business: knowledgeProfile.value.libraryName, rule: `${operatorAgent.value.name}规则知识库`, mapping: `${operatorAgent.value.name}映射知识库` }[uploadDrawerCategory.value] || knowledgeProfile.value.libraryName));
const selectedKnowledgeBases = computed(() => businessKnowledgeCatalog.value.filter(item => currentBot.value.knowledgeBaseIds.includes(item.id)));
const selectedMappingKnowledgeBases = computed(() => mappingKnowledgeCatalog.value.filter(item => currentBot.value.knowledgeBaseIds.includes(item.id)));
const uploadedDocumentsForCategory = category => uploadedDocuments.value.filter(document => document.agentKey === activeKey.value && (document.category || 'business') === category);
const uploadedDocumentsForAgent = computed(() => uploadedDocumentsForCategory('business'));
const mountedKnowledgeCount = computed(() => selectedKnowledgeBases.value.length + selectedMappingKnowledgeBases.value.length + uploadedDocuments.value.filter(document => document.agentKey === activeKey.value).length);
const mappingRevision = ref(0);
const mappingTemplates = computed(() => { void mappingRevision.value; return mappingTemplatesForAgent(activeKey.value); });
const mappingTemplateId = ref('');
const emptyMappingTemplate = { id: 'empty', name: '暂无映射模板', source: '', version: '', updatedAt: '', description: '', tables: [] };
const selectedMappingTemplate = computed(() => mappingTemplates.value.find(template => template.id === mappingTemplateId.value) || mappingTemplates.value[0] || emptyMappingTemplate);
const mappingStats = computed(() => mappingTemplateStats(selectedMappingTemplate.value));
const modeOptions = [{ value: 'popover', label: '浮窗' }, { value: 'drawer', label: '侧边抽屉' }, { value: 'side-panel', label: '页面侧栏' }, { value: 'guide-ball', label: '引导气泡' }];
const placementOptions = [{ value: 'bottom-right', label: '右下角' }, { value: 'canvas-right', label: '内容区右侧' }, { value: 'bottom-left', label: '左下角' }];
const knowledgeTabIndex = computed(() => KNOWLEDGE_TABS.findIndex(tab => tab.key === knowledgeTab.value));
const knowledgeTransition = computed(() => knowledgeTabDirection.value >= 0 ? 'kb-slide-left' : 'kb-slide-right');

function changeTemplate(value) { if (!templateOptions.some(option => option.value === value)) return; agentTemplate.value = value; saveAgentTemplateOverride(activeKey.value, value); markDirty(`已切换为${templateMeta.value.label}`); }
function switchKnowledgeTab(key) {
  const nextIndex = KNOWLEDGE_TABS.findIndex(tab => tab.key === key);
  if (nextIndex < 0 || key === knowledgeTab.value) return;
  knowledgeTabDirection.value = nextIndex > knowledgeTabIndex.value ? 1 : -1;
  knowledgeTab.value = key;
}
function syncMappingTemplate() {
  const availableTemplates = mappingTemplates.value;
  const savedId = currentBot.value.mappingTemplateId;
  mappingTemplateId.value = availableTemplates.some(template => template.id === savedId)
    ? savedId || ''
    : availableTemplates[0]?.id || '';
  currentBot.value.mappingTemplateId = mappingTemplateId.value || undefined;
}
function addGreeting() { const text = greetingInput.value.trim(); if (!text) return; currentBot.value.greetings.push(text); greetingInput.value = ''; markDirty(); }
function editGreeting(index) { const text = window.prompt('修改招呼语', currentBot.value.greetings[index]); if (text?.trim()) { currentBot.value.greetings[index] = text.trim(); markDirty(); } }
function deleteGreeting(index) { currentBot.value.greetings.splice(index, 1); markDirty(); }
function addSuggestedQuestion() { const text = suggestionInput.value.trim(); if (!text) return; currentBot.value.suggestedQuestions.push(text); suggestionInput.value = ''; markDirty(); }
function deleteSuggestedQuestion(index) { currentBot.value.suggestedQuestions.splice(index, 1); markDirty(); }
function runMock() { mockRan.value = true; mockResponse.value = `已按“${currentBot.value.name}”的系统提示词完成本地模拟。回答将优先引用 ${selectedKnowledgeBases.value[0]?.label || uploadedDocumentsForAgent.value[0]?.name || '当前知识库'}，并保留已确认事实与推测内容的边界。`; }
function openUploadDrawer(category = 'business') { uploadDrawerCategory.value = category; uploadDrawerOpen.value = true; }
function previewCatalogDocument(knowledgeBaseId) { router.push({ name: 'knowledge-preview', query: { agent: activeKey.value, document: `catalog-${activeKey.value}-${knowledgeBaseId}` } }); }
function previewMappingKnowledgeDocument(documentId) { router.push({ name: 'knowledge-preview', query: { agent: activeKey.value, category: 'mapping', document: documentId } }); }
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
watch(activeKey, key => { ensureBotConfig(key); const overrides = loadAgentTemplateOverrides(); agentTemplate.value = overrides[key] || agents.value.find(agent => agent.key === key)?.template || fallbackTemplates[key] || 'chat'; alignAgentIdentity(); syncMappingTemplate(); knowledgeTab.value = 'business'; basicProfileVisible.value = false; saveStatus.value = '未修改'; saveState.value = ''; document.title = `Agent 配置 · ${operatorAgent.value.name}`; });
syncMappingTemplate();
onMounted(() => { alignAgentIdentity(); document.title = `Agent 配置 · ${operatorAgent.value.name}`; requestAnimationFrame(() => { revealed.value = true; }); });
</script>
