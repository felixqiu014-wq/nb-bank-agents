<template>
    <section class="side-card">
      <h3>还款计划明细</h3>
      <div class="rp-summary" ref="summary" aria-label="还款计划摘要"></div>
      <div class="rp-list" ref="list" aria-label="近期还款计划"></div>
      <div class="side-actions" style="justify-content:space-between">
        <button v-if="!readonly" class="ghost-btn" type="button" @click="openPlan">维护明细</button>
        <span style="display:flex;gap:8px">
          <button class="soft-btn" type="button" @click="downloadPlan">下载明细</button>
        </span>
      </div>
    </section>

    <div v-if="planModal" class="modal-layer">
      <section class="modal credit-modal" role="dialog" aria-modal="false" aria-labelledby="planModalTitle">
        <div class="modal-head">
          <div>
            <h2 id="planModalTitle">还款计划明细</h2>
            <p>可编辑完整字段 · 变更后点击「一键覆盖」保存 · 上传已有还本台账或由合同自动生成</p>
          </div>
          <button class="close-btn" type="button" aria-label="关闭" @click="planModal = false">×</button>
        </div>
        <div class="modal-body ledger-wrap">
          <table class="credit-table">
            <thead><tr><th>序号</th><th>银行/机构</th><th>合同号</th><th>还款日</th><th style="text-align:right">本金(万)</th><th style="text-align:right">利息(万)</th><th style="text-align:right">合计(万)</th><th>类型</th><th></th></tr></thead>
            <tbody ref="body" @focusout="onPlanEdit"></tbody>
          </table>
        </div>
        <div class="modal-foot" style="justify-content:space-between">
          <span style="display:flex;gap:8px">
            <button v-if="!readonly" class="ghost-btn" type="button" @click="addRow">+ 新增还款</button>
            <button v-if="!readonly" class="ghost-btn" type="button" @click="openUpload">上传还本台账</button>
          </span>
          <span style="display:flex;gap:8px">
            <button v-if="!readonly" class="soft-btn" type="button" @click="overwritePlan">一键覆盖</button>
            <button class="ghost-btn" type="button" @click="planModal = false">关闭</button>
          </span>
        </div>
      </section>
    </div>
</template>

<script setup lang="ts">
import { nextTick, onBeforeUnmount, onMounted, ref } from 'vue';
import { useFinancingRepayment } from '../../composables/financing/useFinancingRepayment';
import type { FinancingStore } from '../../types/financing';

const props = defineProps<{
  store: FinancingStore;
  toast: (message: string) => void;
  /** 只读查看模式：隐藏维护/新增/上传/覆盖等数据维护操作。 */
  readonly?: boolean;
}>();
const emit = defineEmits<{ upload: [] }>();

const planModal = ref(false);
const summary = ref<HTMLElement | null>(null);
const list = ref<HTMLElement | null>(null);
const body = ref<HTMLElement | null>(null);
const controller = useFinancingRepayment({
  store: props.store,
  summary,
  list,
  body,
  toast: props.toast
});
const { renderPlan, renderPlanTable, onPlanEdit, addRow, overwritePlan, downloadPlan } = controller;
let unsubscribe: (() => void) | null = null;

function openPlan(): void {
  planModal.value = true;
  // 弹窗 v-if 渲染后表格 body 才存在，nextTick 后再渲染明细行。
  void nextTick(() => renderPlanTable());
}
function openUpload(): void {
  planModal.value = false;
  emit('upload');
}

onMounted(() => {
  renderPlan();
  unsubscribe = props.store.subscribe((_state, event) => {
    if (event.type !== 'report-draft-update') renderPlan();
  });
});

onBeforeUnmount(() => {
  unsubscribe?.();
  unsubscribe = null;
});
</script>
