<template>
  <section class="mapping-preview-section" aria-label="映射知识关系详情">
    <div class="mapping-preview-section-head"><div><span>映射知识库</span><h2>{{ sourceName || `${agentName}映射知识库` }}</h2><p>查看当前映射知识对应的字段关系和运行覆盖度。</p></div><div class="mapping-preview-head-actions"><template v-if="isEditing"><UiButton @click="cancelEditing">取消</UiButton><UiButton variant="primary" @click="saveEditing">保存映射</UiButton></template><UiButton v-else variant="secondary" @click="startEditing">编辑映射</UiButton></div></div>
    <p v-if="editError" class="mapping-edit-error" role="alert">{{ editError }}</p>
    <div class="mapping-detail-content">
        <div class="mapping-summary-grid">
          <div :class="{ 'is-blocked': !mappingStats.canRun }"><strong>{{ mappingStats.requiredMappedFields }}/{{ mappingStats.requiredFields }}</strong><span>必选字段覆盖</span></div>
          <div><strong>{{ mappingStats.optionalMappedFields }}/{{ mappingStats.optionalFields }}</strong><span>可选字段覆盖</span></div>
          <div><strong>{{ mappingStats.mappedFields }}/{{ mappingStats.totalFields }}</strong><span>标准字段已映射</span></div>
          <div :class="{ 'is-blocked': !mappingStats.canRun }"><strong>{{ mappingStats.coverage }}%</strong><span>总映射覆盖度</span></div>
        </div>
        <div class="mapping-coverage" :class="{ 'is-blocked': !mappingStats.canRun }"><div><span>当前映射覆盖度</span><strong>{{ mappingStats.canRun ? '满足 Agent 最小运行要求' : `缺少 ${mappingStats.missingRequiredFields} 个必选字段` }}</strong></div><div class="mapping-coverage-track"><span :style="{ width: `${mappingStats.coverage}%` }"></span></div><div class="mapping-coverage-breakdown"><span>必选 {{ mappingStats.requiredMappedFields }}/{{ mappingStats.requiredFields }}</span><span>可选 {{ mappingStats.optionalMappedFields }}/{{ mappingStats.optionalFields }}</span><span>总计 {{ mappingStats.mappedFields }}/{{ mappingStats.totalFields }}</span></div></div>
        <div class="mapping-legend mapping-detail-legend"><span><i class="is-required">!</i>必选字段：缺失会影响 Agent 运行</span><span><i class="is-optional">!</i>可选字段：缺失不影响正常运行</span></div>
        <div class="mapping-table-list"><div v-for="table in activeMappingTemplate.tables" :key="table.id" class="mapping-table"><div v-if="isEditing" class="mapping-table-head mapping-table-head-editing"><button class="mapping-table-toggle" type="button" :aria-expanded="expandedMappingTables.includes(table.id)" @click="toggleMappingTable(table.id)"><span><strong>{{ table.label }}</strong><small>{{ table.id }}</small></span><span>必选 {{ table.fields.filter(field => field.requirement === 'required' && field.mapped).length }}/{{ table.fields.filter(field => field.requirement === 'required').length }} · 可选 {{ table.fields.filter(field => field.requirement === 'optional' && field.mapped).length }}/{{ table.fields.filter(field => field.requirement === 'optional').length }} <i :class="{ open: expandedMappingTables.includes(table.id) }" aria-hidden="true"></i></span></button><UiButton size="sm" variant="secondary" @click="addField(table.id)">添加字段</UiButton></div><button v-else class="mapping-table-head" type="button" :aria-expanded="expandedMappingTables.includes(table.id)" @click="toggleMappingTable(table.id)"><span><strong>{{ table.label }}</strong><small>{{ table.id }}</small></span><span>必选 {{ table.fields.filter(field => field.requirement === 'required' && field.mapped).length }}/{{ table.fields.filter(field => field.requirement === 'required').length }} · 可选 {{ table.fields.filter(field => field.requirement === 'optional' && field.mapped).length }}/{{ table.fields.filter(field => field.requirement === 'optional').length }} <i :class="{ open: expandedMappingTables.includes(table.id) }" aria-hidden="true"></i></span></button><div v-if="expandedMappingTables.includes(table.id)" class="mapping-field-list" :class="{ 'is-editing': isEditing }"><div v-if="isEditing" class="mapping-field-row mapping-field-row-head" aria-hidden="true"><span>源文件字段名</span><span>系统标准字段</span><span>字段级别</span><span>状态</span><span></span></div><div v-for="(field, index) in table.fields" :key="`${table.id}-${index}`" class="mapping-field-row" :class="{ 'is-editing': isEditing }"><template v-if="isEditing"><input v-model.trim="field.sourceLabel" type="text" aria-label="源文件字段名" placeholder="外部文件列名" /><UiSelect :model-value="field.targetKey" :options="targetOptions(field.targetKey)" :width="220" @update:model-value="field.targetKey = $event" /><UiSelect :model-value="field.requirement" :options="requirementOptions" :width="132" @update:model-value="setRequirement(field, $event)" /><button class="mapping-state-toggle" :class="{ mapped: field.mapped }" type="button" :aria-pressed="field.mapped" @click="field.mapped = !field.mapped"><i aria-hidden="true" />{{ field.mapped ? '已映射' : '待映射' }}</button><button class="mapping-remove-field" type="button" aria-label="删除字段" title="删除字段" @click="removeField(table.id, index)">−</button></template><template v-else><span class="mapping-field-label"><i :class="`is-${field.requirement}`">{{ field.requirement === 'required' ? '必选' : '可选' }}</i><span>{{ field.sourceLabel }}</span></span><b>→</b><code>{{ field.targetKey }}</code><em class="mapping-field-status" :class="{ mapped: field.mapped, 'is-required': !field.mapped && field.requirement === 'required', 'is-optional': !field.mapped && field.requirement === 'optional' }"><i v-if="!field.mapped">!</i>{{ field.mapped ? '前端已映射' : field.requirement === 'required' ? '必选字段缺失' : '可选字段未映射' }}</em></template></div></div></div></div>
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue';
import { allBotConfigs, loadConfig, normalizeBotConfig } from '../../bot/ai-config-data';
import { mappingTemplateStats, mappingTemplatesForAgent, saveMappingTemplate, type AgentMappingField, type AgentMappingTemplate } from '../../domain/agent-mapping-config';
import UiButton from '../ui/UiButton.vue';
import UiSelect from '../ui/UiSelect.vue';
import { metadataRegistry } from '../../services/metadata/metadata-registry';
import '../../styles/ai-config.css';

