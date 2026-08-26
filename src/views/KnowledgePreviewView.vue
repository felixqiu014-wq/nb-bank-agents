<template>
  <div class="platform-page knowledge-preview-page">
    <PlatformRail active="operator" />
    <main class="platform-main">
      <section class="knowledge-preview-context">
        <RouterLink class="knowledge-preview-back" :to="configReturnLocation">← 返回 Agent 配置</RouterLink>
        <div class="knowledge-preview-agent"><span class="agent-mark">{{ activeAgent.mark }}</span><div><h2>{{ activeAgent.name }}</h2><p>{{ activeAgent.shortDescription }}</p></div></div>
      </section>

      <MappingKnowledgePreview v-if="isMappingPreview" :agent-key="activeKey" :agent-name="activeAgent.name" :source-name="mappingPreviewSource" />
      <div v-else-if="documents.length" class="knowledge-preview-layout">
        <RuleKnowledgePreview v-if="selectedDocument?.category === 'rule'" :document="selectedDocument" :return-location="configReturnLocation" @update="updateRuleDocument" />
        <article v-else-if="selectedDocument" class="knowledge-document-preview">
          <header class="knowledge-document-preview-head"><div><span>{{ selectedDocument.type }} · {{ knowledgeStatusLabel(selectedDocument.status) }}</span><h2>{{ selectedDocument.name }}</h2><p>{{ selectedDocument.description }}</p></div><RouterLink class="knowledge-inline-link" :to="configReturnLocation">返回配置</RouterLink></header>
          <div class="knowledge-document-meta"><div><span>文件来源</span><strong>{{ selectedDocument.source }}</strong></div><div><span>文件大小</span><strong>{{ selectedDocument.sizeLabel }}</strong></div><div><span>更新时间</span><strong>{{ selectedDocument.updatedAt }}</strong></div><div><span>知识片段</span><strong>{{ selectedDocument.chunks || '待解析' }}</strong></div></div>
          <section class="knowledge-content-preview"><div class="knowledge-content-preview-head"><span>内容预览</span><small>当前展示可预览的文档片段</small></div><div v-for="(block, index) in previewBlocks" :key="`${selectedDocument.id}-${index}`" class="knowledge-content-block"><span>{{ String(index + 1).padStart(2, '0') }}</span><p>{{ block }}</p></div></section>
        </article>
      </div>
      <section v-else class="knowledge-preview-empty"><strong>当前 Agent 尚未挂载业务知识库</strong><p>返回 Agent 配置页上传或选择业务知识文档。</p><RouterLink class="knowledge-inline-link" :to="{ name: 'ai-config', query: { agent: activeKey } }">返回 Agent 配置</RouterLink></section>
    </main>
  </div>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';
import { RouterLink, useRoute } from 'vue-router';
import PlatformRail from '../components/PlatformRail.vue';
import MappingKnowledgePreview from '../components/mapping/MappingKnowledgePreview.vue';
import RuleKnowledgePreview from '../components/knowledge/RuleKnowledgePreview.vue';
import { allBotConfigs, knowledgeBaseCatalog, loadConfig, normalizeBotConfig } from '../bot/ai-config-data';
import { catalogKnowledgeDocument, knowledgeStatusLabel, loadAgentKnowledgeDocuments, saveAgentKnowledgeDocuments, type AgentKnowledgeDocument, type AgentKnowledgeRule } from '../domain/agent-knowledge-base';
import type { BotRuleDocument } from '../types/bot';
import { useAgentPlatform } from '../composables/useAgentPlatform';
import '../styles/platform.css';
import '../styles/knowledge-base.css';

const route = useRoute();
const { agents } = useAgentPlatform();
const requestedAgentKey = computed(() => typeof route.query.agent === 'string' ? route.query.agent : 'financing');
const activeKey = computed(() => allBotConfigs[requestedAgentKey.value] || agents.value.some(agent => agent.key === requestedAgentKey.value) ? requestedAgentKey.value : 'financing');
const config = loadConfig();
const activeAgent = computed(() => agents.value.find(agent => agent.key === activeKey.value) || { key: activeKey.value, name: config.bots[activeKey.value]?.name || '当前 Agent', mark: '智', shortDescription: config.bots[activeKey.value]?.subtitle || '', status: 'published', template: 'chat', route: { name: activeKey.value }, category: '', description: '', version: '', owner: '', capabilities: [], tags: [], requiresUpload: false, needsConfirmation: false });
const currentBot = computed(() => config.bots[activeKey.value] || normalizeBotConfig(allBotConfigs.home));
const isMappingPreview = computed(() => route.query.category === 'mapping');
const requestedCategory = computed(() => route.query.category === 'rule' ? 'rule' : route.query.category === 'mapping' ? 'mapping' : 'business');
const businessKnowledgeCatalog = computed(() => knowledgeBaseCatalog.filter(item => item.type === 'business'));
const uploadedDocuments = ref(loadAgentKnowledgeDocuments());
const requestedDocumentId = computed(() => typeof route.query.document === 'string' ? route.query.document : '');
const documents = computed<AgentKnowledgeDocument[]>(() => [
  ...(requestedCategory.value === 'business' ? businessKnowledgeCatalog.value.filter(item => currentBot.value.knowledgeBaseIds.includes(item.id) || `catalog-${activeKey.value}-${item.id}` === requestedDocumentId.value).map(item => catalogKnowledgeDocument(activeKey.value, item)) : []),
  ...uploadedDocuments.value.filter(document => document.agentKey === activeKey.value && (document.category || 'business') === requestedCategory.value)
]);
const mappingPreviewSource = computed(() => {
  const catalog = knowledgeBaseCatalog.find(item => `catalog-${activeKey.value}-${item.id}` === requestedDocumentId.value);
  if (catalog) return catalog.label;
  return uploadedDocuments.value.find(document => document.id === requestedDocumentId.value)?.name || `${activeAgent.value.name}映射知识库`;
});
const selectedDocument = computed(() => documents.value.find(document => document.id === requestedDocumentId.value) || documents.value[0] || null);
const configReturnLocation = computed(() => ({ name: 'ai-config', query: { agent: activeKey.value, focusKnowledge: selectedDocument.value?.id || requestedDocumentId.value, focusCategory: selectedDocument.value?.category || (isMappingPreview.value ? 'mapping' : 'business') } }));
const previewBlocks = computed(() => selectedDocument.value?.previewText.split(/\n{2,}/).map(block => block.trim()).filter(Boolean).slice(0, 8) || []);
function updateRuleDocument(rules: AgentKnowledgeRule[]): void {
  const documentId = selectedDocument.value?.id;
  if (!documentId || !selectedDocument.value || selectedDocument.value.category !== 'rule') return;
  uploadedDocuments.value = uploadedDocuments.value.map(document => document.id === documentId ? { ...document, rules } : document);
  saveAgentKnowledgeDocuments(uploadedDocuments.value);
  const bot = config.bots[activeKey.value];
  if (bot) {
    bot.ruleDocs = (bot.ruleDocs || []).map((doc: BotRuleDocument) => doc.id === documentId || doc.fileName === selectedDocument.value?.name
      ? { ...doc, id: documentId, fileName: selectedDocument.value?.name || doc.fileName, docName: selectedDocument.value?.name || doc.docName, size: doc.size || 0, uploadedAt: selectedDocument.value?.updatedAt || doc.uploadedAt, status: 'done', rules }
      : doc);
    localStorage.setItem('bon_ai_config_page_v1', JSON.stringify(config, null, 2));
  }
}
</script>
