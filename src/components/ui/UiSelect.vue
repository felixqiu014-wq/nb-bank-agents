<template>
  <div ref="root" class="ui-select" :class="{ disabled }" :style="selectStyle">
    <span v-if="label" class="ui-select-label">{{ label }}</span>
    <span class="ui-select-control">
      <button
        ref="trigger"
        class="ui-select-trigger"
        type="button"
        :disabled="disabled"
        :aria-label="ariaLabel || label || '选择选项'"
        :aria-expanded="open"
        aria-haspopup="listbox"
        @click="toggle"
        @keydown="onKeydown"
      >
        <span>{{ selectedLabel }}</span>
        <span class="ui-select-chevron" :class="{ open }" aria-hidden="true" />
      </button>
      <Teleport to="body" :disabled="!overlay">
        <ul v-if="open" ref="menu" class="ui-select-menu" :class="{ 'ui-select-menu-overlay': overlay }" :style="overlay ? overlayMenuStyle : undefined" role="listbox" :aria-label="label || '选项'">
          <li
            v-for="option in options"
            :key="option.value"
            class="ui-select-option"
            :class="{ selected: option.value === modelValue }"
            role="option"
            :aria-selected="option.value === modelValue"
            @click.stop="select(option.value)"
          >
            <span>{{ option.label }}</span><span v-if="option.value === modelValue" aria-hidden="true">✓</span>
          </li>
        </ul>
      </Teleport>
    </span>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';

interface Option { value: string; label: string }
const props = withDefaults(defineProps<{ modelValue: string; options: Option[]; label?: string; ariaLabel?: string; disabled?: boolean; width?: number; overlay?: boolean }>(), { label: '', ariaLabel: '', disabled: false, width: 240, overlay: false });
const emit = defineEmits<{ 'update:modelValue': [value: string] }>();
const root = ref<HTMLElement | null>(null);
const trigger = ref<HTMLElement | null>(null);
const menu = ref<HTMLElement | null>(null);
const open = ref(false);
const overlayMenuStyle = ref<Record<string, string>>({});
const selectedLabel = computed(() => props.options.find(option => option.value === props.modelValue)?.label || '请选择');
const selectStyle = computed(() => ({ '--select-width': `${props.width}px` }));

async function updateOverlayMenuPosition(): Promise<void> {
  if (!props.overlay || !open.value || !trigger.value) return;
  await nextTick();
  const triggerRect = trigger.value.getBoundingClientRect();
  const maxHeight = Math.min(240, window.innerHeight - 16);
  const menuHeight = Math.min(menu.value?.getBoundingClientRect().height || maxHeight, maxHeight);
  const top = triggerRect.bottom + 6 + menuHeight <= window.innerHeight - 8
    ? triggerRect.bottom + 6
    : Math.max(8, triggerRect.top - 6 - menuHeight);
  overlayMenuStyle.value = {
    top: `${top}px`,
    left: `${triggerRect.left}px`,
    width: `${triggerRect.width}px`,
    maxHeight: `${maxHeight}px`
  };
}
function toggle(): void { if (!props.disabled) { open.value = !open.value; void updateOverlayMenuPosition(); } }
function close(): void { open.value = false; }
function select(value: string): void {
  // 先关闭菜单，再通知父组件，避免同一路由切换时菜单状态被保留。
  close();
  emit('update:modelValue', value);
}
function onKeydown(event: KeyboardEvent): void {
  if (event.key === 'Escape') { open.value = false; return; }
  if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); toggle(); return; }
  if (!open.value || !['ArrowDown', 'ArrowUp'].includes(event.key)) return;
  event.preventDefault();
  const index = props.options.findIndex(option => option.value === props.modelValue);
  const nextIndex = event.key === 'ArrowDown' ? Math.min(index + 1, props.options.length - 1) : Math.max(index - 1, 0);
  if (props.options[nextIndex]) select(props.options[nextIndex].value);
}
function onDocumentClick(event: MouseEvent): void { if (root.value && !root.value.contains(event.target as Node)) open.value = false; }
function onViewportChange(): void { void updateOverlayMenuPosition(); }
onMounted(() => document.addEventListener('click', onDocumentClick));
watch(() => props.modelValue, close);
onMounted(() => {
  window.addEventListener('resize', onViewportChange);
  window.addEventListener('scroll', onViewportChange, true);
});
onBeforeUnmount(() => {
  document.removeEventListener('click', onDocumentClick);
  window.removeEventListener('resize', onViewportChange);
  window.removeEventListener('scroll', onViewportChange, true);
});
</script>

<style scoped>
.ui-select { display: grid; flex: 0 0 var(--select-width); gap: 6px; width: var(--select-width); min-width: 150px; max-width: 100%; }
.ui-select-label { color: var(--ink-mute); font-size: 11px; }
.ui-select-control { position: relative; display: block; width: 100%; height: var(--ctrl-h-md); }
.ui-select-trigger { position: relative; z-index: 1; grid-area: 1 / 1; display: flex; align-items: center; justify-content: space-between; gap: 20px; width: 100%; height: 100%; padding: 0 36px 0 12px; border: 1px solid var(--line); border-radius: var(--r-ctrl); background: var(--paper-1); color: var(--ink); outline: none; cursor: pointer; font: inherit; font-size: 12px; text-align: left; }
.ui-select-trigger > span:first-child { white-space: nowrap; }
.ui-select-trigger:hover, .ui-select-trigger:focus, .ui-select:has(.ui-select-menu) .ui-select-trigger { border-color: var(--brand); box-shadow: 0 0 0 3px var(--brand-faint); }
.ui-select-chevron { position: absolute; top: 50%; right: 14px; width: 8px; height: 8px; margin-top: -4px; border-right: 2px solid var(--brand-deep); border-bottom: 2px solid var(--brand-deep); transform: rotate(45deg); transform-origin: center; pointer-events: none; }
.ui-select-chevron.open { border: 0; border-top: 2px solid var(--brand-deep); border-left: 2px solid var(--brand-deep); transform: rotate(45deg); }
.ui-select-menu { position: absolute; z-index: var(--z-popover); top: calc(100% + 6px); right: 0; left: 0; max-height: 240px; margin: 0; padding: 5px 0; overflow: auto; border: 1px solid var(--line); border-radius: var(--r-ctrl); background: var(--paper-1); box-shadow: var(--elev-3); list-style: none; }
.ui-select-option { display: flex; align-items: center; justify-content: space-between; gap: 14px; min-height: 34px; padding: 0 12px; color: var(--ink-soft); cursor: pointer; font-size: 12px; white-space: nowrap; }
.ui-select-option:hover, .ui-select-option.selected { background: var(--brand-faint); color: var(--brand-deep); }
.ui-select-option.selected { font-weight: 600; }
.ui-select-menu-overlay { position: fixed; right: auto; }
.ui-select.disabled { opacity: .55; }
.ui-select.disabled .ui-select-trigger { cursor: not-allowed; }
</style>