const props = defineProps<{ agentKey: string; agentName: string; sourceName?: string }>();
const state = reactive({ config: loadConfig() });
const expandedMappingTables = ref<string[]>([]);
const mappingRevision = ref(0);
const isEditing = ref(false);
const editingTemplate = ref<AgentMappingTemplate | null>(null);
const editError = ref('');
const emptyMappingTemplate: AgentMappingTemplate = { id: 'empty', name: '暂无映射模板', source: '', version: '', updatedAt: '', description: '', tables: [] };
const requirementOptions = [{ value: 'required', label: '必选字段' }, { value: 'optional', label: '可选字段' }];

function ensureBotConfig(agentKey: string): void {
  if (state.config.bots[agentKey]) return;
  const base = allBotConfigs[agentKey];
  if (!base) throw new Error(`找不到 Agent 配置：${agentKey}`);
  state.config.bots[agentKey] = { ...normalizeBotConfig(base), id: agentKey };
}
ensureBotConfig(props.agentKey);
const currentBot = computed(() => state.config.bots[props.agentKey]);
const mappingTemplates = computed(() => { void mappingRevision.value; return mappingTemplatesForAgent(props.agentKey); });
const selectedMappingTemplate = computed(() => mappingTemplates.value.find(template => template.id === currentBot.value.mappingTemplateId) || mappingTemplates.value[0] || emptyMappingTemplate);
const activeMappingTemplate = computed(() => editingTemplate.value || selectedMappingTemplate.value);
const mappingStats = computed(() => mappingTemplateStats(activeMappingTemplate.value));

