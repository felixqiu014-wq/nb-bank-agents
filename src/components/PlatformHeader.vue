<template><header class="platform-top"><div><h1>{{ title }}</h1><p>{{ subtitle }}</p></div><div class="platform-top-actions"><div class="platform-user"><strong>{{ user.displayName }}</strong><span class="platform-role">{{ roleLabel(user.roles[0]) }}</span></div><UiSelect v-if="showRoleSwitcher" v-model="roleValue" :width="300" :options="roleOptions.map(item => ({ value: item.value, label: item.name + ' · ' + item.label }))" /></div></header></template>
<script setup lang="ts">
import { computed } from 'vue';
import { useRouter } from 'vue-router';
import UiSelect from './ui/UiSelect.vue';
import { useAgentPlatform } from '../composables/useAgentPlatform';
import { roleLabel, type PlatformRole } from '../domain/agent-platform';
withDefaults(defineProps<{ title: string; subtitle: string; showRoleSwitcher?: boolean }>(), { showRoleSwitcher: true });
const { user, currentRole, roleOptions, setRole } = useAgentPlatform();
const router = useRouter();
const roleValue = computed({
  get: () => currentRole.value,
  set: (value: string) => {
    const role = value as PlatformRole;
    setRole(role);
    if (role === 'operator') router.push({ name: 'operator' });
    else if (role === 'super_admin') router.push({ name: 'platform' });
    else router.push({ name: 'home' });
  }
});
</script>
