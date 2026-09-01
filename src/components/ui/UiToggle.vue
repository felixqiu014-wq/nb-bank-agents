<template>
  <button
    class="ui-toggle"
    :class="{ 'is-on': modelValue, 'is-disabled': disabled }"
    type="button"
    role="switch"
    :aria-checked="modelValue"
    :aria-label="ariaLabel"
    :disabled="disabled"
    @click="$emit('update:modelValue', !modelValue)"
  >
    <span aria-hidden="true" />
  </button>
</template>

<script setup lang="ts">
withDefaults(defineProps<{
  modelValue: boolean;
  ariaLabel?: string;
  disabled?: boolean;
}>(), { ariaLabel: '', disabled: false });

defineEmits<{ 'update:modelValue': [value: boolean] }>();
</script>

<style scoped>
.ui-toggle { position: relative; display: inline-flex; align-items: center; width: 38px; height: 22px; flex: 0 0 38px; padding: 2px; border: 1px solid var(--line-strong); border-radius: var(--r-pill); background: var(--paper-2); cursor: pointer; transition: border-color .2s var(--expo), background .2s var(--expo), transform .2s var(--expo); }
.ui-toggle > span { display: block; width: 16px; height: 16px; border-radius: 50%; background: var(--ink-mute); transition: transform .2s var(--expo), background .2s var(--expo); }
.ui-toggle.is-on { border-color: var(--brand); background: var(--brand-faint); }
.ui-toggle.is-on > span { background: var(--brand); transform: translateX(14px); }
.ui-toggle:hover:not(:disabled) { border-color: var(--brand); }
.ui-toggle:active:not(:disabled) { transform: scale(.96); }
.ui-toggle:disabled { cursor: not-allowed; opacity: .72; }
</style>
