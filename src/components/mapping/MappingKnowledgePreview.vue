<template>
  <section class="mapping-preview-section" aria-label="映射知识模板预览">
    <div class="mapping-preview-section-head"><div><span>映射知识库</span><h2>{{ sourceName || `${agentName}映射知识库` }}</h2><p>在预览页维护当前 Agent 的字段关系和运行覆盖度。</p></div><strong>{{ mappingStats.coverage }}% 覆盖</strong></div>
    <div class="mapping-workspace">
      <div class="mapping-template-sidebar">
        <div class="mapping-template-toolbar">
          <div><strong>模板清单</strong><span>{{ mappingCoverageUpdatedAt ? `最近更新覆盖度：${mappingCoverageUpdatedAt}` : '维护来源文件、字段关系和运行要求' }}</span></div>
          <div class="mapping-template-actions"><UiButton variant="secondary" @click="openNewMappingTemplate">新增模板</UiButton><UiButton variant="secondary" @click="refreshMappingCoverage">更新覆盖度</UiButton><UiSelect :model-value="mappingTemplateId" :options="mappingTemplateOptions" @update:model-value="selectMappingTemplate" /></div>
        </div>
        <div class="mapping-legend"><span><i class="is-required">!</i>必选字段：缺失会影响 Agent 运行</span><span><i class="is-optional">!</i>可选字段：缺失不影响正常运行</span></div>
        <div class="mapping-template-list">
          <button v-for="template in mappingTemplates" :key="template.id" class="mapping-template-option" :class="{ active: template.id === mappingTemplateId }" type="button" :aria-pressed="template.id === mappingTemplateId" @click="selectMappingTemplate(template.id)">
            <span class="mapping-template-main"><strong>{{ template.name }} <i class="mapping-template-kind">{{ isSystemMappingTemplate(agentKey, template.id) ? '系统模板' : '自定义模板' }}</i></strong><small>{{ template.source }} · {{ template.version }} · 更新于 {{ template.updatedAt }}</small><em>{{ template.description }}</em></span>
            <span class="mapping-template-stat"><strong>{{ mappingTemplateStats(template).coverage }}%</strong><small>必选 {{ mappingTemplateStats(template).requiredMappedFields }}/{{ mappingTemplateStats(template).requiredFields }} · 可选 {{ mappingTemplateStats(template).optionalMappedFields }}/{{ mappingTemplateStats(template).optionalFields }}</small></span>
            <span class="mapping-template-action">{{ template.id === mappingTemplateId ? '当前使用' : '切换' }}</span>
          </button>
        </div>
      </div>

      <div class="mapping-template-detail">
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
            <UiButton v-if="isSystemMappingTemplate(agentKey, selectedMappingTemplate.id)" size="sm" @click="resetSelectedMappingTemplate">恢复基线</UiButton>
            <UiButton v-else size="sm" @click="requestDeleteMappingTemplate">{{ pendingDeleteId === selectedMappingTemplate.id ? '再次确认删除' : '删除模板' }}</UiButton>
            <button v-if="pendingDeleteId === selectedMappingTemplate.id" class="mapping-cancel-delete" type="button" @click="pendingDeleteId = ''">取消</button>
          </div>
        </div>
        <div class="mapping-coverage" :class="{ 'is-blocked': !mappingStats.canRun }"><div><span>当前模板映射覆盖度</span><strong>{{ mappingStats.canRun ? '满足 Agent 最小运行要求' : `缺少 ${mappingStats.missingRequiredFields} 个必选字段` }}</strong></div><div class="mapping-coverage-track"><span :style="{ width: `${mappingStats.coverage}%` }"></span></div><div class="mapping-coverage-breakdown"><span>必选 {{ mappingStats.requiredMappedFields }}/{{ mappingStats.requiredFields }}</span><span>可选 {{ mappingStats.optionalMappedFields }}/{{ mappingStats.optionalFields }}</span><span>总计 {{ mappingStats.mappedFields }}/{{ mappingStats.totalFields }}</span></div></div>
        <div class="mapping-table-list"><div v-for="table in selectedMappingTemplate.tables" :key="table.id" class="mapping-table"><button class="mapping-table-head" type="button" :aria-expanded="expandedMappingTables.includes(table.id)" @click="toggleMappingTable(table.id)"><span><strong>{{ table.label }}</strong><small>{{ table.id }}</small></span><span>必选 {{ table.fields.filter(field => field.requirement === 'required' && field.mapped).length }}/{{ table.fields.filter(field => field.requirement === 'required').length }} · 可选 {{ table.fields.filter(field => field.requirement === 'optional' && field.mapped).length }}/{{ table.fields.filter(field => field.requirement === 'optional').length }} <i :class="{ open: expandedMappingTables.includes(table.id) }" aria-hidden="true"></i></span></button><div v-if="expandedMappingTables.includes(table.id)" class="mapping-field-list"><div v-for="field in table.fields" :key="`${table.id}-${field.targetKey}`" class="mapping-field-row"><span class="mapping-field-label"><i :class="`is-${field.requirement}`">{{ field.requirement === 'required' ? '必选' : '可选' }}</i><span>{{ field.sourceLabel }}</span></span><b>→</b><code>{{ field.targetKey }}</code><em class="mapping-field-status" :class="{ mapped: field.mapped, 'is-required': !field.mapped && field.requirement === 'required', 'is-optional': !field.mapped && field.requirement === 'optional' }"><i v-if="!field.mapped">!</i>{{ field.mapped ? '前端已映射' : field.requirement === 'required' ? '必选字段缺失' : '可选字段未映射' }}</em></div></div></div></div>
      </div>
    </div>
  </section>
  <MappingTemplateEditorDrawer :open="mappingEditorOpen" :agent-name="agentName" :template="mappingEditorTemplate" :is-new="mappingEditorIsNew" @close="closeMappingEditor" @save="saveMappingEditor" />
