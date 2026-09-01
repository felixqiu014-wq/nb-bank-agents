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
        <nav class="config-module-tabs" :style="{ '--config-tab-count': configTabs.length }" role="tablist" aria-label="Agent 配置模块">
            <button
              v-for="tab in configTabs"
              :id="`config-module-tab-${tab.key}`"
              :key="tab.key"
              class="config-module-tab"
              :class="{ active: activeConfigTab === tab.key }"
              type="button"
              role="tab"
              :aria-selected="activeConfigTab === tab.key"
              :aria-controls="`config-module-panel-${tab.key}`"
              @click="switchConfigTab(tab.key)"
            >
              <span class="config-module-tab-no">{{ tab.no }}</span>
              <span>{{ tab.label }}</span>
            </button>
        </nav>

        <section class="ai-config-editor">

          <div v-if="activeConfigTab === 'basic'" id="config-module-panel-basic" class="config-section" role="tabpanel" aria-labelledby="config-module-tab-basic">
            <button class="config-section-head config-section-toggle" type="button" :aria-expanded="basicProfileVisible" @click="basicProfileVisible = !basicProfileVisible">
              <span><span class="config-section-no">01</span><span class="config-section-title" role="heading" aria-level="2">基本资料</span></span>
              <span>身份与交互入口<i class="config-section-chevron" :class="{ open: basicProfileVisible }" aria-hidden="true"></i></span>
            </button>
            <template v-if="basicProfileVisible">
              <div class="config-fields config-fields-3">
              <label class="config-field"><span>Agent 名称</span><input :value="operatorAgent.name" type="text" readonly /></label>
              <label class="config-field"><span>副标题</span><input :value="operatorAgent.shortDescription" type="text" readonly /></label>
              <label class="config-field"><span>Agent 分类</span><UiSelect :model-value="agentTemplate" :options="templateOptions" @update:model-value="changeTemplate" /><small>{{ templateMeta.description }}</small></label>
              <div class="config-field config-avatar-field">
                <span>机器人 logo</span>
                <div class="config-avatar-control">
                  <div class="config-avatar-preview"><img :src="currentBot.avatar" :alt="`${operatorAgent.name} logo 预览`" /></div>
                  <div class="config-avatar-actions">
                    <strong>当前 Agent 的专属 logo</strong>
                    <small>PNG / JPG / WebP · 2 MB 内</small>
                    <UiButton type="button" variant="secondary" @click="avatarInput?.click()">上传图片</UiButton>
                    <input ref="avatarInput" class="sr-only" type="file" accept="image/png,image/jpeg,image/webp" @change="handleAvatarUpload" />
                  </div>
                </div>
              </div>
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

          <div v-if="activeConfigTab === 'prompt'" id="config-module-panel-prompt" class="config-section" role="tabpanel" aria-labelledby="config-module-tab-prompt">
            <div class="config-section-head"><div><span class="config-section-no">02</span><h2>提示词配置</h2></div><span>角色口径与回答边界</span></div>
            <div class="config-fields prompt-config-fields">
              <label class="config-field config-field-wide prompt-field prompt-field-system">
                <span>系统提示词 <small>Role / Background</small></span>
                <textarea :value="currentBot.prompt.system" rows="7" readonly aria-readonly="true" />
              </label>
              <label class="config-field config-field-wide prompt-field prompt-field-variable">
                <span>可变提示词 <small>Attention</small></span>
                <textarea v-model="currentBot.prompt.variable" rows="6" @input="markDirty()" />
              </label>
            </div>
            <div class="prompt-run-row"><span :class="{ 'is-good': mockRan }">{{ mockRan ? '示例已完成 · 已按当前配置生成示例' : '等待调试 · 本地样例不调用接口' }}</span><UiButton variant="secondary" @click="runMock">运行示例</UiButton></div>
            <div class="mock-response"><div><span>响应示例</span><strong>本地样例</strong></div><p>{{ mockResponse }}</p><div class="config-tags"><span>{{ mountedKnowledgeCount }} 个知识库</span><span>{{ mappingStats.coverage }}% 映射覆盖</span></div></div>
          </div>

          <div v-if="activeConfigTab === 'knowledge'" id="config-module-panel-knowledge" class="config-section" role="tabpanel" aria-labelledby="config-module-tab-knowledge">
            <div class="config-section-head"><div><span class="config-section-no">03</span><h2>知识库配置</h2></div><span>业务数据 · 制度规则，统一管理</span></div>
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
                    <div v-if="!businessKnowledgeTotal" class="kb-empty"><p>暂无业务数据</p><span>上传资金流水、融资台账或预算执行等业务数据，供当前 Agent 使用。</span></div>
                    <div v-else class="kb-card-list">
                      <article v-for="knowledgeBase in businessKnowledgeCatalogPage" :id="knowledgeRecordDomId(`catalog-${activeKey}-${knowledgeBase.id}`)" :key="knowledgeBase.id" class="kb-card" :class="{ active: currentBot.knowledgeBaseIds.includes(knowledgeBase.id) }">
                        <div class="kc-head"><span class="kc-icon">数</span><div class="kc-title"><strong>{{ knowledgeBase.label }}</strong><span>{{ knowledgeBase.source }} · {{ knowledgeBase.updatedAt }} · {{ knowledgeBase.chunks }} 个知识片段</span></div><label class="kc-mount"><input v-model="currentBot.knowledgeBaseIds" type="checkbox" :value="knowledgeBase.id" @change="markDirty()" /><i></i><span>{{ currentBot.knowledgeBaseIds.includes(knowledgeBase.id) ? '已挂载' : '挂载' }}</span></label><div class="kc-actions"><UiButton size="sm" @click="previewCatalogDocument(knowledgeBase.id)">预览</UiButton><UiButton size="sm" class="kc-delete-button" disabled title="平台目录记录不可删除">删除</UiButton></div></div>
                      </article>
                      <article v-for="document in uploadedDocumentsForAgentPage" :id="knowledgeRecordDomId(document.id)" :key="document.id" class="kb-card" :class="{ parsing: document.status === 'processing' }">
                        <div class="kc-head"><span class="kc-icon">数</span><div class="kc-title"><strong>{{ document.name }}</strong><span>{{ document.description }} · {{ document.sizeLabel }} · {{ document.updatedAt }}</span></div><div class="kc-actions"><span class="kc-status">{{ knowledgeStatusLabel(document.status) }}</span><UiButton size="sm" @click="previewUploadedDocument(document.id, 'business')">预览</UiButton><template v-if="canManageKnowledge"><UiButton v-if="pendingDeleteDocumentId !== document.id" size="sm" class="kc-delete-button" @click="requestDeleteDocument(document.id)">删除</UiButton><span v-else class="kc-delete-confirm"><span>确认删除？</span><UiButton size="sm" class="kc-delete-button is-confirm" @click="deleteUploadedDocument(document.id)">确认</UiButton><UiButton size="sm" variant="quiet" @click="cancelDeleteDocument">取消</UiButton></span></template><UiButton v-else size="sm" class="kc-delete-button" disabled title="仅运维人员或超级管理员可删除">删除</UiButton></div></div>
                      </article>
                    </div>
                    <div v-if="businessKnowledgePageCount > 1" class="kb-pagination" aria-label="业务知识库分页">
                      <span>第 {{ knowledgePages.business }} / {{ businessKnowledgePageCount }} 页，共 {{ businessKnowledgeTotal }} 条</span>
                      <div><UiButton size="sm" variant="secondary" :disabled="knowledgePages.business === 1" @click="changeKnowledgePage('business', knowledgePages.business - 1)">上一页</UiButton><UiButton size="sm" variant="secondary" :disabled="knowledgePages.business === businessKnowledgePageCount" @click="changeKnowledgePage('business', knowledgePages.business + 1)">下一页</UiButton></div>
                    </div>
                  </template>

                  <template v-else-if="knowledgeTab === 'rule'">
                    <div class="kb-actions"><UiButton variant="secondary" @click="openUploadDrawer('rule')">上传制度文档</UiButton><span class="kb-tip">支持 PDF / Word / TXT，上传后可在线预览</span></div>
                    <div v-if="!ruleKnowledgeTotal" class="kb-empty"><p>暂无制度文档</p><span>上传公司规章制度，供当前 Agent 引用审核边界。</span></div>
                    <div v-else class="kb-card-list">
                      <article v-for="document in ruleKnowledgePage" :id="knowledgeRecordDomId(document.id)" :key="document.id" class="kb-card" :class="{ parsing: document.status === 'processing' }">
                        <div class="kc-head"><span class="kc-icon">规</span><div class="kc-title"><strong>{{ document.name }}</strong><span>{{ document.description }} · {{ document.sizeLabel }} · {{ document.updatedAt }}</span></div><div class="kc-actions"><span class="kc-status">{{ knowledgeStatusLabel(document.status) }}</span><UiButton size="sm" @click="previewUploadedDocument(document.id, 'rule')">预览</UiButton><template v-if="canManageKnowledge"><UiButton v-if="pendingDeleteDocumentId !== document.id" size="sm" class="kc-delete-button" @click="requestDeleteDocument(document.id)">删除</UiButton><span v-else class="kc-delete-confirm"><span>确认删除？</span><UiButton size="sm" class="kc-delete-button is-confirm" @click="deleteUploadedDocument(document.id)">确认</UiButton><UiButton size="sm" variant="quiet" @click="cancelDeleteDocument">取消</UiButton></span></template><UiButton v-else size="sm" class="kc-delete-button" disabled title="仅运维人员或超级管理员可删除">删除</UiButton></div></div>
                      </article>
                    </div>
                    <div v-if="ruleKnowledgePageCount > 1" class="kb-pagination" aria-label="规则知识库分页">
                      <span>第 {{ knowledgePages.rule }} / {{ ruleKnowledgePageCount }} 页，共 {{ ruleKnowledgeTotal }} 条</span>
                      <div><UiButton size="sm" variant="secondary" :disabled="knowledgePages.rule === 1" @click="changeKnowledgePage('rule', knowledgePages.rule - 1)">上一页</UiButton><UiButton size="sm" variant="secondary" :disabled="knowledgePages.rule === ruleKnowledgePageCount" @click="changeKnowledgePage('rule', knowledgePages.rule + 1)">下一页</UiButton></div>
                    </div>
                  </template>

                </div>
              </Transition>
            </div>
          </div>

          <div v-if="activeConfigTab === 'mapping'" id="config-module-panel-mapping" class="config-section" role="tabpanel" aria-labelledby="config-module-tab-mapping">
            <div class="config-section-head"><div><span class="config-section-no">04</span><h2>数据映射配置</h2></div><span>字段映射关系，独立管理</span></div>
            <div class="kb-window">
              <div id="mapping-panel" class="kb-panel" role="region" aria-label="数据映射配置">
                <div class="kb-actions"><UiButton variant="secondary" @click="openUploadDrawer('mapping')">上传映射文件</UiButton><span class="kb-tip">支持 Excel / JSON / TXT，解析源字段到目标字段的关系</span></div>
                <div v-if="!mappingKnowledgeCatalog.length && !uploadedDocumentsForCategory('mapping').length" class="kb-empty"><p>暂无映射文件</p><span>上传字段映射模板，供当前 Agent 维护统一字段关系。</span></div>
                <div v-else class="kb-card-list">
                  <article v-for="knowledgeBase in mappingKnowledgeCatalog" :id="knowledgeRecordDomId(`catalog-${activeKey}-${knowledgeBase.id}`)" :key="knowledgeBase.id" class="kb-card" :class="{ active: currentBot.knowledgeBaseIds.includes(knowledgeBase.id) }">
                    <div class="kc-head"><span class="kc-icon">映</span><div class="kc-title"><strong>{{ knowledgeBase.label }}</strong><span>{{ knowledgeBase.source }} · {{ knowledgeBase.updatedAt }} · {{ knowledgeBase.chunks }} 个知识片段</span></div><label class="kc-mount"><input v-model="currentBot.knowledgeBaseIds" type="checkbox" :value="knowledgeBase.id" @change="markDirty()" /><i></i><span>{{ currentBot.knowledgeBaseIds.includes(knowledgeBase.id) ? '已挂载' : '挂载' }}</span></label><div class="kc-actions"><UiButton size="sm" @click="previewMappingKnowledgeDocument(`catalog-${activeKey}-${knowledgeBase.id}`)">预览</UiButton><UiButton size="sm" class="kc-delete-button" disabled title="平台目录记录不可删除">删除</UiButton></div></div>
                  </article>
                  <article v-for="document in uploadedDocumentsForCategory('mapping')" :id="knowledgeRecordDomId(document.id)" :key="document.id" class="kb-card" :class="{ parsing: document.status === 'processing' }">
                    <div class="kc-head"><span class="kc-icon">映</span><div class="kc-title"><strong>{{ document.name }}</strong><span>{{ document.description }} · {{ document.sizeLabel }} · {{ document.updatedAt }}</span></div><div class="kc-actions"><span class="kc-status">{{ knowledgeStatusLabel(document.status) }}</span><UiButton size="sm" @click="previewMappingKnowledgeDocument(document.id)">预览</UiButton><template v-if="canManageKnowledge"><UiButton v-if="pendingDeleteDocumentId !== document.id" size="sm" class="kc-delete-button" @click="requestDeleteDocument(document.id)">删除</UiButton><span v-else class="kc-delete-confirm"><span>确认删除？</span><UiButton size="sm" class="kc-delete-button is-confirm" @click="deleteUploadedDocument(document.id)">确认</UiButton><UiButton size="sm" variant="quiet" @click="cancelDeleteDocument">取消</UiButton></span></template><UiButton v-else size="sm" class="kc-delete-button" disabled title="仅运维人员或超级管理员可删除">删除</UiButton></div></div>
                  </article>
                </div>
              </div>
            </div>
          </div>

          <div v-if="activeConfigTab === 'suggestions'" id="config-module-panel-suggestions" class="config-section" role="tabpanel" aria-labelledby="config-module-tab-suggestions">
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

          <div v-if="isSuperAdmin && activeConfigTab === 'workflow'" id="config-module-panel-workflow" class="config-section" role="tabpanel" aria-labelledby="config-module-tab-workflow">
            <div class="config-section-head"><div><span class="config-section-no">06</span><h2>工作流配置</h2></div><span>{{ currentAgentWorkflows?.length || 0 }} 条工作流</span></div>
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
    <KnowledgeUploadDrawer ref="knowledgeUploadInput" :agent-key="activeKey" :category="uploadDrawerCategory" @uploaded="handleUploadedDocument" @error="showToast" />
    <ToastNotice :visible="toastVisible" :text="toastText" />
  </div>
