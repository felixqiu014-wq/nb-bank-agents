<template>
  <section class="collapsible-panel" :class="{ 'is-collapsed': collapsed }">
    <button class="cp-head" type="button" :aria-expanded="!collapsed" @click="toggle">
      <span class="cp-title">
        <slot name="title">{{ title }}</slot>
      </span>
      <span class="cp-extra" v-if="$slots.extra">
        <slot name="extra" />
      </span>
      <span class="cp-caret" :class="{ 'is-open': !collapsed }" aria-hidden="true">▾</span>
    </button>
    <Transition name="cp-body">
      <div v-show="!collapsed" class="cp-body">
        <slot />
      </div>
    </Transition>
  </section>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue';

/**
 * 可收起面板包装器（F-10）
 * - 任意内容包一层即可获得「标题 + 收起/展开」能力（如右侧授信明细、还款计划明细）
 * - defaultCollapsed: 初始收起状态；v-model:collapsed 支持受控
 */
const props = withDefaults(defineProps<{
  title?: string;
  defaultCollapsed?: boolean;
  collapsed?: boolean;
}>(), {
  title: '',
  defaultCollapsed: false,
  collapsed: undefined
});

const emit = defineEmits<{ 'update:collapsed': [value: boolean] }>();

const inner = ref(props.defaultCollapsed);
const collapsed = computed<boolean>(() =>
  props.collapsed === undefined ? inner.value : props.collapsed
);

watch(() => props.collapsed, value => {
  if (value !== undefined) inner.value = value;
});

function toggle(): void {
  const next = !collapsed.value;
  inner.value = next;
  emit('update:collapsed', next);
}
</script>

<style scoped>
.collapsible-panel { border: 1px solid var(--line); border-radius: 3px; background: var(--paper-1); overflow: hidden; }
.cp-head {
  display: flex; align-items: center; justify-content: space-between; gap: 10px;
  width: 100%; padding: 12px 14px;
  border: 0; background: transparent; color: var(--ink);
  cursor: pointer; transition: background .2s ease;
}
.cp-head:hover { background: var(--brand-faint); }
.cp-title { font-size: 13px; font-weight: 600; letter-spacing: .02em; }
.cp-extra { margin-left: auto; }
.cp-caret {
  color: var(--ink-mute); font-size: 11px;
  transition: transform .3s var(--expo);
}
.cp-caret.is-open { transform: rotate(180deg); }
.cp-body { border-top: 1px solid var(--line); }

.cp-body-enter-active, .cp-body-leave-active { transition: opacity .3s var(--expo); }
.cp-body-enter-from, .cp-body-leave-to { opacity: 0; }
</style>
