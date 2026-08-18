<template>
  <PlatformRail :active="props.active" />
</template>

<script setup lang="ts">
import PlatformRail from './PlatformRail.vue';

const props = withDefaults(defineProps<{ active?: string; variant?: 'default' | 'audit' }>(), {
  active: 'agents',
  variant: 'default'
});
</script>
