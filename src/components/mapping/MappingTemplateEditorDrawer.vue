<template>
  <div v-if="open" class="mapping-editor-layer" @click.self="close">
    <aside class="mapping-editor-drawer" role="dialog" aria-modal="true" aria-labelledby="mapping-editor-title">
      <header class="mapping-editor-head">
        <div>
          <span>数据映射模板管理</span>
          <h2 id="mapping-editor-title">{{ isNew ? '新增映射模板' : '编辑映射模板' }}</h2>
          <p>{{ agentName }} · {{ draft.name || '未命名模板' }}</p>
        </div>
        <button class="mapping-editor-close" type="button" aria-label="关闭编辑面板" @click="close">×</button>
      </header>

      <form class="mapping-editor-body" @submit.prevent="submit">
        <section class="mapping-editor-meta">
          <label class="mapping-editor-field">
            <span>模板名称</span>
            <input v-model.trim="draft.name" type="text" placeholder="例如：华东银行融资台账" />
          </label>
          <label class="mapping-editor-field">
            <span>来源文件或系统</span>
            <input v-model.trim="draft.source" type="text" placeholder="例如：华东银行导出文件" />
          </label>
          <label class="mapping-editor-field">
            <span>版本</span>
            <input v-model.trim="draft.version" type="text" placeholder="例如：2026.08" />
          </label>
          <label class="mapping-editor-field mapping-editor-field-wide">
            <span>模板说明</span>
            <textarea v-model.trim="draft.description" rows="2" placeholder="说明这份模板适用的文件范围" />
          </label>
        </section>

        <section class="mapping-editor-fields">
          <div class="mapping-editor-section-head">
            <div>
              <span>字段关系</span>
              <strong>{{ activeTable?.label || '请选择业务表' }}</strong>
            </div>
            <div class="mapping-editor-section-actions">
              <UiSelect :model-value="activeTableId" :options="tableOptions" :width="220" @update:model-value="activeTableId = $event" />
              <UiButton type="button" variant="secondary" @click="addField">添加字段</UiButton>
              <UiButton type="button" variant="secondary" :disabled="!activeTable?.fields.length" @click="requestClearFields">清空</UiButton>
            </div>
          </div>

          <div v-if="activeTable" class="mapping-editor-grid mapping-editor-grid-head" aria-hidden="true">
            <span>源文件字段名</span>
            <span>系统标准字段</span>
            <span>字段级别</span>
            <span>状态</span>
            <span />
          </div>
          <div v-if="activeTable" class="mapping-editor-field-list">
            <div v-for="(field, index) in activeTable.fields" :key="`${activeTable.id}-${index}`" class="mapping-editor-grid mapping-editor-field-row">
              <input v-model.trim="field.sourceLabel" type="text" aria-label="源文件字段名" placeholder="外部文件列名" />
              <UiSelect :model-value="field.targetKey" :options="targetOptions(field.targetKey)" :width="190" @update:model-value="field.targetKey = $event" />
              <UiSelect :model-value="field.requirement" :options="requirementOptions" :width="150" @update:model-value="setRequirement(field, $event)" />
              <button class="mapping-state-toggle" :class="{ mapped: field.mapped }" type="button" :aria-pressed="field.mapped" @click="field.mapped = !field.mapped">
                <i aria-hidden="true" />{{ field.mapped ? '已映射' : '待映射' }}
              </button>
              <button class="mapping-remove-field" type="button" aria-label="删除字段" title="删除字段" @click="requestRemoveField(index)">−</button>
            </div>
          </div>
          <div v-else class="mapping-editor-empty">当前模板没有可编辑的业务表。</div>
        </section>

        <p v-if="errorMessage" class="mapping-editor-error" role="alert">{{ errorMessage }}</p>
      </form>

      <div v-if="pendingDeleteIndex !== null || pendingClear" class="mapping-confirm-layer" @click.self="cancelRemoveField">
        <section class="mapping-confirm-dialog" role="alertdialog" aria-modal="true" aria-labelledby="mapping-confirm-title">
          <span>字段关系</span>
          <h3 id="mapping-confirm-title">{{ pendingClear ? '确认清空字段？' : '确认删除字段？' }}</h3>
          <p v-if="pendingClear">将清空“{{ activeTable?.label }}”下的全部 {{ activeTable?.fields.length || 0 }} 条字段关系。</p>
          <p v-else>将从当前模板中移除“{{ pendingDeleteField?.sourceLabel || '未命名字段' }}”的字段关系。</p>
          <div class="mapping-confirm-actions">
            <UiButton type="button" @click="cancelRemoveField">取消</UiButton>
            <UiButton type="button" variant="primary" @click="confirmRemoveField">{{ pendingClear ? '确认清空' : '确认删除' }}</UiButton>
          </div>
        </section>
      </div>

      <footer class="mapping-editor-foot">
        <UiButton @click="close">取消</UiButton>
        <UiButton variant="primary" :disabled="saving" @click="submit">{{ saving ? '保存中' : '保存模板' }}</UiButton>
      </footer>
    </aside>
  </div>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import UiButton from '../ui/UiButton.vue';
