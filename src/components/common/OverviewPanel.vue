<template>
  <section class="overview-panel" :class="`layout-${layout}`" :aria-label="title">
    <div
      v-for="card in cards"
      :key="card.key"
      class="op-cell"
      :class="{ 'is-clickable': clickable, [`is-${card.variant || 'default'}`]: true }"
      role="button"
      tabindex="0"
      @click="onCardClick(card.key)"
      @keydown.enter="onCardClick(card.key)"
    >
      <div class="op-title">
        {{ card.title }}
        <span v-if="card.tip" class="info-tip" :data-tip="card.tip">ⓘ</span>
      </div>
      <div class="op-value">
        {{ formatValue(card) }}<i v-if="card.unit">{{ card.unit }}</i>
      </div>
      <div v-if="card.hint" class="op-hint">{{ card.hint }}</div>
      <div v-else class="op-hint-placeholder" aria-hidden="true"></div>
    </div>
  </section>
</template>

<script setup lang="ts">
/**
 * 统计卡片面板（F-02 / B-02）
 * - 通过 cards 数组声明式配置，融资 8 卡 / 票据 6 卡复用同一组件
 * - layout: 'grid-4x2'（融资 4 上 4 下）| 'grid-3x2'（票据 3 上 3 下）| 'grid-4'（单排）
 * - 点击卡片 emit('card-click', key)，由父组件打开明细模态 + 下载
 */
export interface OverviewCard {
  key: string;
  title: string;
  value: number | string;
  unit?: string;
  /** 小字提示，如「如已支付请忽略」 */
  hint?: string;
  /** 悬停说明 ⓘ */
  tip?: string;
  /** 变体：default / urgent（逾期红）/ muted */
  variant?: 'default' | 'urgent' | 'muted';
}

const props = withDefaults(defineProps<{
  title?: string;
  cards: OverviewCard[];
  layout?: 'grid-4x2' | 'grid-3x2' | 'grid-4';
  clickable?: boolean;
}>(), {
  title: '统计概览',
  cards: () => [],
  layout: 'grid-4x2',
  clickable: true
});

const emit = defineEmits<{
  'card-click': [key: string];
}>();

function formatValue(card: OverviewCard): string {
  if (typeof card.value === 'string') return card.value;
  return Number(card.value || 0).toLocaleString('zh-CN');
}

function onCardClick(key: string): void {
  if (props.clickable) emit('card-click', key);
}
</script>

<style scoped>
.overview-panel {
  display: grid;
  border-radius: 3px;
  background: var(--paper-1);
  border: 1px solid var(--line);
  overflow: hidden;
}
.layout-grid-4x2 { grid-template-columns: repeat(4, 1fr); }
.layout-grid-3x2 { grid-template-columns: repeat(3, 1fr); }
.layout-grid-4 { grid-template-columns: repeat(4, 1fr); }

.op-cell {
  padding: 16px 18px;
  display: grid; gap: 6px; align-content: start;
  border-right: 1px solid var(--line);
  border-bottom: 1px solid var(--line);
  min-width: 0;
  transition: background .25s var(--expo);
}
.layout-grid-4x2 .op-cell:nth-child(4n) { border-right: 0; }
.layout-grid-4x2 .op-cell:nth-last-child(-n+4) { border-bottom: 0; }
.layout-grid-3x2 .op-cell:nth-child(3n) { border-right: 0; }
.layout-grid-3x2 .op-cell:nth-last-child(-n+3) { border-bottom: 0; }
.layout-grid-4 .op-cell:last-child { border-right: 0; }

.op-cell.is-clickable { cursor: pointer; }
.op-cell.is-clickable:hover { background: var(--brand-faint); }
.op-cell.is-clickable:focus-visible { outline: 2px solid var(--brand); outline-offset: -2px; }

.op-title {
  color: var(--ink-soft); font-size: 10px; font-weight: 600;
  letter-spacing: .14em; display: flex; align-items: center; gap: 5px;
  min-width: 0;
}
.op-value {
  color: var(--ink); font-family: var(--mono);
  font-size: clamp(20px, 1.8vw, 26px); font-weight: 600;
  font-variant-numeric: tabular-nums; line-height: 1.1;
  white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
}
.op-value i { font-style: normal; font-size: 11px; color: var(--ink-soft); margin-left: 4px; }
.op-hint { color: var(--ink-mute); font-size: 10px; line-height: 1.5; min-height: 15px; }
.op-hint-placeholder { min-height: 15px; }

/* 变体 */
.op-cell.is-urgent .op-value { color: var(--risk); }
.op-cell.is-urgent .op-title { color: var(--risk); }
.op-cell.is-muted .op-value { color: var(--ink-mute); }
</style>
