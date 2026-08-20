<template>
  <div v-if="open" class="knowledge-drawer-layer" @click.self="close">
    <aside class="knowledge-drawer" role="dialog" aria-modal="true" aria-labelledby="knowledge-upload-title">
      <header class="knowledge-drawer-head">
        <div><span>{{ categoryMeta.label }}</span><h2 id="knowledge-upload-title">{{ categoryMeta.title }}</h2><p>上传到 {{ libraryName }}，仅供当前 Agent 使用</p></div>
        <button class="knowledge-close" type="button" aria-label="关闭上传面板" @click="close">×</button>
      </header>

      <form class="knowledge-drawer-body" @submit.prevent="submit">
        <label class="knowledge-file-picker" :class="{ 'has-file': selectedFile }">
          <input ref="fileInput" type="file" :accept="categoryMeta.accept" @change="handleFileChange" />
          <strong>{{ selectedFile ? selectedFile.name : categoryMeta.fileLabel }}</strong>
          <span>{{ selectedFile ? `${fileType} · ${fileSize}` : categoryMeta.fileHint }}</span>
        </label>
        <p v-if="errorMessage" class="knowledge-form-error">{{ errorMessage }}</p>
        <label class="knowledge-form-field"><span>文档说明</span><textarea v-model="description" rows="3" :placeholder="categoryMeta.descriptionPlaceholder" /></label>
        <div class="knowledge-upload-note"><strong>当前归属</strong><span>{{ agentName }} · {{ libraryName }}</span><small>上传完成后可在预览页查看文件信息和内容片段。</small></div>
      </form>

      <footer class="knowledge-drawer-foot">
        <UiButton @click="close">取消</UiButton>
        <UiButton variant="primary" :disabled="!selectedFile || reading" @click="submit">{{ reading ? '读取文件中' : '登记知识库' }}</UiButton>
      </footer>
    </aside>
  </div>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import UiButton from '../ui/UiButton.vue';
import { createUploadedKnowledgeDocument, fileExtension, formatFileSize, type AgentKnowledgeDocument, type KnowledgeDocumentCategory } from '../../domain/agent-knowledge-base';

const props = withDefaults(defineProps<{ open: boolean; agentKey: string; agentName: string; libraryName: string; category?: KnowledgeDocumentCategory }>(), { category: 'business' });
const emit = defineEmits<{ close: []; uploaded: [document: AgentKnowledgeDocument] }>();
const categoryMetaMap: Record<KnowledgeDocumentCategory, { label: string; title: string; accept: string; extensions: string[]; fileLabel: string; fileHint: string; descriptionPlaceholder: string }> = {
  business: { label: '业务知识库', title: '上传业务数据', accept: '.pdf,.doc,.docx,.xls,.xlsx,.csv,.md,.txt', extensions: ['pdf', 'doc', 'docx', 'xls', 'xlsx', 'csv', 'md', 'txt'], fileLabel: '选择业务数据文件', fileHint: '支持 Excel、CSV、PDF、Word、Markdown 和 TXT', descriptionPlaceholder: '说明这份数据适用于哪些业务口径' },
  rule: { label: '规则知识库', title: '上传制度文档', accept: '.pdf,.doc,.docx,.md,.txt', extensions: ['pdf', 'doc', 'docx', 'md', 'txt'], fileLabel: '选择制度规则文档', fileHint: '支持 PDF、Word、Markdown 和 TXT', descriptionPlaceholder: '说明这份制度资料适用于哪些审核边界' },
  mapping: { label: '映射知识库', title: '上传映射文件', accept: '.xlsx,.xls,.csv,.json,.txt,.md', extensions: ['xlsx', 'xls', 'csv', 'json', 'txt', 'md'], fileLabel: '选择字段映射文件', fileHint: '支持 Excel、CSV、JSON、Markdown 和 TXT', descriptionPlaceholder: '说明这份映射资料适用于哪些字段关系' }
};
const categoryMeta = computed(() => categoryMetaMap[props.category]);
const fileInput = ref<HTMLInputElement | null>(null);
const selectedFile = ref<File | null>(null);
const description = ref('');
const previewText = ref('');
const errorMessage = ref('');
const reading = ref(false);
const fileType = ref('');
const fileSize = ref('');

watch(() => props.open, open => { if (open) reset(); });

function reset(): void {
  selectedFile.value = null;
  description.value = '';
  previewText.value = '';
  errorMessage.value = '';
  reading.value = false;
  fileType.value = '';
  fileSize.value = '';
  if (fileInput.value) fileInput.value.value = '';
}