function toggleMappingTable(tableId: string): void {
  expandedMappingTables.value = expandedMappingTables.value.includes(tableId) ? expandedMappingTables.value.filter(id => id !== tableId) : [...expandedMappingTables.value, tableId];
}

function cloneTemplate(template: AgentMappingTemplate): AgentMappingTemplate {
  return { ...template, tables: template.tables.map(table => ({ ...table, fields: table.fields.map(field => ({ ...field })) })) };
}

function startEditing(): void {
  editingTemplate.value = cloneTemplate(selectedMappingTemplate.value);
  isEditing.value = true;
  editError.value = '';
  expandedMappingTables.value = editingTemplate.value.tables.map(table => table.id);
}

function cancelEditing(): void {
  isEditing.value = false;
  editingTemplate.value = null;
  editError.value = '';
}

function addField(tableId: string): void {
  const table = editingTemplate.value?.tables.find(item => item.id === tableId);
  if (!table) return;
  table.fields.unshift({ sourceLabel: '', targetKey: '', mapped: false, requirement: 'optional' });
  if (!expandedMappingTables.value.includes(tableId)) expandedMappingTables.value.push(tableId);
}

function removeField(tableId: string, index: number): void {
  editingTemplate.value?.tables.find(item => item.id === tableId)?.fields.splice(index, 1);
}

function setRequirement(field: AgentMappingField, value: string): void {
  field.requirement = value === 'required' ? 'required' : 'optional';
}

function targetOptions(currentKey: string): Array<{ value: string; label: string }> {
  const currentAgent = metadataRegistry.get(props.agentKey);
  if (!currentAgent) throw new Error(`找不到 Agent 元数据：${props.agentKey}`);
  const fields = currentAgent.tables.flatMap(table => table.fields);
  const options = [{ value: '', label: '请选择标准字段' }, ...fields
    .filter(field => field.key)
    .map(field => ({ value: field.key, label: `${field.label} · ${field.key}` }))
    .filter((option, index, list) => list.findIndex(item => item.value === option.value) === index)];
  if (currentKey && !options.some(option => option.value === currentKey)) options.push({ value: currentKey, label: currentKey });
  return options;
}

function saveEditing(): void {
  if (!editingTemplate.value) return;
  const invalid = editingTemplate.value.tables.flatMap(table => table.fields.map((field, index) => ({ table, field, index })))
    .find(item => !item.field.sourceLabel.trim() || !item.field.targetKey.trim());
  if (invalid) {
    editError.value = `${invalid.table.label}的第 ${invalid.index + 1} 个字段还未填写完整。`;
    return;
  }
  saveMappingTemplate(props.agentKey, editingTemplate.value);
  mappingRevision.value += 1;
  cancelEditing();
}

watch(() => props.agentKey, key => { ensureBotConfig(key); expandedMappingTables.value = []; cancelEditing(); });
</script>

