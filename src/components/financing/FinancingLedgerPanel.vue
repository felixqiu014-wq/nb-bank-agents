<template>
  <section class="panel" aria-label="融资管理台账">
    <div class="section-head">
      <div>
        <h2>融资管理台账</h2>
      </div>
      <div class="ledger-toolbar">
        <!-- k1 顶部栏状态：台账分类、字段视图/币种均由父级 ScopeRails 受控。 -->
        <span class="stage-pill" ref="ledgerCount">-- 笔</span>
        <!-- F-04 刷新图标：台账手工调整后点击，全页联动图表/卡片同步更新 -->
        <button
          class="refresh-btn"
          type="button"
          title="刷新联动图表与统计卡片"
          aria-label="刷新联动数据"
          @click="refreshLinked"
        >
          <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M21 12a9 9 0 1 1-2.64-6.36" />
            <path d="M21 3v6h-6" />
          </svg>
        </button>
      </div>
    </div>
    <div class="panel-pad ledger-wrap">
      <!-- F-03 产品分类台账：本币/外币单区由面板内币种按钮驱动（v-show，见 FinancingProductLedgerPanel） -->
      <template v-if="ledgerActive === 'products'">
        <FinancingProductLedgerPanel
          ref="productPanel"
          :store="store"
          :toast="toast"
          :active-ccy="activeCcy"
        />
        <div class="product-actions">
          <span class="product-actions-hint">本币/外币分别下载 · 外币无业务时自动隐藏并禁用下载</span>
          <span class="product-downloads">
            <button class="mini-btn" type="button" :disabled="!productLocalVisible" @click="downloadProduct('local')">下载本币明细</button>
            <button class="mini-btn is-gold" type="button" :disabled="!productForeignVisible" @click="downloadProduct('foreign')">下载外币明细</button>
          </span>
        </div>
      </template>

      <!-- 常规台账 -->
      <template v-else>
        <table class="ledger-table">
          <thead ref="ledgerHead" @click="onLedgerSortClick"></thead>
          <tbody ref="ledgerBody" @focusout="onLedgerEdit"></tbody>
        </table>
        <!-- F-06 下载明细放表格最右下角 -->
        <div class="ledger-foot">
          <button class="mini-btn is-gold" type="button" @click="downloadLedger">下载明细</button>
        </div>
      </template>
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useFinancingLedger } from '../../composables/financing/useFinancingLedger';
import FinancingProductLedgerPanel from './FinancingProductLedgerPanel.vue';
import type { FinancingLedgerKey, FinancingStore } from '../../types/financing';

const props = withDefaults(defineProps<{
  store: FinancingStore;
  toast: (message: string) => void;
  activeLedger?: FinancingLedgerKey;
  ledgerViewMode?: 'core' | 'all';
  activeCcy?: 'local' | 'foreign';
}>(), {
  activeLedger: 'loans',
  ledgerViewMode: 'core',
  activeCcy: 'local'
});

const ledgerHead = ref<HTMLElement | null>(null);
const ledgerBody = ref<HTMLElement | null>(null);
const ledgerCount = ref<HTMLElement | null>(null);
const productPanel = ref<InstanceType<typeof FinancingProductLedgerPanel> | null>(null);
/** 产品台账本币/外币可见性：无外币业务时禁用「下载外币明细」/币种「外币」按钮，与 foreign.visible 一致。 */
const productLocalVisible = computed(() => Boolean(productPanel.value?.localVisible));
const productForeignVisible = computed(() => Boolean(productPanel.value?.foreignVisible));
const controller = useFinancingLedger({
  store: props.store,
  head: ledgerHead,
  body: ledgerBody,
  count: ledgerCount,
  toast: props.toast
});
const {
  activeLedger: ledgerActive,
  ledgerViewMode: ledgerView,
  renderLedgerAll,
  switchLedger: switchLedgerInternal,
  setLedgerView,
  onLedgerSortClick,
  onLedgerEdit,
  downloadLedger
} = controller;

/* k1 顶部栏状态：props 驱动内部 composable，保留原有台账计算与导出契约。 */
watch(() => props.activeLedger, key => {
  if (!key || key === ledgerActive.value) return;
  if (key === 'products') ledgerActive.value = key;
  else switchLedgerInternal(key);
}, { immediate: true });
watch(() => props.ledgerViewMode, mode => {
  if (mode && mode !== ledgerView.value) setLedgerView(mode);
}, { immediate: true });

let unsubscribe: (() => void) | null = null;

/* F-04 刷新：触发 store 派生刷新事件，图表/卡片/预警分析全部联动重算。 */
function refreshLinked(): void {
  props.store.refreshDerived();
  props.toast('台账已刷新，联动图表与统计卡片已同步更新');
}

function downloadProduct(ccy: 'local' | 'foreign'): void {
  if (ccy === 'local') productPanel.value?.downloadLocal();
  else productPanel.value?.downloadForeign();
}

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

defineExpose({
  renderLedgerAll,
  getActiveLedger: () => ledgerActive.value,
  /** 产品外币可见性上抛，供顶部轨道禁用外币 chip。 */
  foreignVisible: productForeignVisible
});
</script>
