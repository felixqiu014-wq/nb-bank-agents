<template>
    <section class="side-card">
      <h3>综合授信明细</h3>
      <div class="credit-summary" ref="summary" aria-label="授信摘要"></div>
      <div class="credit-bank-list" ref="bankList" aria-label="授信机构摘要"></div>
      <div class="side-actions" style="justify-content:space-between">
        <button class="ghost-btn" type="button" @click="creditModal = true">维护明细</button>
        <span style="display:flex;gap:8px">
          <button class="soft-btn" type="button" @click="downloadCredit">下载明细</button>
        </span>
      </div>
    </section>

    <div v-if="creditModal" class="modal-layer">
      <section class="modal credit-modal" role="dialog" aria-modal="false" aria-labelledby="creditModalTitle">
        <div class="modal-head">
          <div>
            <h2 id="creditModalTitle">综合授信明细</h2>
            <p>可编辑完整字段 · 变更后点击「一键覆盖」保存到当前看板</p>
          </div>
          <button class="close-btn" type="button" aria-label="关闭" @click="creditModal = false">×</button>
        </div>
        <div class="modal-body ledger-wrap">
          <table class="credit-table">
            <thead><tr><th>授信模式</th><th>授信单位</th><th>授信机构</th><th>授信起始日</th><th>授信到期日</th><th style="text-align:right">授信额度</th><th>授信币种</th><th>授信合同</th><th>担保方式</th><th></th></tr></thead>
            <tbody ref="body" @focusout="onCreditEdit" @click="onCreditClick"></tbody>
          </table>
        </div>
        <div class="modal-foot" style="justify-content:space-between">
          <button class="ghost-btn" type="button" @click="addBank">+ 新增银行</button>
          <span style="display:flex;gap:8px">
            <button class="soft-btn" type="button" @click="overwriteCredit">一键覆盖</button>
            <button class="ghost-btn" type="button" @click="creditModal = false">关闭</button>
          </span>
        </div>
      </section>
    </div>
</template>

<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue';
import { useFinancingCredit } from '../../composables/financing/useFinancingCredit';
import type { FinancingStore } from '../../types/financing';

const props = defineProps<{
  store: FinancingStore;
  toast: (message: string) => void;
}>();

const creditModal = ref(false);
const summary = ref<HTMLElement | null>(null);
const bankList = ref<HTMLElement | null>(null);
const body = ref<HTMLElement | null>(null);
const controller = useFinancingCredit({
  store: props.store,
  summary,
  bankList,
  body,
  toast: props.toast
});
const { renderCredit, onCreditEdit, onCreditClick, addBank, overwriteCredit, downloadCredit } = controller;
let unsubscribe: (() => void) | null = null;

onMounted(() => {
  renderCredit();
  unsubscribe = props.store.subscribe((_state, event) => {
    if (event.type !== 'report-draft-update') renderCredit();
  });
});

onBeforeUnmount(() => {
  unsubscribe?.();
  unsubscribe = null;
});
</script>
