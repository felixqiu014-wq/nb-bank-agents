<template>
  <section class="mapping-preview-section" aria-label="映射知识关系详情">
    <div class="mapping-preview-section-head"><div><span>映射知识库</span><h2>{{ sourceName || `${agentName}映射知识库` }}</h2><p>查看当前映射知识对应的字段关系和运行覆盖度。</p></div><strong>{{ mappingStats.coverage }}% 覆盖</strong></div>
    <div class="mapping-detail-content">
        <div class="mapping-summary-grid">
          <div :class="{ 'is-blocked': !mappingStats.canRun }"><strong>{{ mappingStats.requiredMappedFields }}/{{ mappingStats.requiredFields }}</strong><span>必选字段覆盖</span></div>
          <div><strong>{{ mappingStats.optionalMappedFields }}/{{ mappingStats.optionalFields }}</strong><span>可选字段覆盖</span></div>
          <div><strong>{{ mappingStats.mappedFields }}/{{ mappingStats.totalFields }}</strong><span>标准字段已映射</span></div>
          <div :class="{ 'is-blocked': !mappingStats.canRun }"><strong>{{ mappingStats.coverage }}%</strong><span>总映射覆盖度</span></div>
        </div>
        <div class="mapping-coverage" :class="{ 'is-blocked': !mappingStats.canRun }"><div><span>当前映射覆盖度</span><strong>{{ mappingStats.canRun ? '满足 Agent 最小运行要求' : `缺少 ${mappingStats.missingRequiredFields} 个必选字段` }}</strong></div><div class="mapping-coverage-track"><span :style="{ width: `${mappingStats.coverage}%` }"></span></div><div class="mapping-coverage-breakdown"><span>必选 {{ mappingStats.requiredMappedFields }}/{{ mappingStats.requiredFields }}</span><span>可选 {{ mappingStats.optionalMappedFields }}/{{ mappingStats.optionalFields }}</span><span>总计 {{ mappingStats.mappedFields }}/{{ mappingStats.totalFields }}</span></div></div>
        <div class="mapping-legend mapping-detail-legend"><span><i class="is-required">!</i>必选字段：缺失会影响 Agent 运行</span><span><i class="is-optional">!</i>可选字段：缺失不影响正常运行</span></div>
        <div class="mapping-table-list"><div v-for="table in selectedMappingTemplate.tables" :key="table.id" class="mapping-table"><button class="mapping-table-head" type="button" :aria-expanded="expandedMappingTables.includes(table.id)" @click="toggleMappingTable(table.id)"><span><strong>{{ table.label }}</strong><small>{{ table.id }}</small></span><span>必选 {{ table.fields.filter(field => field.requirement === 'required' && field.mapped).length }}/{{ table.fields.filter(field => field.requirement === 'required').length }} · 可选 {{ table.fields.filter(field => field.requirement === 'optional' && field.mapped).length }}/{{ table.fields.filter(field => field.requirement === 'optional').length }} <i :class="{ open: expandedMappingTables.includes(table.id) }" aria-hidden="true"></i></span></button><div v-if="expandedMappingTables.includes(table.id)" class="mapping-field-list"><div v-for="field in table.fields" :key="`${table.id}-${field.targetKey}`" class="mapping-field-row"><span class="mapping-field-label"><i :class="`is-${field.requirement}`">{{ field.requirement === 'required' ? '必选' : '可选' }}</i><span>{{ field.sourceLabel }}</span></span><b>→</b><code>{{ field.targetKey }}</code><em class="mapping-field-status" :class="{ mapped: field.mapped, 'is-required': !field.mapped && field.requirement === 'required', 'is-optional': !field.mapped && field.requirement === 'optional' }"><i v-if="!field.mapped">!</i>{{ field.mapped ? '前端已映射' : field.requirement === 'required' ? '必选字段缺失' : '可选字段未映射' }}</em></div></div></div></div>
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue';
import { allBotConfigs, loadConfig, normalizeBotConfig } from '../../bot/ai-config-data';
import { mappingTemplateStats, mappingTemplatesForAgent, type AgentMappingTemplate } from '../../domain/agent-mapping-config';
import '../../styles/ai-config.css';

const props = defineProps<{ agentKey: string; agentName: string; sourceName?: string }>();
const state = reactive({ config: loadConfig() });
const expandedMappingTables = ref<string[]>([]);
const emptyMappingTemplate: AgentMappingTemplate = { id: 'empty', name: '暂无映射模板', source: '', version: '', updatedAt: '', description: '', tables: [] };

function ensureBotConfig(agentKey: string): void {
  if (state.config.bots[agentKey]) return;
  const base = allBotConfigs[agentKey];
  if (!base) throw new Error(`找不到 Agent 配置：${agentKey}`);
  state.config.bots[agentKey] = { ...normalizeBotConfig(base), id: agentKey };
}
ensureBotConfig(props.agentKey);
const currentBot = computed(() => state.config.bots[props.agentKey]);
const mappingTemplates = computed(() => mappingTemplatesForAgent(props.agentKey));
const selectedMappingTemplate = computed(() => mappingTemplates.value.find(template => template.id === currentBot.value.mappingTemplateId) || mappingTemplates.value[0] || emptyMappingTemplate);
const mappingStats = computed(() => mappingTemplateStats(selectedMappingTemplate.value));

function toggleMappingTable(tableId: string): void {
  expandedMappingTables.value = expandedMappingTables.value.includes(tableId) ? expandedMappingTables.value.filter(id => id !== tableId) : [...expandedMappingTables.value, tableId];
}

watch(() => props.agentKey, key => { ensureBotConfig(key); expandedMappingTables.value = []; });
</script>

<style>
.mapping-preview-section { min-width: 0; padding-bottom: 28px; }
.mapping-preview-section-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 18px; padding: 16px 0; border-bottom: 1px solid var(--line); }
.mapping-preview-section-head > div { display: grid; min-width: 0; gap: 5px; }
.mapping-preview-section-head span { color: var(--brand); font-family: var(--mono); font-size: 9px; letter-spacing: .12em; }
.mapping-preview-section-head h2 { margin: 0; font-family: var(--serif); font-size: 18px; }
.mapping-preview-section-head p { margin: 0; color: var(--ink-mute); font-size: 10px; line-height: 1.5; }
.mapping-preview-section-head > strong { color: var(--brand-deep); font-family: var(--mono); font-size: 10px; font-weight: 500; white-space: nowrap; }
.mapping-detail-content { padding-top: 16px; }
.mapping-detail-legend { padding-top: 14px; }
</style>
