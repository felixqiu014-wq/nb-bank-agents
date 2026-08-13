<template>
    <section class="side-card">
      <h3>LPR 利率数据</h3>
      <table class="credit-table">
        <thead><tr><th>起始日</th><th style="text-align:right">1 年期 LPR</th><th style="text-align:right">5 年期以上 LPR</th></tr></thead>
        <tbody ref="body" @focusout="onLprEdit"></tbody>
      </table>
      <div class="side-actions" style="justify-content:space-between">
        <button class="ghost-btn" type="button" @click="openHistory">查看历史</button>
        <button class="soft-btn" type="button" @click="openUpdate">更新</button>
      </div>
    </section>

    <div v-if="historyModal" class="modal-layer">
      <section class="modal" role="dialog" aria-modal="false">
        <div class="modal-head">
          <div>
            <h2>LPR 历史数据</h2>
            <p>最近 8 次报价 · 单元格可直接编辑修改</p>
          </div>
          <button class="close-btn" type="button" aria-label="关闭" @click="historyModal = false">×</button>
        </div>
        <div class="modal-body ledger-wrap">
          <table class="ledger-table">
            <thead><tr><th style="text-align:center">起始日</th><th style="text-align:right">1 年期 LPR</th><th style="text-align:right">5 年期以上 LPR</th><th>变动说明</th></tr></thead>
            <tbody ref="historyBody" @focusout="onLprHistoryEdit"></tbody>
          </table>
        </div>
        <div class="modal-foot">
          <button class="soft-btn" type="button" @click="keepHistory">导入为历史数据</button>
          <button class="ghost-btn" type="button" @click="historyModal = false">关闭</button>
        </div>
      </section>
    </div>

    <div v-if="updateModal" class="modal-layer">
      <section class="modal" role="dialog" aria-modal="false" style="width:min(480px,calc(100vw - 48px))">
        <div class="modal-head">
          <div>
            <h2>更新 LPR 利率</h2>
            <p>新增启用日期与两档 LPR 利率，保存后作为当前执行利率</p>
          </div>
          <button class="close-btn" type="button" aria-label="关闭" @click="updateModal = false">×</button>
        </div>
        <div class="modal-body">
          <div class="form-grid">
            <label>启用日期（起始日）<input type="date" v-model="date" /></label>
            <label>1 年期 LPR（%）<input type="number" step="0.01" min="0" v-model="y1" placeholder="如 3.35" /></label>
            <label>5 年期以上 LPR（%）<input type="number" step="0.01" min="0" v-model="y5" placeholder="如 3.85" /></label>
            <div class="form-divider">或</div>
            <button class="ghost-btn" type="button" @click="upload">智能上传 LPR 文件（Excel / CSV）</button>
          </div>
        </div>
        <div class="modal-foot">
          <button class="primary-btn" type="button" @click="save">保存更新</button>
          <button class="ghost-btn" type="button" @click="updateModal = false">取消</button>
        </div>
      </section>
    </div>
</template>

<script setup lang="ts">
import { nextTick, onBeforeUnmount, onMounted, ref } from 'vue';
import { useFinancingLpr } from '../../composables/financing/useFinancingLpr';
import type { FinancingStore } from '../../types/financing';

const props = defineProps<{
  store: FinancingStore;
  toast: (message: string) => void;
}>();
const emit = defineEmits<{ upload: [] }>();

const body = ref<HTMLElement | null>(null);
const historyBody = ref<HTMLElement | null>(null);
const date = ref('');
const y1 = ref<string | number>('');
const y5 = ref<string | number>('');
const historyModal = ref(false);
const updateModal = ref(false);
const controller = useFinancingLpr({
  store: props.store,
  body,
  historyBody,
  date,
  y1,
  y5,
  toast: props.toast
});
const {
  renderLpr,
  onLprEdit,
  renderLprHistory,
  onLprHistoryEdit,
  openLprHistory,
  importLprHistory,
  openLprUpdate,
  saveLprUpdate
} = controller;

function openHistory(): void {
  historyModal.value = true;
  void nextTick(() => openLprHistory());
}

function keepHistory(): void {
  importLprHistory();
  historyModal.value = false;
}

function openUpdate(): void {
  openLprUpdate();
  updateModal.value = true;
}

function save(): void {
  if (saveLprUpdate()) updateModal.value = false;
}

function upload(): void {
  updateModal.value = false;
  emit('upload');
}

let unsubscribe: (() => void) | null = null;

onMounted(() => {
  renderLpr();
  renderLprHistory();
  unsubscribe = props.store.subscribe((_state, event) => {
    if (event.type !== 'report-draft-update') {
      renderLpr();
      if (historyModal.value) renderLprHistory();
    }
  });
});

onBeforeUnmount(() => {
  unsubscribe?.();
  unsubscribe = null;
});
</script>
