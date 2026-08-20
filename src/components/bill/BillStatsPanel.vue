<template>
  <section class="panel bill-stats" aria-label="票据统计看板">
    <div class="section-head">
      <div>
        <h2>统计看板</h2>
        <p>所有明细数据都可以点击查看 · 基准日 {{ today }}</p>
      </div>
    </div>
    <div class="bill-stats-grid">
      <button v-for="card in cards" :key="card.key" type="button" class="bill-stat-card" :class="{ 'is-danger': card.danger }" @click="emit('card-detail', card.key)">
        <span class="bs-label">{{ card.label }}</span>
        <b class="bs-value">{{ card.value }}</b>
        <span class="bs-hint">{{ card.hint }}</span>
      </button>
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import type { BillCardKey, BillStore } from '../../types/bill';

const props = defineProps<{ store: BillStore }>();
const emit = defineEmits<{ 'card-detail': [key: BillCardKey] }>();

const today = computed(() => props.store.getState().today);

function amountYi(value: number): string {
  return value >= 100000000 ? `${(value / 100000000).toFixed(2)} 亿` : `${(value / 10000).toLocaleString('zh-CN')} 万`;
}

const cards = computed(() => {
  const stats = props.store.getStats();
  return [
    { key: 'holdingCount' as BillCardKey, label: '持有票据总张数', value: `${stats.holdingCount} 张`, hint: '状态 ≠ 已兑付' },
    { key: 'holdingAmount' as BillCardKey, label: '持有票据总金额', value: amountYi(stats.holdingAmount), hint: '当前持有票据金额合计' },
    { key: 'monthDueCount' as BillCardKey, label: '本月到期张数', value: `${stats.monthDueCount} 张`, hint: '本月到期的票据张数' },
    { key: 'monthDueAmount' as BillCardKey, label: '本月到期金额', value: amountYi(stats.monthDueAmount), hint: '本月到期的票据金额合计' },
    { key: 'monthPendingAmount' as BillCardKey, label: '本月待兑付金额', value: amountYi(stats.monthPendingAmount), hint: '本月到期但尚未兑付' },
    { key: 'overdueCount' as BillCardKey, label: '逾期票据', value: `${stats.overdueCount} 张`, hint: '已过期未兑付', danger: stats.overdueCount > 0 }
  ];
});
</script>