</template>

<script setup>
import { computed, nextTick, onMounted, reactive, ref, watch } from 'vue';
import { RouterLink, useRoute, useRouter } from 'vue-router';
import PlatformHeader from '../components/PlatformHeader.vue';
import PlatformRail from '../components/PlatformRail.vue';
import ToastNotice from '../components/ToastNotice.vue';
import UiButton from '../components/ui/UiButton.vue';
import UiSelect from '../components/ui/UiSelect.vue';
import KnowledgeUploadDrawer from '../components/knowledge/KnowledgeUploadDrawer.vue';
import { useToast } from '../composables/useToast';
import { loadAgentTemplateOverrides, saveAgentTemplateOverride } from '../domain/agent-platform';
import { STORAGE_KEY, allBotConfigs, composePrompt, knowledgeBaseCatalog, loadConfig, normalizeBotConfig } from '../bot/ai-config-data';
import { mappingTemplateStats, mappingTemplatesForAgent } from '../domain/agent-mapping-config';
import { AGENT_WORKFLOWS } from '../domain/agent-workflows';
import { knowledgeStatusLabel, loadAgentKnowledgeDocuments, saveAgentKnowledgeDocuments } from '../domain/agent-knowledge-base';
import { useAgentPlatform } from '../composables/useAgentPlatform';
import '../styles/ai-config.css';
import '../styles/knowledge-base.css';

