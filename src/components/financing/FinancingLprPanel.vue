<template>
    <section class="side-card">
      <h3>LPR 利率数据</h3>
      <table class="credit-table">
        <thead><tr><th>起始日</th><th style="text-align:right">1 年期 LPR</th><th style="text-align:right">5 年期以上 LPR</th></tr></thead>
        <tbody ref="body" @focusout="onLprEdit"></tbody>
      </table>
      <div class="side-actions" style="justify-content:space-between">
        <button class="ghost-btn" type="button" @click="openHistory">查看历史</button>
        <button v-if="!readonly" class="soft-btn" type="button" @click="openUpdate">更新</button>
      </div>

      <!-- F-12 LIBOR 外币利率（LPR 下方，本次主要考虑外币） -->
      <div class="libor-block">
        <div class="libor-head">
          <h3>LIBOR 外币利率</h3>
          <span class="stage-pill" title="外币融资执行利率基准，用户手动上传/修改">外币基准</span>
        </div>
        <table class="credit-table">
          <thead><tr><th>起始日</th><th style="text-align:right">1M</th><th style="text-align:right">3M</th><th style="text-align:right">6M</th><th style="text-align:right">1Y</th></tr></thead>
          <tbody ref="liborBody" @focusout="onLiborEdit"></tbody>
        </table>
        <div class="side-actions" style="justify-content:space-between">
          <button class="ghost-btn" type="button" @click="openLiborHistoryModal">查看历史</button>
          <button v-if="!readonly" class="soft-btn" type="button" @click="openLiborUpdateModal">更新</button>
        </div>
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
          <button class="ghost-btn" type="button" @click="historyModal = false">关闭</button>
        </div>
      </section>
    </div>

    <!-- F-12 LIBOR 历史弹层 -->
    <div v-if="liborHistoryModal" class="modal-layer">
      <section class="modal" role="dialog" aria-modal="false">
        <div class="modal-head">
          <div>
            <h2>LIBOR 历史数据</h2>
            <p>外币利率历史 · 单元格可直接编辑修改（起始日 / 1M / 3M / 6M / 1Y / 说明）</p>
          </div>
          <button class="close-btn" type="button" aria-label="关闭" @click="liborHistoryModal = false">×</button>
        </div>
        <div class="modal-body ledger-wrap">
          <table class="ledger-table">
            <thead><tr><th style="text-align:center">起始日</th><th style="text-align:right">1M</th><th style="text-align:right">3M</th><th style="text-align:right">6M</th><th style="text-align:right">1Y</th><th>变动说明</th></tr></thead>
            <tbody ref="liborHistoryBody" @focusout="onLiborHistoryEdit"></tbody>
          </table>
        </div>
        <div class="modal-foot">
          <button class="ghost-btn" type="button" @click="liborHistoryModal = false">关闭</button>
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
            <UiDatePicker v-model="date" label="启用日期（起始日）" :width="190" />
            <label>1 年期 LPR（%）<input type="number" step="0.01" min="0" v-model="y1" placeholder="如 3.35" /></label>
            <label>5 年期以上 LPR（%）<input type="number" step="0.01" min="0" v-model="y5" placeholder="如 3.85" /></label>
            <div class="form-divider">或</div>
            <button v-if="!readonly" class="ghost-btn" type="button" @click="upload">智能上传 LPR 文件（Excel / CSV）</button>
          </div>
        </div>
        <div class="modal-foot">
          <button class="primary-btn" type="button" @click="save">保存更新</button>
          <button class="ghost-btn" type="button" @click="updateModal = false">取消</button>
        </div>
      </section>
    </div>

    <!-- F-12 LIBOR 更新弹层 -->
    <div v-if="liborUpdateModal" class="modal-layer">
      <section class="modal" role="dialog" aria-modal="false" style="width:min(520px,calc(100vw - 48px))">
        <div class="modal-head">
          <div>
            <h2>更新 LIBOR 外币利率</h2>
            <p>外币融资执行利率基准，手动填写或上传历史利率后修改</p>
          </div>
          <button class="close-btn" type="button" aria-label="关闭" @click="liborUpdateModal = false">×</button>
        </div>
        <div class="modal-body">
          <div class="form-grid">
            <UiDatePicker v-model="liborDate" label="生效日期（起始日）" :width="190" />
            <label>1 个月 LIBOR（%）<input type="number" step="0.01" min="0" v-model="liborOn1m" placeholder="如 5.18" /></label>
            <label>3 个月 LIBOR（%）<input type="number" step="0.01" min="0" v-model="liborOn3m" placeholder="如 5.35" /></label>
            <label>6 个月 LIBOR（%）<input type="number" step="0.01" min="0" v-model="liborOn6m" placeholder="如 5.48" /></label>
            <label>1 年期 LIBOR（%）<input type="number" step="0.01" min="0" v-model="liborOn12m" placeholder="如 5.52" /></label>
            <div class="form-divider">或</div>
            <button v-if="!readonly" class="ghost-btn" type="button" @click="uploadLibor">智能上传 LIBOR 文件（Excel / CSV）</button>
          </div>
        </div>
        <div class="modal-foot">
          <button class="primary-btn" type="button" @click="saveLibor">保存更新</button>
          <button class="ghost-btn" type="button" @click="liborUpdateModal = false">取消</button>
        </div>
      </section>
    </div>
