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
          <div class="bill-status-options">
            <button
              v-for="next in nextStatuses"
              :key="next"
              type="button"
              class="bill-status-option"
              :class="{ active: nextStatus === next }"
              @click="nextStatus = next"
            >{{ statusLabels[next] }}</button>
            <p v-if="!nextStatuses.length" class="bill-hint">当前状态为终态，不允许继续流转。</p>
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

        <!-- 详情模式：全部字段 + 生命周期 -->
        <template v-else>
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
import type { BillRecord, BillStatus, BillStore } from '../../types/bill';
import { BILL_STATUS_EXTRA_FIELDS, BILL_STATUS_LABELS, BILL_STATUS_TRANSITIONS, BILL_TYPE_LABELS } from '../../types/bill';
import { effectiveStatus } from '../../services/bill/bill-store';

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
const extraFields = computed(() => (nextStatus.value ? BILL_STATUS_EXTRA_FIELDS[nextStatus.value] || [] : []));

const EDIT_DEFS = [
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
  return [
    { label: '持票主体', value: value.holder },
    { label: '票据状态', value: statusLabels[currentStatus.value] },
    { label: '票面金额(元)', value: value.amount.toLocaleString('zh-CN') },
    { label: '出票日期', value: value.issueDate },
    { label: '到期日期', value: value.dueDate },
    { label: '出票人全称', value: value.drawerName },
    { label: '出票人账号', value: value.drawerAccount },
    { label: '出票人开户银行', value: value.drawerBank },
    { label: '收款人全称', value: value.payeeName },
    { label: '收款人账号', value: value.payeeAccount },
    { label: '承兑人', value: value.acceptorName },
    { label: '承兑人开户行', value: value.acceptorBank },
    { label: '收票日期', value: value.receiveDate },
    { label: '关联业务单号', value: value.bizOrderNo },
    { label: '处理方式', value: value.handleMethod },
    { label: '背书人 / 被背书人', value: value.endorser ? `${value.endorser} → ${value.endorsee || '--'}` : '' },
    { label: '贴现日期 / 银行', value: value.discountDate ? `${value.discountDate} / ${value.discountBank || '--'}` : '' },
    { label: '托收日期', value: value.collectionDate },
    { label: '兑付日期', value: value.paidDate },
    { label: '备注', value: value.remark }
  ];
});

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
  const result = props.store.updateRecord(props.recordId, {
    amount: Number(editDraft.value.amount) || 0,
    dueDate: editDraft.value.dueDate,
    bizOrderNo: editDraft.value.bizOrderNo,
    handleMethod: editDraft.value.handleMethod,
    remark: editDraft.value.remark
  });
  emit('changed', result.message);
  if (result.ok) emit('close');
}
</script>