async function handleFileChange(event: Event): Promise<void> {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  if (!file) return;
  const extension = file.name.split('.').pop()?.toLowerCase() || '';
  if (!categoryMeta.value.extensions.includes(extension)) {
    errorMessage.value = `暂不支持该文件格式，请选择${categoryMeta.value.fileLabel}。`;
    return;
  }
  selectedFile.value = file;
  fileType.value = fileExtension(file.name);
  fileSize.value = formatFileSize(file.size);
  errorMessage.value = '';
  reading.value = true;
  previewText.value = '';
  if (['csv', 'md', 'txt'].includes(extension)) {
    try { previewText.value = (await file.text()).slice(0, 12000); } catch { previewText.value = ''; }
  }
  reading.value = false;
}

function submit(): void {
  if (!selectedFile.value || reading.value) return;
  emit('uploaded', createUploadedKnowledgeDocument(props.agentKey, selectedFile.value, description.value, previewText.value, props.category));
  emit('close');
}

function close(): void { emit('close'); }
</script>

<style scoped>
.knowledge-drawer-layer { position: fixed; inset: 0; z-index: var(--z-modal); display: flex; justify-content: flex-end; background: rgba(42, 36, 28, .26); }
.knowledge-drawer { display: flex; flex-direction: column; width: min(480px, 100vw); height: 100%; overflow: auto; background: var(--paper-1); box-shadow: var(--elev-3); }
.knowledge-drawer-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 18px; padding: 24px 24px 18px; border-bottom: 1px solid var(--line); background: var(--paper-2); }
.knowledge-drawer-head span { color: var(--brand); font-family: var(--mono); font-size: 10px; letter-spacing: .14em; }
.knowledge-drawer-head h2 { margin: 8px 0 0; font-family: var(--serif); font-size: 20px; }
.knowledge-drawer-head p { margin: 7px 0 0; color: var(--ink-mute); font-size: 11px; line-height: 1.55; }
.knowledge-close { width: 34px; height: 34px; border: 1px solid var(--line); border-radius: var(--r-ctrl); background: var(--paper-1); color: var(--ink-mute); font-size: 20px; line-height: 1; cursor: pointer; }
.knowledge-drawer-body { display: grid; gap: 18px; padding: 22px 24px 24px; }
.knowledge-file-picker { display: grid; min-height: 142px; align-content: center; justify-items: center; gap: 8px; padding: 24px; border: 1px dashed var(--line-strong); background: var(--paper); text-align: center; cursor: pointer; transition: border-color .18s var(--expo), background .18s var(--expo), transform .18s var(--expo); }
.knowledge-file-picker:hover, .knowledge-file-picker.has-file { border-color: var(--brand); background: var(--brand-faint); }
.knowledge-file-picker:active { transform: scale(.99); }
.knowledge-file-picker input { position: absolute; width: 1px; height: 1px; opacity: 0; }
.knowledge-file-picker strong { max-width: 100%; overflow: hidden; color: var(--ink); font-size: 13px; text-overflow: ellipsis; white-space: nowrap; }
.knowledge-file-picker span { color: var(--ink-mute); font-size: 10px; line-height: 1.5; }
.knowledge-form-field { display: grid; gap: 7px; color: var(--ink-mute); font-size: 10px; }
.knowledge-form-field textarea { width: 100%; box-sizing: border-box; min-height: 82px; padding: 10px; resize: vertical; border: 1px solid var(--line); border-radius: var(--r-ctrl); background: var(--paper); color: var(--ink); outline: none; font: inherit; font-size: 12px; line-height: 1.6; }
.knowledge-form-field textarea:focus { border-color: var(--brand); box-shadow: 0 0 0 3px var(--brand-faint); }
.knowledge-form-error { margin: -8px 0 0; color: var(--risk); font-size: 10px; }
.knowledge-upload-note { display: grid; gap: 5px; padding: 12px; border: 1px solid var(--line); background: var(--paper-2); }
.knowledge-upload-note strong { font-size: 11px; }
.knowledge-upload-note span, .knowledge-upload-note small { color: var(--ink-mute); font-size: 10px; line-height: 1.5; }
.knowledge-drawer-foot { display: flex; justify-content: flex-end; gap: 8px; margin-top: auto; padding: 16px 24px 24px; border-top: 1px solid var(--line); }
@media (max-width: 560px) { .knowledge-drawer-head, .knowledge-drawer-body, .knowledge-drawer-foot { padding-inline: 18px; } .knowledge-drawer-foot { padding-bottom: calc(18px + env(safe-area-inset-bottom)); } }
@media (prefers-reduced-motion: reduce) { .knowledge-file-picker { transition: none; } }
</style>