</template>

<script setup lang="ts">
import { nextTick, onBeforeUnmount, onMounted, ref } from 'vue';
import { useFinancingLpr } from '../../composables/financing/useFinancingLpr';
import type { FinancingStore } from '../../types/financing';
import UiDatePicker from '../ui/UiDatePicker.vue';

const props = defineProps<{
  store: FinancingStore;
  toast: (message: string) => void;
  /** 只读查看模式：隐藏「更新」入口及上传按钮。 */
  readonly?: boolean;
}>();
const emit = defineEmits<{ upload: [] }>();

const body = ref<HTMLElement | null>(null);
const historyBody = ref<HTMLElement | null>(null);
const date = ref('');
const y1 = ref<string | number>('');
const y5 = ref<string | number>('');
/* F-12 LIBOR */
const liborBody = ref<HTMLElement | null>(null);
const liborHistoryBody = ref<HTMLElement | null>(null);
const liborDate = ref('');
const liborOn1m = ref<string | number>('');
const liborOn3m = ref<string | number>('');
const liborOn6m = ref<string | number>('');
const liborOn12m = ref<string | number>('');
const historyModal = ref(false);
const updateModal = ref(false);
const liborHistoryModal = ref(false);
const liborUpdateModal = ref(false);
const controller = useFinancingLpr({
  store: props.store,
  body,
  historyBody,
  liborBody,
  liborHistoryBody,
  date,
  y1,
  y5,
  liborDate,
  liborOn1m,
  liborOn3m,
  liborOn6m,
  liborOn12m,
  toast: props.toast
});
const {
  renderLpr,
  onLprEdit,
  renderLprHistory,
  onLprHistoryEdit,
  openLprHistory,
  openLprUpdate,
  saveLprUpdate,
  renderLibor,
  onLiborEdit,
  renderLiborHistory,
  onLiborHistoryEdit,
  openLiborUpdate,
  saveLiborUpdate
} = controller;

function openHistory(): void {
  historyModal.value = true;
  void nextTick(() => openLprHistory());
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

/* ---------- F-12 LIBOR ---------- */
function openLiborHistoryModal(): void {
  liborHistoryModal.value = true;
  void nextTick(() => renderLiborHistory());
}

function openLiborUpdateModal(): void {
  openLiborUpdate();
  liborUpdateModal.value = true;
}

function saveLibor(): void {
  if (saveLiborUpdate()) liborUpdateModal.value = false;
}

function uploadLibor(): void {
  liborUpdateModal.value = false;
  emit('upload');
}

let unsubscribe: (() => void) | null = null;

onMounted(() => {
  renderLpr();
  renderLprHistory();
  renderLibor();
  renderLiborHistory();
  unsubscribe = props.store.subscribe((_state, event) => {
    if (event.type !== 'report-draft-update') {
      renderLpr();
      renderLibor();
      if (historyModal.value) renderLprHistory();
      if (liborHistoryModal.value) renderLiborHistory();
    }
  });
});

onBeforeUnmount(() => {
  unsubscribe?.();
  unsubscribe = null;
});
</script>

<style scoped>
.libor-block { margin-top: 18px; padding-top: 14px; border-top: 1px dashed var(--line); }
.libor-head { display: flex; align-items: center; justify-content: space-between; margin-bottom: 10px; }
.libor-head h3 { font-size: 13px; font-weight: 600; }
</style>