import UiSelect from '../ui/UiSelect.vue';
import type { AgentMappingTemplate } from '../../domain/agent-mapping-config';

const props = defineProps<{
  open: boolean;
  agentName: string;
  template: AgentMappingTemplate | null;
  isNew: boolean;
}>();

const emit = defineEmits<{
  close: [];
  save: [template: AgentMappingTemplate];
}>();

const draft = ref<AgentMappingTemplate>(emptyTemplate());
const activeTableId = ref('');
const errorMessage = ref('');
const saving = ref(false);
const pendingDeleteIndex = ref<number | null>(null);
const pendingClear = ref(false);
const requirementOptions = [
  { value: 'required', label: '必选字段' },
  { value: 'optional', label: '可选字段' }
];

const tableOptions = computed(() => draft.value.tables.map(table => ({ value: table.id, label: table.label })));
const activeTable = computed(() => draft.value.tables.find(table => table.id === activeTableId.value) || null);
const allFields = computed(() => draft.value.tables.flatMap(table => table.fields));
const pendingDeleteField = computed(() => pendingDeleteIndex.value === null ? null : activeTable.value?.fields[pendingDeleteIndex.value] || null);

watch(() => [props.open, props.template], () => {
  if (!props.open) return;
  draft.value = cloneTemplate(props.template || emptyTemplate());
  activeTableId.value = draft.value.tables[0]?.id || '';
  errorMessage.value = '';
  saving.value = false;
  pendingDeleteIndex.value = null;
  pendingClear.value = false;
}, { immediate: true });

function emptyTemplate(): AgentMappingTemplate {
  return {
    id: '',
    name: '',
    source: '',
    version: '',
    updatedAt: '',
    description: '',
    tables: []
  };
}

function cloneTemplate(template: AgentMappingTemplate): AgentMappingTemplate {
  return {
    ...template,
    tables: template.tables.map(table => ({
      ...table,
      fields: table.fields.map(field => ({ ...field }))
    }))
  };
}

function targetOptions(currentKey: string): Array<{ value: string; label: string }> {
  const options = [{ value: '', label: '请选择标准字段' }, ...allFields.value
    .filter(field => field.targetKey)
    .map(field => ({ value: field.targetKey, label: `${field.sourceLabel} · ${field.targetKey}` }))
    .filter((option, index, list) => list.findIndex(item => item.value === option.value) === index)];
  if (currentKey && !options.some(option => option.value === currentKey)) options.push({ value: currentKey, label: currentKey });
  return options;
}

function addField(): void {
  if (!activeTable.value) return;
  activeTable.value.fields.unshift({ sourceLabel: '', targetKey: '', mapped: false, requirement: 'optional' });
}

function requestRemoveField(index: number): void {
  if (!activeTable.value?.fields[index]) return;
  pendingClear.value = false;
  pendingDeleteIndex.value = index;
}

function requestClearFields(): void {
  if (!activeTable.value?.fields.length) return;
  pendingDeleteIndex.value = null;
  pendingClear.value = true;
}

function cancelRemoveField(): void {
  pendingDeleteIndex.value = null;
  pendingClear.value = false;
}

function confirmRemoveField(): void {
  if (!activeTable.value) return;
  if (pendingClear.value) {
    activeTable.value.fields.splice(0, activeTable.value.fields.length);
    cancelRemoveField();
    return;
  }
  if (pendingDeleteIndex.value === null || !activeTable.value.fields[pendingDeleteIndex.value]) return;
  activeTable.value.fields.splice(pendingDeleteIndex.value, 1);
  cancelRemoveField();
}

function setRequirement(field: { requirement: 'required' | 'optional' }, value: string): void {
  field.requirement = value === 'required' ? 'required' : 'optional';
}

function close(): void {
  if (!saving.value) emit('close');
}

