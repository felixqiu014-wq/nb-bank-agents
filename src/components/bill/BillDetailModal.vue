<template>
  <div class="modal-layer" @pointerdown.self="emit('close')">
    <section class="modal bill-detail-modal" role="dialog" aria-modal="true" aria-label="票据详情">
      <div class="modal-head">
        <div>
          <h2>{{ mode === 'status' ? '更新票据状态' : mode === 'edit' ? '编辑票据' : '票据详情' }}</h2>
          <p v-if="record">{{ typeLabels[record.billType] }} · {{ record.billNo }}</p>
        </div>
        <button class="close-btn" type="button" aria-label="关闭" @click="emit('close')">×</button>
      </div>

      <div class="modal-body" v-if="record">
        <!-- 状态流转模式 -->
        <template v-if="mode === 'status'">
          <div class="bill-status-now">
            当前状态：<span class="bill-status" :class="`st-${currentStatus}`">{{ statusLabels[currentStatus] }}</span>
          </div>
          <!-- B04 状态流转路径（ScopeRails steps 子形态）：持有 →（背书/贴现/托收）→ 兑付；逾期恢复路径 risk 徽标 -->
          <ScopeRails
            class="bill-flow-steps"
            :levels="flowStepLevels"
            aria-label="票据状态流转路径"
          />
          <div class="bill-status-options">
            <template v-if="nextStatuses.length">
              <span class="bill-status-options-hint">下一步（术语释义见 ⓘ）</span>
              <button
                v-for="next in nextStatuses"
                :key="next"
                type="button"
                class="bill-status-option"
                :class="{ active: nextStatus === next }"
                @click="nextStatus = next"
              >{{ statusLabels[next] }}</button>
              <span class="bill-flow-terms">
                <GlossTooltip term="背书转让" variant="icon" />
                <GlossTooltip term="贴现" variant="icon" />
                <GlossTooltip term="托收" variant="icon" />
              </span>
            </template>
            <p v-else class="bill-hint">当前状态为终态，不允许继续流转。</p>
          </div>
          <div v-if="extraFields.length" class="bill-extra-fields">
            <label v-for="field in extraFields" :key="field.key" class="bill-recog-field">
              <span class="br-label">{{ field.label }}</span>
              <input v-model="extraDraft[field.key as string]" :type="field.type" />
            </label>
          </div>
        </template>

        <!-- 编辑模式：核心字段可改 -->
        <template v-else-if="mode === 'edit'">
          <div class="bill-recog-grid">
            <label v-for="field in editFields" :key="field.key" class="bill-recog-field">
              <span class="br-label">{{ field.label }}</span>
              <input v-model="editDraft[field.key]" :type="field.type" />
            </label>
          </div>
        </template>

        <!-- 详情模式：票据影像（有 imageUrl 才展示） + 全部字段 + 生命周期 -->
        <template v-else>
          <div v-if="record.imageUrl" class="bill-image-panel">
            <p class="bill-image-label">{{ record.imageLabel || '票据影像' }}</p>
            <div class="bill-image-box">
              <img :src="record.imageUrl" :alt="record.imageLabel || '票据影像'" @error="onImageError" />
            </div>
          </div>
          <dl class="bill-field-grid">
            <div v-for="field in detailFields" :key="field.label"><dt>{{ field.label }}</dt><dd>{{ field.value || '--' }}</dd></div>
          </dl>
          <h3 class="bill-flow-title">全生命周期流转记录</h3>
          <ul class="bill-flow-log">
            <li v-for="(item, index) in record.flowLog" :key="index">
              <span class="bf-at">{{ item.at }}</span>
              <span class="bf-action">{{ item.action }}</span>
              <span class="bf-by">{{ item.by }}</span>
            </li>
          </ul>
        </template>
      </div>

      <div class="modal-foot">
        <template v-if="mode === 'status'">
          <button class="ghost-btn" type="button" @click="emit('close')">取消</button>
          <button class="primary-btn" type="button" :disabled="!nextStatus" @click="submitStatus">确认更新</button>
        </template>
        <template v-else-if="mode === 'edit'">
          <button class="ghost-btn" type="button" @click="emit('close')">取消</button>
          <button class="primary-btn" type="button" @click="submitEdit">保存修改</button>
        </template>
        <template v-else>
          <button class="ghost-btn" type="button" @click="emit('close')">关闭</button>
        </template>
      </div>
    </section>
  </div>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import ScopeRails from '../scope-rails/ScopeRails.vue';