</template>

<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue';
import UiButton from '../ui/UiButton.vue';
import UiSelect from '../ui/UiSelect.vue';
import MappingTemplateEditorDrawer from './MappingTemplateEditorDrawer.vue';
import { STORAGE_KEY, allBotConfigs, loadConfig, normalizeBotConfig } from '../../bot/ai-config-data';
import { deleteMappingTemplate, isSystemMappingTemplate, mappingTemplateStats, mappingTemplatesForAgent, refreshMappingTemplateCoverage, resetMappingTemplate, saveMappingTemplate, type AgentMappingTemplate } from '../../domain/agent-mapping-config';
import '../../styles/ai-config.css';

const props = defineProps<{ agentKey: string; agentName: string; sourceName?: string }>();
const state = reactive({ config: loadConfig() });
const mappingRevision = ref(0);
const mappingTemplateId = ref('');
const mappingCoverageUpdatedAt = ref('');
const expandedMappingTables = ref<string[]>([]);
const mappingEditorOpen = ref(false);
const mappingEditorTemplate = ref<AgentMappingTemplate | null>(null);
const mappingEditorIsNew = ref(false);
const pendingDeleteId = ref('');
const emptyMappingTemplate: AgentMappingTemplate = { id: 'empty', name: '暂无映射模板', source: '', version: '', updatedAt: '', description: '', tables: [] };

function ensureBotConfig(agentKey: string): void {
  if (state.config.bots[agentKey]) return;
  const base = allBotConfigs[agentKey];
  if (!base) throw new Error(`找不到 Agent 配置：${agentKey}`);
  state.config.bots[agentKey] = { ...normalizeBotConfig(base), id: agentKey };
}
ensureBotConfig(props.agentKey);
const currentBot = computed(() => state.config.bots[props.agentKey]);
const mappingTemplates = computed(() => { void mappingRevision.value; return mappingTemplatesForAgent(props.agentKey); });
const mappingTemplateOptions = computed(() => mappingTemplates.value.map(template => ({ value: template.id, label: template.name })));
const selectedMappingTemplate = computed(() => mappingTemplates.value.find(template => template.id === mappingTemplateId.value) || mappingTemplates.value[0] || emptyMappingTemplate);
const mappingStats = computed(() => mappingTemplateStats(selectedMappingTemplate.value));

