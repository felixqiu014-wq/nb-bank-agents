<template>
  <div class="entity-filter" :class="`is-${placement}`">
    <button
      class="ef-trigger"
      type="button"
      :aria-expanded="open"
      aria-haspopup="listbox"
      @click="toggle"
    >
      <span class="ef-label">{{ label }}</span>
      <span class="ef-value">{{ displayText }}</span>
      <span class="ef-caret" aria-hidden="true">▾</span>
    </button>

    <Transition name="ef-pop">
      <div v-if="open" class="ef-pop" role="listbox" :aria-multiselectable="multiple">
        <div class="ef-pop-head">
          <label class="ef-all" @click="toggleAll">
            <input type="checkbox" :checked="isAll" :indeterminate="!isAll && draft.length > 0" />
            <span>全部{{ entityLabel }}</span>
          </label>
          <button class="ef-clear" type="button" @click="clear">清空</button>
        </div>
        <ul class="ef-list">
          <li v-for="entity in entities" :key="entity.id">
            <label class="ef-option" @click.prevent="toggleEntity(entity.id)">
              <input type="checkbox" :checked="draft.includes(entity.id)" />
              <span>{{ entity.name }}</span>
            </label>
          </li>
        </ul>
        <div class="ef-pop-foot">
          <button class="ghost-btn" type="button" @click="open = false">取消</button>
          <button class="primary-btn" type="button" @click="apply">确定</button>
        </div>
      </div>
    </Transition>
  </div>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue';

/**
 * 主体筛选下拉组件（F-01 / B-01）
 * - 支持单选 / 多选 / 全选，默认全选
 * - placement: 'top'（票据置顶） | 'right'（融资右侧）
 * - 真正 v-model 契约：确定后 emit('update:modelValue', ids)（页面 v-model 同步）；
 *   同时保留 emit('change', ids) 兼容旧接入（页面联动 store 过滤 / toast）。
 * - 空数组语义 = 全部主体（页面契约），defaultSelectAll 决定外部未给值时组件内的默认勾选。
 */
export interface EntityItem {
  id: string;
  name: string;
}

const props = withDefaults(defineProps<{
  label?: string;
  entityLabel?: string;
  entities: EntityItem[];
  modelValue?: string[];
  multiple?: boolean;
  defaultSelectAll?: boolean;
  placement?: 'top' | 'right';
}>(), {
  label: '主体筛选',
  entityLabel: '主体',
  entities: () => [],
  modelValue: () => [],
  multiple: true,
  defaultSelectAll: true,
  placement: 'right'
});

const emit = defineEmits<{
  change: [ids: string[]];
  'update:modelValue': [ids: string[]];
}>();

const open = ref(false);
/** 面板内暂存选择，点「确定」才提交，避免误触。 */
const draft = ref<string[]>(props.modelValue.length ? [...props.modelValue] : (props.defaultSelectAll ? allIds() : []));

function allIds(): string[] {
  return props.entities.map(entity => entity.id);
}

function syncDraft(): void {
  draft.value = props.modelValue.length ? [...props.modelValue] : (props.defaultSelectAll ? allIds() : []);
}

/* 外部 props 同步：页面（store 过滤 / 重置）修改 modelValue 时，面板内暂存随之更新。 */
watch(() => props.modelValue, ids => {
  draft.value = ids.length ? [...ids] : (props.defaultSelectAll ? allIds() : []);
});

const isAll = computed(() => draft.value.length === props.entities.length);
const displayText = computed(() => {
  if (!props.entities.length) return '暂无主体';
  if (draft.value.length === props.entities.length) return `全部${props.entityLabel}（${props.entities.length}）`;
  if (draft.value.length === 0) return `未选择${props.entityLabel}`;
  const names = props.entities
    .filter(entity => draft.value.includes(entity.id))
    .map(entity => entity.name);
  return names.length <= 2 ? names.join('、') : `${names.slice(0, 2).join('、')} 等 ${names.length} 个`;
});

function toggle(): void {
  syncDraft();
  open.value = !open.value;
}

function toggleAll(): void {
  draft.value = isAll.value ? [] : allIds();
}

function toggleEntity(id: string): void {
  if (!props.multiple) {
    draft.value = [id];
    return;
  }
  draft.value = draft.value.includes(id)
    ? draft.value.filter(item => item !== id)
    : [...draft.value, id];
}

function clear(): void {
  draft.value = [];
}

function apply(): void {
  open.value = false;
  emit('update:modelValue', draft.value);
  emit('change', draft.value);
}
</script>

<style scoped>
.entity-filter { position: relative; display: inline-flex; }
.ef-trigger {
  display: inline-flex; align-items: center; gap: 8px;
  height: 34px; padding: 0 12px;
  border: 1px solid var(--line); border-radius: var(--r-ctrl);
  background: var(--surface-panel, var(--paper-1)); color: var(--ink);
  font-size: 12px; cursor: pointer;
  transition: border-color .25s var(--expo), box-shadow .25s var(--expo);
}
.ef-trigger:hover,
.ef-trigger[aria-expanded="true"] { border-color: var(--accent-primary, var(--brand)); }
.ef-trigger[aria-expanded="true"] { box-shadow: var(--focus-ring, 0 0 0 3px var(--brand-faint)); }
.ef-label { color: var(--ink-mute); font-size: 11px; }
.ef-value { font-weight: 600; color: var(--ink-2); }
.ef-caret { color: var(--ink-mute); font-size: 10px; transition: transform .25s var(--expo); }
.ef-trigger[aria-expanded="true"] .ef-caret { transform: rotate(180deg); }

.ef-pop {
  position: absolute; top: calc(100% + 6px); right: 0; z-index: var(--z-popover, 1200);
  width: 260px; max-height: 320px;
  display: flex; flex-direction: column;
  background: var(--glass-bg-strong); backdrop-filter: var(--glass-blur);
  border: 1px solid var(--line); border-radius: 4px;
  box-shadow: 0 16px 40px -12px rgba(42, 36, 28, .24);
}
.ef-pop-head {
  display: flex; align-items: center; justify-content: space-between;
  padding: 10px 12px 8px; border-bottom: 1px solid var(--line);
}
.ef-all { display: inline-flex; align-items: center; gap: 7px; font-size: 12px; color: var(--ink-2); cursor: pointer; }
.ef-all input, .ef-option input { accent-color: var(--brand); }
.ef-clear { border: 0; background: transparent; color: var(--ink-mute); font-size: 11px; cursor: pointer; }
.ef-clear:hover { color: var(--brand); }
.ef-list { overflow-y: auto; padding: 6px; flex: 1; }
.ef-option {
  display: flex; align-items: center; gap: 8px;
  padding: 7px 8px; border-radius: 3px; font-size: 12px; color: var(--ink-2);
  cursor: pointer; transition: background .2s ease;
}
.ef-option:hover { background: var(--brand-faint); }
.ef-pop-foot {
  display: flex; justify-content: flex-end; gap: 8px;
  padding: 10px 12px; border-top: 1px solid var(--line);
}

.ef-pop-enter-active, .ef-pop-leave-active { transition: opacity .2s var(--expo), transform .2s var(--expo); }
.ef-pop-enter-from, .ef-pop-leave-to { opacity: 0; transform: translateY(-6px); }

/* 置顶布局（票据）：面板左对齐 */
.is-top .ef-pop { right: auto; left: 0; }
</style>