<style>
.mapping-preview-section { min-width: 0; padding-bottom: 28px; }
.mapping-preview-section-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 18px; padding: 16px 0; border-bottom: 1px solid var(--line); }
.mapping-preview-section-head > div:first-child { display: grid; min-width: 0; gap: 5px; }
.mapping-preview-section-head span { color: var(--brand); font-family: var(--mono); font-size: 9px; letter-spacing: .12em; }
.mapping-preview-section-head h2 { margin: 0; font-family: var(--serif); font-size: 18px; }
.mapping-preview-section-head p { margin: 0; color: var(--ink-mute); font-size: 10px; line-height: 1.5; }
.mapping-preview-head-actions { display: flex; align-items: center; align-self: flex-end; gap: 10px; min-width: max-content; margin-bottom: -8px; white-space: nowrap; }
.mapping-edit-error { margin: 12px 0 0; color: var(--risk); font-size: 11px; }
.mapping-detail-content { padding-top: 16px; }
.mapping-detail-legend { padding-top: 14px; }
.mapping-table-head-editing { display: flex; align-items: center; justify-content: space-between; gap: 14px; padding: 10px 14px; }
.mapping-table-toggle { display: flex; flex: 1; align-items: center; justify-content: space-between; min-width: 0; padding: 0; border: 0; background: transparent; color: inherit; font: inherit; text-align: left; cursor: pointer; }
.mapping-table-toggle > span:first-child { display: grid; min-width: 0; gap: 3px; }
.mapping-table-toggle > span:first-child strong { overflow: hidden; font-size: 11px; text-overflow: ellipsis; white-space: nowrap; }
.mapping-table-toggle > span:first-child small { color: var(--ink-mute); font-family: var(--mono); font-size: 9px; }
.mapping-table-toggle > span:last-child { display: flex; align-items: center; gap: 8px; flex: 0 0 auto; color: var(--ink-mute); font-family: var(--mono); font-size: 9px; font-variant-numeric: tabular-nums; white-space: nowrap; }
.mapping-table-toggle > span:last-child > i { position: relative; display: inline-block; width: 14px; height: 14px; flex: 0 0 14px; color: var(--brand-deep); font-style: normal; transform: rotate(0deg); transform-origin: 50% 50%; transition: transform .18s var(--expo); }
.mapping-table-toggle > span:last-child > i::before, .mapping-table-toggle > span:last-child > i::after { content: ''; position: absolute; top: 6px; width: 6px; height: 1.5px; border-radius: 1px; background: currentColor; transform-origin: 50% 50%; }
.mapping-table-toggle > span:last-child > i::before { left: 1.5px; transform: rotate(45deg); }
.mapping-table-toggle > span:last-child > i::after { right: 1.5px; transform: rotate(-45deg); }
.mapping-table-toggle > span:last-child > i.open { transform: rotate(180deg); }
.mapping-field-list.is-editing { gap: 6px; padding: 10px; background: var(--paper-2); }
.mapping-field-row.is-editing { display: grid; grid-template-columns: minmax(150px, 1.1fr) minmax(180px, 1.35fr) 150px 108px 30px; align-items: center; column-gap: 12px; row-gap: 8px; padding: 6px 8px; border: 1px solid var(--line); background: var(--paper-1); }
.mapping-field-row-head { display: grid; grid-template-columns: minmax(150px, 1.1fr) minmax(180px, 1.35fr) 150px 108px 30px; column-gap: 12px; padding: 0 8px 2px; color: var(--ink-mute); font-family: var(--mono); font-size: 9px; }
.mapping-field-row.is-editing > input { box-sizing: border-box; width: 100%; height: var(--ctrl-h-sm); min-width: 0; padding: 0 8px; border: 1px solid var(--line); border-radius: var(--r-ctrl); background: var(--paper); color: var(--ink); outline: none; font: inherit; font-size: 11px; }
.mapping-field-row.is-editing > input:focus { border-color: var(--brand); box-shadow: 0 0 0 3px var(--brand-faint); }
.mapping-field-row.is-editing .ui-select-trigger > span:first-child { min-width: 0; overflow: hidden; text-overflow: ellipsis; }
.mapping-state-toggle { display: inline-flex; align-items: center; justify-content: center; gap: 5px; height: var(--ctrl-h-sm); padding: 0 7px; border: 1px solid var(--line); border-radius: var(--r-ctrl); background: transparent; color: var(--risk); font: inherit; font-size: 10px; cursor: pointer; white-space: nowrap; }
.mapping-state-toggle i { width: 7px; height: 7px; border-radius: 50%; background: currentColor; }
.mapping-state-toggle.mapped { border-color: rgba(35, 126, 88, .32); background: rgba(35, 126, 88, .07); color: var(--up); }
.mapping-remove-field { width: 30px; height: 30px; border: 1px solid transparent; border-radius: var(--r-ctrl); background: transparent; color: var(--ink-mute); font-size: 18px; line-height: 1; cursor: pointer; }
.mapping-remove-field:hover { border-color: var(--risk); color: var(--risk); }
@media (max-width: 980px) { .mapping-field-row.is-editing, .mapping-field-row-head { grid-template-columns: minmax(130px, 1fr) minmax(160px, 1.2fr) 150px 96px 30px; gap: 8px; } }
</style>
