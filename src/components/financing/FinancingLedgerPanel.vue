<template>
  <section class="panel" aria-label="融资管理台账">
    <div class="section-head">
      <div>
        <h2>融资管理台账</h2>
      </div>
      <div class="ledger-toolbar">
        <div class="ledger-tabs">
          <button
            v-for="tab in ledgerTabs"
            :key="tab"
            type="button"
            :class="{ active: activeLedger === tab }"
            @click="switchLedger(tab)"
          >
            {{ ledgerTabLabels[tab] }}
          </button>
        </div>
        <div class="ledger-view-toggle" aria-label="台账字段视图">
          <button type="button" :class="{ active: ledgerViewMode === 'core' }" @click="setLedgerView('core')">核心字段</button>
          <button type="button" :class="{ active: ledgerViewMode === 'all' }" @click="setLedgerView('all')">全部字段</button>
        </div>
        <button class="mini-btn is-gold" type="button" @click="downloadLedger">下载明细</button>
        <span class="stage-pill" ref="ledgerCount">-- 笔</span>
      </div>
    </div>
    <div class="panel-pad ledger-wrap">
      <table class="ledger-table">
        <thead ref="ledgerHead" @click="onLedgerSortClick"></thead>
        <tbody ref="ledgerBody" @focusout="onLedgerEdit"></tbody>
      </table>
    </div>
  </section>
</template>

<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue';
import { useFinancingLedger } from '../../composables/financing/useFinancingLedger';
import type { FinancingStore } from '../../types/financing';

const props = defineProps<{
  store: FinancingStore;
  toast: (message: string) => void;
}>();

const emit = defineEmits<{
  'active-ledger-change': [ledger: string];
}>();

const ledgerHead = ref<HTMLElement | null>(null);
const ledgerBody = ref<HTMLElement | null>(null);
const ledgerCount = ref<HTMLElement | null>(null);
const controller = useFinancingLedger({
  store: props.store,
  head: ledgerHead,
  body: ledgerBody,
  count: ledgerCount,
  toast: props.toast
});
const {
  activeLedger,
  ledgerViewMode,
  renderLedgerAll,
  switchLedger: switchLedgerInternal,
  setLedgerView,
  onLedgerSortClick,
  onLedgerEdit,
  downloadLedger
} = controller;

const ledgerTabs = ['loans', 'bonds', 'others', 'credit', 'repayment'] as const;
const ledgerTabLabels: Record<(typeof ledgerTabs)[number], string> = {
  loans: '贷款明细',
  bonds: '债券明细',
  others: '其他明细',
  credit: '综合授信额度',
  repayment: '还款计划明细'
};
let unsubscribe: (() => void) | null = null;

onMounted(() => {
  renderLedgerAll();
  unsubscribe = props.store.subscribe((_state, event) => {
    if (event.type !== 'report-draft-update') renderLedgerAll();
  });
});

onBeforeUnmount(() => {
  unsubscribe?.();
  unsubscribe = null;
});

function switchLedger(key: string): void {
  switchLedgerInternal(key);
  emit('active-ledger-change', activeLedger.value);
}

defineExpose({
  renderLedgerAll,
  getActiveLedger: () => activeLedger.value
});
</script>
