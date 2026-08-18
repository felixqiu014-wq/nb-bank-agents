<template><button :type="type" class="ui-button" :class="`is-${variant} is-${size}`" :disabled="disabled"><slot /></button></template>
<script setup lang="ts">
withDefaults(defineProps<{ variant?: 'primary' | 'secondary' | 'quiet'; size?: 'md' | 'sm'; type?: 'button' | 'submit'; disabled?: boolean }>(), { variant: 'quiet', size: 'md', type: 'button', disabled: false });
</script>
<style scoped>
.ui-button { display: inline-flex; align-items: center; justify-content: center; height: var(--ctrl-h-md); padding: 0 14px; border-radius: var(--r-ctrl); border: 1px solid var(--line); font-size: 12px; cursor: pointer; transition: transform .2s var(--expo), border-color .2s var(--expo), background .2s var(--expo), color .2s var(--expo); white-space: nowrap; }
.ui-button.is-sm { height: var(--ctrl-h-sm); padding-inline: 10px; font-size: 11px; }
.ui-button.is-primary { background: var(--brand); border-color: var(--brand); color: #fff; }
.ui-button.is-secondary { background: var(--paper-1); border-color: var(--line-gold); color: var(--brand-deep); }
.ui-button.is-quiet { background: transparent; color: var(--ink-soft); }
.ui-button:hover:not(:disabled) { border-color: var(--brand); transform: translateY(-1px); }
.ui-button.is-primary:hover:not(:disabled) { filter: brightness(1.05); box-shadow: var(--shadow-brand); }
.ui-button:active:not(:disabled) { transform: scale(.96); }
.ui-button:disabled { opacity: .48; cursor: not-allowed; }
</style>