function persistConfig(): void {
  currentBot.value.mappingTemplateId = mappingTemplateId.value || undefined;
  currentBot.value.mappingCoverageUpdatedAt = mappingCoverageUpdatedAt.value || undefined;
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state.config, null, 2));
}
function syncMappingTemplate(): void {
  const availableTemplates = mappingTemplates.value;
  const savedId = currentBot.value.mappingTemplateId;
  mappingTemplateId.value = availableTemplates.some(template => template.id === savedId) ? savedId || '' : availableTemplates[0]?.id || '';
  mappingCoverageUpdatedAt.value = currentBot.value.mappingCoverageUpdatedAt || '';
  expandedMappingTables.value = [];
}
function selectMappingTemplate(value: string): void {
  if (!mappingTemplates.value.some(template => template.id === value)) return;
  mappingTemplateId.value = value;
  pendingDeleteId.value = '';
  expandedMappingTables.value = [];
  persistConfig();
}
function refreshMappingCoverage(): void {
  const refreshedStats = refreshMappingTemplateCoverage(selectedMappingTemplate.value);
  const now = new Date();
  mappingCoverageUpdatedAt.value = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')} ${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
  persistConfig();
  void refreshedStats;
}
function toggleMappingTable(tableId: string): void {
  expandedMappingTables.value = expandedMappingTables.value.includes(tableId) ? expandedMappingTables.value.filter(id => id !== tableId) : [...expandedMappingTables.value, tableId];
}
function cloneMappingTemplate(template: AgentMappingTemplate): AgentMappingTemplate {
  return { ...template, tables: template.tables.map(table => ({ ...table, fields: table.fields.map(field => ({ ...field })) })) };
}
function newMappingTemplateId(): string { return `custom-${props.agentKey}-${Date.now()}`; }
function openNewMappingTemplate(): void {
  const copy = cloneMappingTemplate(selectedMappingTemplate.value);
  mappingEditorTemplate.value = { ...copy, id: newMappingTemplateId(), name: '', source: '', version: '', updatedAt: '', description: '' };
  mappingEditorIsNew.value = true;
  mappingEditorOpen.value = true;
}
function openEditMappingTemplate(): void {
  mappingEditorTemplate.value = cloneMappingTemplate(selectedMappingTemplate.value);
  mappingEditorIsNew.value = false;
  mappingEditorOpen.value = true;
}
function duplicateMappingTemplate(): void {
  const copy = cloneMappingTemplate(selectedMappingTemplate.value);
  mappingEditorTemplate.value = { ...copy, id: newMappingTemplateId(), name: `${copy.name}副本`, version: `${copy.version}.1`, updatedAt: '' };
  mappingEditorIsNew.value = true;
  mappingEditorOpen.value = true;
}
function closeMappingEditor(): void {
  mappingEditorOpen.value = false;
  mappingEditorTemplate.value = null;
}
function saveMappingEditor(template: AgentMappingTemplate): void {
  saveMappingTemplate(props.agentKey, template);
  mappingRevision.value += 1;
  mappingTemplateId.value = template.id;
  pendingDeleteId.value = '';
  closeMappingEditor();
  syncMappingTemplate();
  mappingTemplateId.value = template.id;
  expandedMappingTables.value = [];
  persistConfig();
}
function requestDeleteMappingTemplate(): void {
  if (isSystemMappingTemplate(props.agentKey, selectedMappingTemplate.value.id)) return;
  if (pendingDeleteId.value !== selectedMappingTemplate.value.id) {
    pendingDeleteId.value = selectedMappingTemplate.value.id;
    return;
  }
  const deletedId = selectedMappingTemplate.value.id;
  deleteMappingTemplate(props.agentKey, deletedId);
  pendingDeleteId.value = '';
  mappingRevision.value += 1;
  mappingTemplateId.value = mappingTemplates.value.find(template => template.id !== deletedId)?.id || '';
  syncMappingTemplate();
  persistConfig();
}
function resetSelectedMappingTemplate(): void {
  resetMappingTemplate(props.agentKey, selectedMappingTemplate.value.id);
  mappingRevision.value += 1;
  syncMappingTemplate();
  persistConfig();
}

watch(() => props.agentKey, key => { ensureBotConfig(key); syncMappingTemplate(); });
syncMappingTemplate();
</script>

<style>
.mapping-preview-section { min-width: 0; padding-bottom: 28px; }
.mapping-preview-section-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 18px; padding: 16px 0; border-bottom: 1px solid var(--line); }
.mapping-preview-section-head > div { display: grid; min-width: 0; gap: 5px; }
.mapping-preview-section-head span { color: var(--brand); font-family: var(--mono); font-size: 9px; letter-spacing: .12em; }
.mapping-preview-section-head h2 { margin: 0; font-family: var(--serif); font-size: 18px; }
.mapping-preview-section-head p { margin: 0; color: var(--ink-mute); font-size: 10px; line-height: 1.5; }
.mapping-preview-section-head > strong { color: var(--brand-deep); font-family: var(--mono); font-size: 10px; font-weight: 500; white-space: nowrap; }
.mapping-preview-section .mapping-workspace { padding-top: 16px; }
</style>