function validate(): boolean {
  if (!draft.value.name.trim()) { errorMessage.value = '请填写模板名称。'; return false; }
  if (!draft.value.source.trim()) { errorMessage.value = '请填写来源文件或系统。'; return false; }
  if (!draft.value.version.trim()) { errorMessage.value = '请填写模板版本。'; return false; }
  if (!draft.value.tables.length) { errorMessage.value = '模板至少需要一张业务表。'; return false; }
  const invalid = draft.value.tables.flatMap(table => table.fields.map((field, index) => ({ table, field, index })))
    .find(item => !item.field.sourceLabel.trim() || !item.field.targetKey.trim());
  if (invalid) { errorMessage.value = `${invalid.table.label}的第 ${invalid.index + 1} 个字段还未填写完整。`; return false; }
  return true;
}

function submit(): void {
  if (saving.value || !validate()) return;
  saving.value = true;
  emit('save', cloneTemplate(draft.value));
}
</script>

<style scoped>
.mapping-editor-layer { position: fixed; inset: 0; z-index: var(--z-modal); display: flex; justify-content: flex-end; background: rgba(42, 36, 28, .26); }
.mapping-editor-drawer { position: relative; display: flex; flex-direction: column; width: min(1040px, 100vw); height: 100%; overflow: hidden; background: var(--paper-1); box-shadow: var(--elev-3); }
.mapping-editor-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 18px; padding: 24px 26px 18px; border-bottom: 1px solid var(--line); background: var(--paper-2); }
.mapping-editor-head > div { display: grid; gap: 6px; min-width: 0; }
.mapping-editor-head span, .mapping-editor-section-head span { color: var(--brand); font-family: var(--mono); font-size: 9px; letter-spacing: .12em; }
.mapping-editor-head h2 { margin: 0; font-family: var(--serif); font-size: 21px; }
.mapping-editor-head p { margin: 0; overflow: hidden; color: var(--ink-mute); font-size: 10px; text-overflow: ellipsis; white-space: nowrap; }
.mapping-editor-close { width: 34px; height: 34px; border: 1px solid var(--line); border-radius: var(--r-ctrl); background: var(--paper-1); color: var(--ink-mute); font-size: 20px; line-height: 1; cursor: pointer; }
.mapping-editor-body { display: flex; flex: 1; flex-direction: column; gap: 22px; min-height: 0; padding: 22px 26px 26px; overflow: hidden; }
.mapping-editor-meta { display: grid; grid-template-columns: minmax(0, 1.3fr) minmax(0, 1.3fr) 140px; gap: 12px; }
.mapping-editor-field { display: grid; gap: 7px; min-width: 0; color: var(--ink-mute); font-size: 10px; }
.mapping-editor-field-wide { grid-column: 1 / -1; }
.mapping-editor-field input, .mapping-editor-field textarea { box-sizing: border-box; width: 100%; border: 1px solid var(--line); border-radius: var(--r-ctrl); background: var(--paper); color: var(--ink); outline: none; font: inherit; font-size: 12px; }
.mapping-editor-field input { height: var(--ctrl-h-md); padding: 0 11px; }
.mapping-editor-field textarea { min-height: 68px; padding: 10px 11px; resize: vertical; line-height: 1.55; }
.mapping-editor-field input:focus, .mapping-editor-field textarea:focus { border-color: var(--brand); box-shadow: 0 0 0 3px var(--brand-faint); }
.mapping-editor-fields { display: flex; flex: 1; flex-direction: column; gap: 12px; min-width: 0; min-height: 0; }
.mapping-editor-section-head { display: flex; align-items: flex-end; justify-content: space-between; gap: 14px; }
.mapping-editor-section-head > div { display: grid; gap: 5px; min-width: 0; }
.mapping-editor-section-head strong { font-size: 13px; }
.mapping-editor-section-head > .mapping-editor-section-actions { display: flex; align-items: center; gap: 8px; min-width: 0; }
.mapping-editor-grid { display: grid; grid-template-columns: minmax(190px, 1.25fr) minmax(230px, 1.5fr) 150px 96px 34px; align-items: center; gap: 10px; min-width: 0; }
.mapping-editor-grid-head { padding: 0 10px; color: var(--ink-mute); font-family: var(--mono); font-size: 9px; }
.mapping-editor-field-list { display: grid; flex: 1; gap: 7px; min-height: 0; align-content: start; overflow: auto; padding-right: 4px; }
.mapping-editor-field-row { padding: 7px 8px; border: 1px solid var(--line); background: var(--paper); }
.mapping-editor-field-row > input { box-sizing: border-box; width: 100%; height: var(--ctrl-h-sm); min-width: 0; padding: 0 8px; border: 1px solid var(--line); border-radius: var(--r-ctrl); background: var(--paper-1); color: var(--ink); outline: none; font: inherit; font-size: 11px; }
.mapping-editor-field-row > input:focus { border-color: var(--brand); box-shadow: 0 0 0 3px var(--brand-faint); }
.mapping-editor-drawer :deep(.ui-select-trigger > span:first-child) { min-width: 0; overflow: hidden; text-overflow: ellipsis; }
.mapping-editor-drawer :deep(.ui-select-menu) { overflow-x: hidden; }
.mapping-editor-drawer :deep(.ui-select-option > span:first-child) { min-width: 0; overflow: hidden; text-overflow: ellipsis; }
.mapping-state-toggle { display: inline-flex; align-items: center; justify-content: center; gap: 5px; height: var(--ctrl-h-sm); padding: 0 7px; border: 1px solid var(--line); border-radius: var(--r-ctrl); background: transparent; color: var(--risk); font: inherit; font-size: 10px; cursor: pointer; white-space: nowrap; }
.mapping-state-toggle i { width: 7px; height: 7px; border-radius: 50%; background: currentColor; }
.mapping-state-toggle.mapped { border-color: rgba(35, 126, 88, .32); background: rgba(35, 126, 88, .07); color: var(--up); }
.mapping-remove-field { width: 30px; height: 30px; border: 1px solid transparent; border-radius: var(--r-ctrl); background: transparent; color: var(--ink-mute); font-size: 18px; line-height: 1; cursor: pointer; }
.mapping-remove-field:hover { border-color: var(--risk); color: var(--risk); }
.mapping-editor-empty { padding: 28px 12px; border: 1px dashed var(--line-strong); color: var(--ink-mute); font-size: 11px; text-align: center; }
.mapping-editor-error { margin: 0; color: var(--risk); font-size: 10px; }
.mapping-confirm-layer { position: absolute; inset: 0; z-index: 2; display: grid; place-items: center; padding: 24px; background: rgba(42, 36, 28, .24); }
.mapping-confirm-dialog { width: min(420px, 100%); padding: 22px; border: 1px solid var(--line); border-radius: var(--r-card); background: var(--paper-1); box-shadow: var(--elev-3); }
.mapping-confirm-dialog > span { color: var(--brand); font-family: var(--mono); font-size: 9px; letter-spacing: .12em; }
.mapping-confirm-dialog h3 { margin: 8px 0 0; font-family: var(--serif); font-size: 18px; }
.mapping-confirm-dialog p { margin: 10px 0 0; color: var(--ink-mute); font-size: 11px; line-height: 1.6; }
.mapping-confirm-actions { display: flex; justify-content: flex-end; gap: 8px; margin-top: 20px; }
.mapping-editor-foot { display: flex; justify-content: flex-end; gap: 8px; margin-top: auto; padding: 16px 26px 24px; border-top: 1px solid var(--line); }
@media (max-width: 900px) { .mapping-editor-grid { grid-template-columns: minmax(150px, 1.25fr) minmax(210px, 1.45fr) 150px 96px 32px; gap: 8px; } }
@media (max-width: 680px) { .mapping-editor-meta { grid-template-columns: 1fr 1fr; } .mapping-editor-meta .mapping-editor-field:nth-child(3) { grid-column: 1 / -1; } .mapping-editor-grid { grid-template-columns: minmax(150px, 1fr) minmax(88px, auto); gap: 8px; } }
@media (max-width: 560px) { .mapping-editor-head, .mapping-editor-body, .mapping-editor-foot { padding-inline: 18px; } .mapping-editor-meta { grid-template-columns: 1fr; } .mapping-editor-meta .mapping-editor-field:nth-child(3), .mapping-editor-field-wide { grid-column: auto; } .mapping-editor-section-head { align-items: stretch; flex-direction: column; } .mapping-editor-section-actions { width: 100%; } .mapping-editor-section-actions .ui-select { flex: 1; width: auto; } .mapping-editor-grid-head { display: none; } .mapping-editor-field-row { grid-template-columns: 1fr 1fr; } .mapping-editor-field-row > input, .mapping-editor-field-row .ui-select:first-of-type { grid-column: 1 / -1; } .mapping-state-toggle { justify-self: start; } }
@media (prefers-reduced-motion: reduce) { .mapping-state-toggle, .mapping-remove-field { transition: none; } }
</style>