import GlossTooltip from '../scope-rails/GlossTooltip.vue';
import type { RailsLevel } from '../scope-rails/types';
import type { BillRecord, BillStatus, BillStore } from '../../types/bill';
import { BILL_STATUS_EXTRA_FIELDS, BILL_STATUS_LABELS, BILL_STATUS_TRANSITIONS, BILL_TYPE_LABELS } from '../../types/bill';
import { billLedgerFields, classifyBillType, effectiveStatus } from '../../services/bill/bill-store';
import { buildBillFlowSteps } from './bill-flow-steps';

export type BillDetailMode = 'detail' | 'status' | 'edit';

const props = defineProps<{
  store: BillStore;
  recordId: string;
  mode: BillDetailMode;
}>();
const emit = defineEmits<{
  close: [];
  changed: [message: string];
}>();

const typeLabels = BILL_TYPE_LABELS;
const statusLabels = BILL_STATUS_LABELS;
const nextStatus = ref<BillStatus | ''>('');
const extraDraft = ref<Record<string, string>>({});
const editDraft = ref<Record<string, string>>({});

const record = computed<BillRecord | undefined>(() => props.store.getRecord(props.recordId));
const currentStatus = computed<BillStatus>(() => {
  const value = record.value;
  return value ? effectiveStatus(value, props.store.getState().today) : 'holding';
});
const nextStatuses = computed<BillStatus[]>(() => BILL_STATUS_TRANSITIONS[currentStatus.value]);
/** B04：状态流转路径 steps（持有→背书/贴现/托收→兑付；逾期恢复路径）。 */
const flowStepLevels = computed<RailsLevel[]>(() => [{
  key: 'flow',
  mode: 'steps',
  items: buildBillFlowSteps(currentStatus.value)
}]);
const extraFields = computed(() => (nextStatus.value ? BILL_STATUS_EXTRA_FIELDS[nextStatus.value] || [] : []));

const EDIT_DEFS = [
  { key: 'acceptorName', label: '承兑人', type: 'text' },
  { key: 'amount', label: '票面金额(元)', type: 'number' },
  { key: 'dueDate', label: '到期日期', type: 'date' },
  { key: 'bizOrderNo', label: '关联业务单号', type: 'text' },
  { key: 'handleMethod', label: '处理方式', type: 'text' },
  { key: 'remark', label: '备注', type: 'text' }
] as const;
const editFields = EDIT_DEFS;

watch(
  () => [props.recordId, props.mode],
  () => {
    nextStatus.value = '';
    extraDraft.value = {};
    const value = record.value;
    if (value) {
      editDraft.value = {
        acceptorName: value.acceptorName || '',
        amount: String(value.amount),
        dueDate: value.dueDate,
        bizOrderNo: value.bizOrderNo || '',
        handleMethod: value.handleMethod || '',
        remark: value.remark || ''
      };
    }
  },
  { immediate: true }
);

const detailFields = computed(() => {
  const value = record.value;
  if (!value) return [];
  // 详情展示与台账展开 / 导出共用同一 23 字段定义（对齐 PRD docx 表格 4，3 类票据抬头一致）。
  return billLedgerFields(value, props.store.getState().today);
});

function onImageError(event: Event): void {
  // 影像加载失败时隐藏图片框，避免 demo 场景出现破图（无影像记录不渲染此区，不产生错误）
  const img = event.target as HTMLElement;
  img.style.display = 'none';
}

function submitStatus(): void {
  if (!nextStatus.value) return;
  const extra: Partial<BillRecord> = {};
  extraFields.value.forEach(field => {
    const text = extraDraft.value[field.key as string];
    if (text) (extra as Record<string, unknown>)[field.key as string] = text;
  });
  const result = props.store.changeStatus(props.recordId, nextStatus.value, extra);
  if (result.ok) {
    emit('changed', result.message);
    emit('close');
  } else {
    emit('changed', result.message);
  }
}

function submitEdit(): void {
  const patch: Partial<BillRecord> = {
    amount: Number(editDraft.value.amount) || 0,
    dueDate: editDraft.value.dueDate,
    bizOrderNo: editDraft.value.bizOrderNo,
    handleMethod: editDraft.value.handleMethod,
    remark: editDraft.value.remark
  };
  // 承兑人决定归类：编辑承兑人后按关键词自动重判票据类型（与手动录入同一规则）
  const acceptor = editDraft.value.acceptorName.trim();
  if (acceptor) {
    patch.acceptorName = acceptor;
    patch.billType = classifyBillType(acceptor);
  }
  const result = props.store.updateRecord(props.recordId, patch);
  emit('changed', result.message);
  if (result.ok) emit('close');
}
</script>
