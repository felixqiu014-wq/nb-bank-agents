<template>
  <input ref="fileInput" class="sr-only knowledge-upload-input" type="file" :accept="categoryMeta.accept" @change="handleFileChange" />
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';
import { createUploadedKnowledgeDocument, type AgentKnowledgeDocument, type KnowledgeDocumentCategory } from '../../domain/agent-knowledge-base';

const props = withDefaults(defineProps<{ agentKey: string; category?: KnowledgeDocumentCategory }>(), { category: 'business' });
const emit = defineEmits<{ uploaded: [document: AgentKnowledgeDocument]; error: [message: string] }>();
const categoryMetaMap: Record<KnowledgeDocumentCategory, { accept: string; extensions: string[]; description: string }> = {
  business: { accept: '.pdf,.doc,.docx,.xls,.xlsx,.csv,.md,.txt', extensions: ['pdf', 'doc', 'docx', 'xls', 'xlsx', 'csv', 'md', 'txt'], description: '当前 Agent 上传的业务知识文档。' },
  rule: { accept: '.pdf,.doc,.docx,.md,.txt', extensions: ['pdf', 'doc', 'docx', 'md', 'txt'], description: '当前 Agent 上传的制度规则文档。' },
  mapping: { accept: '.xlsx,.xls,.csv,.json,.txt,.md', extensions: ['xlsx', 'xls', 'csv', 'json', 'txt', 'md'], description: '当前 Agent 上传的字段映射文档。' }
};
const categoryMeta = computed(() => categoryMetaMap[props.category]);
const fileInput = ref<HTMLInputElement | null>(null);

function openFilePicker(): void {
  if (fileInput.value) {
    fileInput.value.value = '';
    fileInput.value.click();
  }
}

async function handleFileChange(event: Event): Promise<void> {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  if (!file) return;
  const extension = file.name.split('.').pop()?.toLowerCase() || '';
  if (!categoryMeta.value.extensions.includes(extension)) {
    emit('error', `暂不支持该文件格式，请重新选择文件。`);
    return;
  }
  let previewText = '';
  if (['csv', 'md', 'txt'].includes(extension)) {
    try { previewText = (await file.text()).slice(0, 12000); } catch { previewText = ''; }
  }
  emit('uploaded', createUploadedKnowledgeDocument(props.agentKey, file, categoryMeta.value.description, previewText, props.category));
}

defineExpose({ openFilePicker });
</script>
