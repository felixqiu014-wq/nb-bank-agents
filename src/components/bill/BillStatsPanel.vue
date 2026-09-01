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
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import type { BillCardKey, BillStore, BillType } from '../../types/bill';
import { effectiveStatus } from '../../services/bill/bill-store';

/**
 * 统计看板：可选按票据类型过滤（B03 子层联动扩展）。
 * 类型过滤变体与 bill-store.getStats 同口径（持有 = 状态≠已兑付、本月/逾期按有效状态），
 * 仅在传入 typeFilter 时按 filteredRecords 重算，不改 store 契约。
 */
const props = defineProps<{ store: BillStore; typeFilter?: BillType }>();
const emit = defineEmits<{ 'card-detail': [key: BillCardKey] }>();

/* ---------- store 事件驱动（store 非响应式）：订阅事件递增 tick，统计卡/基准日随状态流转·编辑·新增重算 ---------- */
const tick = ref(0);
let unsubscribe: (() => void) | null = null;

onMounted(() => {
  unsubscribe = props.store.subscribe(() => {
    tick.value += 1;
  });
});

onBeforeUnmount(() => {
  unsubscribe?.();
  unsubscribe = null;
});

const today = computed(() => {
  void tick.value;
  return props.store.getState().today;
});

function amountYi(value: number): string {
  return value >= 100000000 ? `${(value / 100000000).toFixed(2)} 亿` : `${(value / 10000).toLocaleString('zh-CN')} 万`;
}

const cards = computed(() => {
  void tick.value;
  const stats = props.store.getStats();
  if (props.typeFilter) {
    // 类型过滤变体（与 bill-store getStats 同口径）：基于 filteredRecords（已含主体筛选）二次过滤。
    const rows = props.store.filteredRecords().filter(record => record.billType === props.typeFilter);
    const held = rows.filter(record => record.status !== 'paid');
    const month = today.value.slice(0, 7);
    const isMonth = (dateKey: string): boolean => Boolean(dateKey) && dateKey.startsWith(month);
    const monthRows = rows.filter(record => isMonth(record.dueDate));
    const pending = monthRows.filter(record => !['paid', 'endorsed', 'discounted'].includes(record.status));
    const statsFiltered = {
      holdingCount: held.length,
      holdingAmount: held.reduce((sum, record) => sum + (record.amount || 0), 0),
      monthDueCount: monthRows.length,
      monthDueAmount: monthRows.reduce((sum, record) => sum + (record.amount || 0), 0),
      monthPendingAmount: pending.reduce((sum, record) => sum + (record.amount || 0), 0),
      overdueCount: rows.filter(record => effectiveStatus(record, today.value) === 'overdue').length
    };
    return buildCards(statsFiltered);
  }
  return buildCards(stats);
});

function buildCards(stats: ReturnType<BillStore['getStats']>): Array<{
  key: BillCardKey;
  label: string;
  value: string;
  hint: string;
  danger?: boolean;
}> {
  return [
    { key: 'holdingCount' as BillCardKey, label: '持有票据总张数', value: `${stats.holdingCount} 张`, hint: '状态 ≠ 已兑付' },
    { key: 'holdingAmount' as BillCardKey, label: '持有票据总金额', value: amountYi(stats.holdingAmount), hint: '当前持有票据金额合计' },
    { key: 'monthDueCount' as BillCardKey, label: '本月到期张数', value: `${stats.monthDueCount} 张`, hint: '本月到期的票据张数' },
    { key: 'monthDueAmount' as BillCardKey, label: '本月到期金额', value: amountYi(stats.monthDueAmount), hint: '本月到期的票据金额合计' },
    { key: 'monthPendingAmount' as BillCardKey, label: '本月待兑付金额', value: amountYi(stats.monthPendingAmount), hint: '本月到期但尚未兑付' },
    { key: 'overdueCount' as BillCardKey, label: '逾期票据', value: `${stats.overdueCount} 张`, hint: '已过期未兑付', danger: stats.overdueCount > 0 }
  ];
}
</script>