const route = useRoute();
const router = useRouter();
const requestedAgentKey = computed(() => typeof route.query.agent === 'string' ? route.query.agent : 'financing');
const { agents, setAgentStatus, user, canOperateAgents } = useAgentPlatform();
const activeKey = computed(() => allBotConfigs[requestedAgentKey.value] || agents.value.some(agent => agent.key === requestedAgentKey.value) ? requestedAgentKey.value : 'financing');
const state = reactive({ config: loadConfig() });
const greetingInput = ref('');
const suggestionInput = ref('');
const mockRan = ref(false);
const mockResponse = ref('运行后将在此展示当前 Agent 的模拟回答。');
const basicProfileVisible = ref(true);
const saveStatus = ref('未修改');
const saveState = ref('');
const revealed = ref(false);
const uploadDrawerCategory = ref('business');
const knowledgeUploadInput = ref(null);
const uploadedDocuments = ref(loadAgentKnowledgeDocuments());
const avatarInput = ref(null);
const { visible: toastVisible, text: toastText, show: showToast } = useToast();
let saveTimer;

function ensureBotConfig(agentKey) {
  if (state.config.bots[agentKey]) return;
  const base = allBotConfigs[agentKey] || allBotConfigs.home;
  state.config.bots[agentKey] = { ...normalizeBotConfig(base), id: agentKey };
}
ensureBotConfig(activeKey.value);
const currentBot = computed(() => state.config.bots[activeKey.value] || state.config.bots.home);
const templateOptions = [{ value: 'task', label: '任务型' }, { value: 'review', label: '审核型' }, { value: 'dashboard', label: '看板型' }, { value: 'chat', label: '对话型' }];
const CONFIG_TABS = [
  { key: 'basic', no: '01', label: '基本资料' },
  { key: 'prompt', no: '02', label: '提示词配置' },
  { key: 'knowledge', no: '03', label: '知识库配置' },
  { key: 'mapping', no: '04', label: '数据映射配置' },
  { key: 'suggestions', no: '05', label: '猜你想问配置' },
  { key: 'workflow', no: '06', label: '工作流配置' }
];
const activeConfigTab = ref('prompt');
const manifestAgent = computed(() => agents.value.find(agent => agent.key === activeKey.value));
const fallbackTemplates = { home: 'chat', 'upload-review': 'review', forecast: 'dashboard', financing: 'dashboard', analysis: 'dashboard', audit: 'review', reimburse: 'task', 'treasury-check': 'task' };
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
  { key: 'rule', label: '规则知识' }
];
const knowledgeTab = ref('business');
const knowledgeTabDirection = ref(1);
const knowledgePageSize = 4;
const knowledgePages = reactive({ business: 1, rule: 1 });
const isSuperAdmin = computed(() => user.value.roles.includes('super_admin'));
const configTabs = computed(() => CONFIG_TABS.filter(tab => tab.key !== 'workflow' || isSuperAdmin.value));
const canManageKnowledge = computed(() => canOperateAgents.value);
const pendingDeleteDocumentId = ref('');
const currentAgentWorkflows = computed(() => AGENT_WORKFLOWS[activeKey.value]);
const businessKnowledgeCatalog = computed(() => knowledgeBaseCatalog.filter(item => item.type === 'business'));
const mappingKnowledgeCatalog = computed(() => knowledgeBaseCatalog.filter(item => item.type === 'mapping'));
const selectedKnowledgeBases = computed(() => businessKnowledgeCatalog.value.filter(item => currentBot.value.knowledgeBaseIds.includes(item.id)));
const selectedMappingKnowledgeBases = computed(() => mappingKnowledgeCatalog.value.filter(item => currentBot.value.knowledgeBaseIds.includes(item.id)));
const uploadedDocumentsForCategory = category => uploadedDocuments.value.filter(document => document.agentKey === activeKey.value && (document.category || 'business') === category);
const uploadedDocumentsForAgent = computed(() => uploadedDocumentsForCategory('business'));
const businessKnowledgeTotal = computed(() => businessKnowledgeCatalog.value.length + uploadedDocumentsForAgent.value.length);
const ruleKnowledgeTotal = computed(() => uploadedDocumentsForCategory('rule').length);
const businessKnowledgePageCount = computed(() => Math.ceil(businessKnowledgeTotal.value / knowledgePageSize));
const ruleKnowledgePageCount = computed(() => Math.ceil(ruleKnowledgeTotal.value / knowledgePageSize));
const businessKnowledgeCatalogPage = computed(() => {
  const start = (knowledgePages.business - 1) * knowledgePageSize;
  const end = start + knowledgePageSize;
  return businessKnowledgeCatalog.value.filter((_, index) => index >= start && index < end);
});
const uploadedDocumentsForAgentPage = computed(() => {
  const start = (knowledgePages.business - 1) * knowledgePageSize;
  const end = start + knowledgePageSize;
  const catalogCount = businessKnowledgeCatalog.value.length;
  return uploadedDocumentsForAgent.value.filter((_, index) => catalogCount + index >= start && catalogCount + index < end);
});
const ruleKnowledgePage = computed(() => {
  const start = (knowledgePages.rule - 1) * knowledgePageSize;
  return uploadedDocumentsForCategory('rule').slice(start, start + knowledgePageSize);
});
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
const knowledgeRecordDomId = documentId => `knowledge-record-${documentId}`;

