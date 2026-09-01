<template>
  <input class="ui-input" :value="modelValue" v-bind="$attrs" @input="onInput" />
</template>

<script setup lang="ts">
defineOptions({ inheritAttrs: false });

withDefaults(defineProps<{ modelValue?: string }>(), { modelValue: '' });

const emit = defineEmits<{
  'update:modelValue': [value: string];
  input: [event: Event];
}>();

function onInput(event: Event): void {
  emit('update:modelValue', (event.target as HTMLInputElement).value);
  emit('input', event);
}
</script>

<style scoped>
.ui-input {
  width: 100%; height: var(--ctrl-h-md); padding: 0 12px;
  border: 1px solid var(--line); border-radius: var(--r-ctrl);
  background: var(--paper-1); color: var(--ink-2); font: inherit; font-size: 12px; outline: none;
  transition: border-color .2s var(--expo), box-shadow .2s var(--expo), background .2s var(--expo);
}
.ui-input::placeholder { color: var(--ink-placeholder); }
.ui-input:hover { border-color: var(--line-strong); }
.ui-input:focus { border-color: var(--brand); box-shadow: 0 0 0 3px var(--brand-faint); }
.ui-input:disabled { opacity: .55; cursor: not-allowed; }
</style>
