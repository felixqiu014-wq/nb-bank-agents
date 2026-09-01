<template>
  <section class="panel reimb-stats" aria-label="付款审核统计看板">
    <div class="reimb-kpi-grid">
      <button
        v-for="card in cards"
        :key="card.label"
        type="button"
        class="reimb-kpi-card"
        :class="card.className"
        @click="emit('filter', card.key)"
      >
        <span class="rk-label">{{ card.label }}</span>
        <b class="rk-value">{{ card.value }}<i>{{ card.unit }}</i></b>
        <span v-if="card.sub" class="rk-sub">{{ card.sub }}</span>
      </button>
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import type { ReimburseStatus, ReimburseStore } from '../../services/reimburse/reimburse-types';

const props = defineProps<{ store: ReimburseStore }>();
const emit = defineEmits<{ filter: [key: ReimburseStatus | 'all'] }>();

const cards = computed(() => {
  const stats = props.store.getStats();
  const filter = props.store.getState().filter;
  const activeCls = (key: ReimburseStatus | 'all') => (filter === key ? 'is-active' : '');
  return [
    {
      key: 'all' as const,
      label: '全部单据',
      value: String(stats.totalCount),
      unit: '项',
      sub: `合计 ¥${stats.totalAmount.toLocaleString('zh-CN', { minimumFractionDigits: 2 })}`,
      className: activeCls('all')
    },
    { key: 'pass' as const, label: '复核通过', value: String(stats.passCount), unit: '项', sub: '', className: `is-pass ${activeCls('pass')}`.trim() },
    { key: 'warn' as const, label: '存疑关注', value: String(stats.warnCount), unit: '项', sub: '', className: `is-warn ${activeCls('warn')}`.trim() },
    { key: 'reject' as const, label: '已打回', value: String(stats.rejectCount), unit: '项', sub: '', className: `is-reject ${activeCls('reject')}`.trim() }
  ];
});
</script>
