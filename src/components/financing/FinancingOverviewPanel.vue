<template>
    <!-- F-02 统计卡片（8 卡：融资余额/可用余额/利息/贷款到期/票证到期） -->
    <OverviewPanel
      title="融资统计概览"
      :cards="financeCards"
      layout="grid-4x2"
      @card-click="emit('card-detail', $event)"
    />

    <!-- 到期预警小卡已下线 -->
    <section v-if="false" class="alert-strip" aria-label="到期预警">
      <div
        v-for="card in alertMiniCards"
        :key="card.key"
        class="alert-mini"
        :class="{ 'is-urgent': card.urgent }"
        :data-alert="card.key"
        role="button"
        tabindex="0"
        @click="emit('alert-detail', card.key)"
        @keydown.enter="emit('alert-detail', card.key)"
      >
        <span class="am-label">{{ card.label }}</span>
        <span class="am-value">{{ card.value }}</span>
        <span class="am-hint">明细 →</span>
      </div>
    </section>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import OverviewPanel, { type OverviewCard } from '../common/OverviewPanel.vue';
import type { FinancingAlertKey, FinancingStore } from '../../types/financing';

const props = defineProps<{ store: FinancingStore }>();
const emit = defineEmits<{
  'card-detail': [key: string];
  'alert-detail': [key: FinancingAlertKey];
}>();

/** store 事件触发计数：store 非响应式对象，computed 需要依赖此 ref 才能随事件重算。 */
const storeTick = ref(0);

/** 8 卡 → OverviewCard 映射（v3 通用卡片面板）。依赖 storeTick 实现响应式。 */
const financeCards = computed<OverviewCard[]>(() => {
  void storeTick.value;
  return props.store.getFinanceCards().map(card => ({
    key: card.key,
    title: card.title,
    value: card.value,
    unit: '万',
    hint: card.hint,
    tip: card.tip,
    variant: card.key === 'available' ? 'muted' : 'default'
  }));
});

/** 到期预警小卡 → 展示值映射（活数据：getAlerts 的 nextDate.sub / totals）。 */
const alertMiniCards = computed<Array<{ key: FinancingAlertKey; label: string; value: string; urgent: boolean }>>(() => {
  void storeTick.value;
  const alerts = props.store.getAlerts();
  const nextRaw = alerts.nextDate.sub.split(' · ')[0] || '--';
  // 仅当 sub 首段为日期时才截取 MM-DD；占位文案（暂无到期事项）显示 '--'
  const nextDate = /^\d{4}-\d{2}-\d{2}$/.test(nextRaw) ? nextRaw.slice(5) : '--';
  const number = (value: number): string => Number(value || 0).toLocaleString('zh-CN');
  return [
    { key: 'nextDate', label: '下一个到期日', value: nextDate, urgent: true },
    { key: 'principal', label: '到期本金', value: `${number(alerts.totals.principal)}万`, urgent: false },
    { key: 'interest', label: '到期利息', value: `${number(alerts.totals.interest)}万`, urgent: false },
    { key: 'other', label: '其他到期', value: `${alerts.totals.other} 笔`, urgent: false }
  ];
});

let unsubscribe: (() => void) | null = null;

function render(): void {
  storeTick.value += 1; // 触发卡片 computed 重算
}

onMounted(() => {
  render();
  unsubscribe = props.store.subscribe((_state, event) => {
    if (event.type !== 'report-draft-update') render();
  });
});

onBeforeUnmount(() => {
  unsubscribe?.();
  unsubscribe = null;
});
</script>