const focusKnowledgeId = computed(() => typeof route.query.focusKnowledge === 'string' ? route.query.focusKnowledge : '');
const focusKnowledgeCategory = computed(() => typeof route.query.focusCategory === 'string' ? route.query.focusCategory : '');

function changeTemplate(value) { if (!templateOptions.some(option => option.value === value)) return; agentTemplate.value = value; saveAgentTemplateOverride(activeKey.value, value); markDirty(`已切换为${templateMeta.value.label}`); }
function switchConfigTab(key) {
  if (!configTabs.value.some(tab => tab.key === key) || key === activeConfigTab.value) return;
  activeConfigTab.value = key;
  pendingDeleteDocumentId.value = '';
  if (key === 'basic') basicProfileVisible.value = true;
}
function switchKnowledgeTab(key) {
  const nextIndex = KNOWLEDGE_TABS.findIndex(tab => tab.key === key);
  if (nextIndex < 0 || key === knowledgeTab.value) return;
  knowledgeTabDirection.value = nextIndex > knowledgeTabIndex.value ? 1 : -1;
  knowledgeTab.value = key;
  pendingDeleteDocumentId.value = '';
}
function changeKnowledgePage(key, page) {
  const pageCount = key === 'business' ? businessKnowledgePageCount.value : ruleKnowledgePageCount.value;
  if (page < 1 || page > pageCount) return;
  knowledgePages[key] = page;
  pendingDeleteDocumentId.value = '';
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
function runMock() { mockRan.value = true; mockResponse.value = `已按“${currentBot.value.name}”的完整提示词完成本地模拟（${composePrompt(currentBot.value.prompt).length} 字）。回答将优先引用 ${selectedKnowledgeBases.value[0]?.label || uploadedDocumentsForAgent.value[0]?.name || '当前知识库'}，并保留已确认事实与推测内容的边界。`; }
function openUploadDrawer(category = 'business') { uploadDrawerCategory.value = category; knowledgeUploadInput.value?.openFilePicker(); }
function previewCatalogDocument(knowledgeBaseId) { const documentId = `catalog-${activeKey.value}-${knowledgeBaseId}`; router.push({ name: 'knowledge-preview', query: { agent: activeKey.value, document: documentId } }); }
function previewMappingKnowledgeDocument(documentId) { router.push({ name: 'knowledge-preview', query: { agent: activeKey.value, category: 'mapping', document: documentId } }); }
function previewUploadedDocument(documentId, category = 'business') { router.push({ name: 'knowledge-preview', query: { agent: activeKey.value, category: category === 'business' ? undefined : category, document: documentId } }); }
function requestDeleteDocument(documentId) {
  if (!canManageKnowledge.value) return;
  pendingDeleteDocumentId.value = pendingDeleteDocumentId.value === documentId ? '' : documentId;
}
function cancelDeleteDocument() { pendingDeleteDocumentId.value = ''; }
function deleteUploadedDocument(documentId) {
  if (!canManageKnowledge.value) return;
  const target = uploadedDocuments.value.find(document => document.id === documentId && document.agentKey === activeKey.value);
  if (!target) { pendingDeleteDocumentId.value = ''; return; }
  uploadedDocuments.value = uploadedDocuments.value.filter(document => document.id !== documentId);
  currentBot.value.knowledgeBaseIds = currentBot.value.knowledgeBaseIds.filter(id => id !== documentId);
  currentBot.value.ruleDocs = (currentBot.value.ruleDocs || []).filter(document => document.id !== documentId && document.fileName !== target.name);
  saveAgentKnowledgeDocuments(uploadedDocuments.value);
  pendingDeleteDocumentId.value = '';
  markDirty('知识文件已删除，待保存配置');
  showToast(`已删除「${target.name}」`);
}
function handleUploadedDocument(document) {
  uploadedDocuments.value = [...uploadedDocuments.value, document];
  saveAgentKnowledgeDocuments(uploadedDocuments.value);
  if (!currentBot.value.knowledgeBaseIds.includes(document.id)) currentBot.value.knowledgeBaseIds.push(document.id);
  if (document.category === 'rule') currentBot.value.ruleDocs = [...(currentBot.value.ruleDocs || []), { id: document.id, fileName: document.name, docName: document.name, size: 0, uploadedAt: document.updatedAt, status: 'done', rules: document.rules || [] }];
  markDirty('已上传，待保存配置');
}
function handleAvatarUpload(event) {
  const input = event.target;
  const file = input.files?.[0];
  input.value = '';
  if (!file) return;
  if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) { showToast('请选择 PNG、JPG 或 WebP 图片'); return; }
  if (file.size > 2 * 1024 * 1024) { showToast('图片大小不能超过 2 MB'); return; }
  const reader = new FileReader();
  reader.addEventListener('load', () => {
    if (typeof reader.result !== 'string') return;
    currentBot.value.avatar = reader.result;
    markDirty('已更换 logo');
  }, { once: true });
  reader.readAsDataURL(file);
}
function markAgentConfigChanged() {
  const agent = agents.value.find(item => item.key === activeKey.value);
  if (agent && ['published', 'pending-release'].includes(agent.status)) setAgentStatus(activeKey.value, 'testing');
}
function resetCurrent() { state.config.bots[activeKey.value] = normalizeBotConfig(allBotConfigs[activeKey.value] || allBotConfigs.home); ensureBotConfig(activeKey.value); alignAgentIdentity(); syncMappingTemplate(); agentTemplate.value = manifestAgent.value?.template || fallbackTemplates[activeKey.value] || 'chat'; saveAgentTemplateOverride(activeKey.value, agentTemplate.value); markAgentConfigChanged(); markDirty('已恢复当前 Agent 默认值，记得保存'); }
function saveConfig() { alignAgentIdentity(); currentBot.value.suggestedQuestions = currentBot.value.suggestedQuestions.map(question => question.trim()).filter(Boolean); currentBot.value.mappingTemplateId = mappingTemplateId.value || undefined; localStorage.setItem(STORAGE_KEY, JSON.stringify(state.config, null, 2)); markAgentConfigChanged(); saveStatus.value = '已保存'; saveState.value = 'saved'; window.clearTimeout(saveTimer); saveTimer = window.setTimeout(() => { saveStatus.value = '本地配置'; saveState.value = ''; }, 1600); }
function exportConfig() { alignAgentIdentity(); currentBot.value.mappingTemplateId = mappingTemplateId.value || undefined; const blob = new Blob([JSON.stringify({ agent: activeKey.value, template: agentTemplate.value, config: currentBot.value }, null, 2)], { type: 'application/json;charset=utf-8' }); const url = URL.createObjectURL(blob); const link = document.createElement('a'); link.href = url; link.download = `${activeKey.value}-ai-config.json`; link.click(); URL.revokeObjectURL(url); }
function markDirty(text = '未保存') { saveStatus.value = text; saveState.value = 'dirty'; }
function restoreKnowledgeFocus() {
  const id = focusKnowledgeId.value;
  if (!id) return;
  const category = focusKnowledgeCategory.value || (id.startsWith('catalog-') ? 'business' : 'business');
  activeConfigTab.value = category === 'mapping' ? 'mapping' : 'knowledge';
  if (category === 'business') {
    const catalogIndex = businessKnowledgeCatalog.value.findIndex(item => `catalog-${activeKey.value}-${item.id}` === id);
    const uploadedIndex = uploadedDocumentsForAgent.value.findIndex(document => document.id === id);
    const index = catalogIndex >= 0 ? catalogIndex : uploadedIndex >= 0 ? businessKnowledgeCatalog.value.length + uploadedIndex : -1;
    if (index >= 0) { knowledgeTab.value = 'business'; knowledgePages.business = Math.floor(index / knowledgePageSize) + 1; }
  } else if (category === 'rule') {
    const index = uploadedDocumentsForCategory('rule').findIndex(document => document.id === id);
    if (index >= 0) { knowledgeTab.value = 'rule'; knowledgePages.rule = Math.floor(index / knowledgePageSize) + 1; }
  }
  scrollToKnowledgeRecord(id);
}
function scrollToKnowledgeRecord(documentId, attempt = 0) {
  nextTick(() => requestAnimationFrame(() => {
    const record = document.getElementById(knowledgeRecordDomId(documentId));
    if (record) {
      record.scrollIntoView({ behavior: attempt ? 'auto' : 'smooth', block: 'center' });
      record.classList.add('knowledge-record-focus');
      window.setTimeout(() => record.classList.remove('knowledge-record-focus'), 1400);
      return;
    }
    if (attempt < 20) window.setTimeout(() => scrollToKnowledgeRecord(documentId, attempt + 1), 40);
  }));
}
watch(activeKey, key => { ensureBotConfig(key); const overrides = loadAgentTemplateOverrides(); agentTemplate.value = overrides[key] || agents.value.find(agent => agent.key === key)?.template || fallbackTemplates[key] || 'chat'; alignAgentIdentity(); syncMappingTemplate(); activeConfigTab.value = 'prompt'; knowledgeTab.value = 'business'; knowledgePages.business = 1; knowledgePages.rule = 1; basicProfileVisible.value = true; pendingDeleteDocumentId.value = ''; saveStatus.value = '未修改'; saveState.value = ''; document.title = `Agent 配置 · ${operatorAgent.value.name}`; nextTick(restoreKnowledgeFocus); });
watch(isSuperAdmin, allowed => { if (!allowed && activeConfigTab.value === 'workflow') activeConfigTab.value = 'basic'; });
syncMappingTemplate();
watch([focusKnowledgeId, focusKnowledgeCategory], restoreKnowledgeFocus);
watch([knowledgeTab, () => knowledgePages.business, () => knowledgePages.rule], () => { if (focusKnowledgeId.value) scrollToKnowledgeRecord(focusKnowledgeId.value); });
onMounted(() => { alignAgentIdentity(); document.title = `Agent 配置 · ${operatorAgent.value.name}`; requestAnimationFrame(() => { revealed.value = true; restoreKnowledgeFocus(); }); });
</script>
