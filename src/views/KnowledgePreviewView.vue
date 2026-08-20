<template>
  <div class="platform-page knowledge-preview-page">
    <PlatformRail active="operator" />
    <main class="platform-main">
      <section class="knowledge-preview-context">
        <RouterLink class="knowledge-preview-back" :to="{ name: 'ai-config', query: { agent: activeKey } }">← 返回 Agent 配置</RouterLink>
        <div class="knowledge-preview-agent"><span class="agent-mark">{{ activeAgent.mark }}</span><div><h2>{{ activeAgent.name }}</h2><p>{{ activeAgent.shortDescription }}</p></div></div>
      </section>

      <MappingKnowledgePreview v-if="isMappingPreview" :agent-key="activeKey" :agent-name="activeAgent.name" :source-name="mappingPreviewSource" />
      <div v-else-if="documents.length" class="knowledge-preview-layout">
        <section class="knowledge-document-index" aria-label="知识库文档列表">
          <div class="knowledge-preview-section-head"><div><span>业务知识库</span><h2>{{ knowledgeProfile.libraryName }}</h2></div><strong>{{ documents.length }} 份文档</strong></div>
          <div class="knowledge-document-list">
            <button v-for="document in documents" :key="document.id" class="knowledge-document-row" :class="{ active: document.id === selectedDocument?.id }" type="button" @click="selectDocument(document.id)">
              <span class="knowledge-document-icon">{{ document.type }}</span><span class="knowledge-document-copy"><strong>{{ document.name }}</strong><small>{{ document.description }}</small><em>{{ knowledgeStatusLabel(document.status) }} · {{ document.chunks }} chunks</em></span>
            </button>
          </div>
        </section>

        <article v-if="selectedDocument" class="knowledge-document-preview">
          <header class="knowledge-document-preview-head"><div><span>{{ selectedDocument.type }} · {{ knowledgeStatusLabel(selectedDocument.status) }}</span><h2>{{ selectedDocument.name }}</h2><p>{{ selectedDocument.description }}</p></div><RouterLink class="knowledge-inline-link" :to="{ name: 'ai-config', query: { agent: activeKey } }">返回配置</RouterLink></header>
          <div class="knowledge-document-meta"><div><span>文件来源</span><strong>{{ selectedDocument.source }}</strong></div><div><span>文件大小</span><strong>{{ selectedDocument.sizeLabel }}</strong></div><div><span>更新时间</span><strong>{{ selectedDocument.updatedAt }}</strong></div><div><span>知识片段</span><strong>{{ selectedDocument.chunks || '待解析' }}</strong></div></div>
          <section class="knowledge-content-preview"><div class="knowledge-content-preview-head"><span>内容预览</span><small>当前展示可预览的文档片段</small></div><div v-for="(block, index) in previewBlocks" :key="`${selectedDocument.id}-${index}`" class="knowledge-content-block"><span>{{ String(index + 1).padStart(2, '0') }}</span><p>{{ block }}</p></div></section>
        </article>
      </div>
      <section v-else class="knowledge-preview-empty"><strong>当前 Agent 尚未挂载业务知识库</strong><p>返回 Agent 配置页上传或选择业务知识文档。</p><RouterLink class="knowledge-inline-link" :to="{ name: 'ai-config', query: { agent: activeKey } }">返回 Agent 配置</RouterLink></section>
    </main>
  </div>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { RouterLink, useRoute, useRouter } from 'vue-router';
import PlatformRail from '../components/PlatformRail.vue';
import MappingKnowledgePreview from '../components/mapping/MappingKnowledgePreview.vue';
import { allBotConfigs, knowledgeBaseCatalog, loadConfig, normalizeBotConfig } from '../bot/ai-config-data';
import { catalogKnowledgeDocument, getAgentKnowledgeProfile, knowledgeStatusLabel, loadAgentKnowledgeDocuments, type AgentKnowledgeDocument } from '../domain/agent-knowledge-base';
import { useAgentPlatform } from '../composables/useAgentPlatform';
import '../styles/platform.css';
import '../styles/knowledge-base.css';

const route = useRoute();
const router = useRouter();
const { agents } = useAgentPlatform();
const requestedAgentKey = computed(() => typeof route.query.agent === 'string' ? route.query.agent : 'financing');
const activeKey = computed(() => allBotConfigs[requestedAgentKey.value] || agents.value.some(agent => agent.key === requestedAgentKey.value) ? requestedAgentKey.value : 'financing');
const config = loadConfig();
const activeAgent = computed(() => agents.value.find(agent => agent.key === activeKey.value) || { key: activeKey.value, name: config.bots[activeKey.value]?.name || '当前 Agent', mark: '智', shortDescription: config.bots[activeKey.value]?.subtitle || '', status: 'published', template: 'chat', route: { name: activeKey.value }, category: '', description: '', version: '', owner: '', capabilities: [], tags: [], requiresUpload: false, needsConfirmation: false });
const currentBot = computed(() => config.bots[activeKey.value] || normalizeBotConfig(allBotConfigs.home));
const knowledgeProfile = computed(() => getAgentKnowledgeProfile(activeKey.value, activeAgent.value.name));
const isMappingPreview = computed(() => route.query.category === 'mapping');
const businessKnowledgeCatalog = computed(() => knowledgeBaseCatalog.filter(item => item.type === 'business'));
const uploadedDocuments = ref(loadAgentKnowledgeDocuments());
const requestedDocumentId = computed(() => typeof route.query.document === 'string' ? route.query.document : '');
const documents = computed<AgentKnowledgeDocument[]>(() => [
  ...businessKnowledgeCatalog.value.filter(item => currentBot.value.knowledgeBaseIds.includes(item.id) || `catalog-${activeKey.value}-${item.id}` === requestedDocumentId.value).map(item => catalogKnowledgeDocument(activeKey.value, item)),
  ...uploadedDocuments.value.filter(document => document.agentKey === activeKey.value && (document.category || 'business') === 'business')
]);
const mappingPreviewSource = computed(() => {
  const catalog = knowledgeBaseCatalog.find(item => `catalog-${activeKey.value}-${item.id}` === requestedDocumentId.value);
  if (catalog) return catalog.label;
  return uploadedDocuments.value.find(document => document.id === requestedDocumentId.value)?.name || `${activeAgent.value.name}映射知识库`;
});
const selectedDocumentId = ref(typeof route.query.document === 'string' ? route.query.document : '');
const selectedDocument = computed(() => documents.value.find(document => document.id === selectedDocumentId.value) || documents.value[0] || null);
const previewBlocks = computed(() => selectedDocument.value?.previewText.split(/\n{2,}/).map(block => block.trim()).filter(Boolean).slice(0, 8) || []);

watch(() => route.query.document, value => { selectedDocumentId.value = typeof value === 'string' ? value : ''; });
watch(documents, value => { if (!value.some(document => document.id === selectedDocumentId.value)) selectedDocumentId.value = value[0]?.id || ''; }, { immediate: true });

function selectDocument(documentId: string): void {
  selectedDocumentId.value = documentId;
  router.replace({ name: 'knowledge-preview', query: { agent: activeKey.value, document: documentId } });
}
</script>
