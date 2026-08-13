<template>
  <div class="toast" :class="{ show: visible }" role="status" aria-live="polite">{{ text }}</div>
</template>

<script setup lang="ts">
defineProps<{
  visible: boolean;
  text: string;
}>();
</script>
