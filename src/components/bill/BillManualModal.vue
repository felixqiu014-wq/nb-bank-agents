<template>
  <div class="modal-layer" @pointerdown.self="emit('close')">
    <section class="modal bill-recognize-modal" role="dialog" aria-modal="true" aria-label="手动录入票据">
      <div class="modal-head">
        <div>
          <h2>手动录入票据</h2>
          <p>如需补充单张票据，可直接填写基本信息并生成一条台账记录。</p>
        </div>
        <button class="close-btn" type="button" aria-label="关闭" @click="emit('close')">×</button>
      </div>

      <div class="modal-body">
        <div class="bill-recog-grid">
          <label class="bill-recog-field">
            <span class="br-label">票据类型 *</span>
            <UiSelect :model-value="String(draft.billType || '')" :options="typeOptions" :width="220" @update:model-value="draft.billType = $event" />
          </label>
          <label class="bill-recog-field">
            <span class="br-label">持票主体 *</span>
            <UiSelect :model-value="String(draft.holder || '')" :options="holderOptions" :width="220" @update:model-value="draft.holder = $event" />
          </label>
          <label class="bill-recog-field">
            <span class="br-label">票据号码 *</span>
            <input v-model.trim="draft.billNo" type="text" placeholder="30 位电子票据号码" />
          </label>
          <label class="bill-recog-field">
            <span class="br-label">票面金额（元）*</span>
            <input v-model.number="draft.amount" type="number" min="0" placeholder="如 500000" />
          </label>
          <label class="bill-recog-field">
            <span class="br-label">出票日期 *</span>
            <input v-model="draft.issueDate" type="date" />
          </label>
          <label class="bill-recog-field">
            <span class="br-label">到期日期 *</span>
            <input v-model="draft.dueDate" type="date" />
          </label>
          <label class="bill-recog-field">
            <span class="br-label">出票人全称</span>
            <input v-model.trim="draft.drawerName" type="text" />
          </label>
          <label class="bill-recog-field">
            <span class="br-label">收款人全称</span>
            <input v-model.trim="draft.payeeName" type="text" />
          </label>
          <label class="bill-recog-field">
            <span class="br-label">承兑人</span>
            <input v-model.trim="draft.acceptorName" type="text" />
          </label>
          <label class="bill-recog-field">
            <span class="br-label">关联业务单号</span>
            <input v-model.trim="draft.bizOrderNo" type="text" placeholder="销售合同 / 订单 / 发票号" />
          </label>
        </div>
        <p v-if="errorText" class="bill-manual-error">{{ errorText }}</p>
      </div>

      <div class="modal-foot">
        <button class="ghost-btn" type="button" @click="emit('close')">取消</button>
        <button class="primary-btn" type="button" @click="submit">确认录入</button>
      </div>
    </section>
  </div>
</template>

<script setup lang="ts">
import { reactive, ref } from 'vue';
import UiSelect from '../ui/UiSelect.vue';
import type { BillRecord, BillType } from '../../types/bill';
import { BILL_TYPE_LABELS } from '../../types/bill';

const props = defineProps<{ entities: string[] }>();
const emit = defineEmits<{
  close: [];
  confirm: [record: Omit<BillRecord, '__id' | 'flowLog'>];
}>();

const typeLabels = BILL_TYPE_LABELS;
const typeOptions = Object.entries(typeLabels).map(([value, label]) => ({ value, label }));
const holderOptions = props.entities.length
  ? props.entities.map(entity => ({ value: entity, label: entity }))
  : [{ value: '集团本级', label: '集团本级' }];
const errorText = ref('');

const draft = reactive<Record<string, string | number | undefined>>({
  billType: 'bank',
  holder: props.entities[0] || '集团本级',
  billNo: '',
  amount: undefined,
  issueDate: '',
  dueDate: '',
  drawerName: '',
  payeeName: '',
  acceptorName: '',
  bizOrderNo: ''
});

function submit(): void {
  errorText.value = '';
  const required: Array<[keyof typeof draft, string]> = [
    ['billNo', '票据号码'],
    ['amount', '票面金额'],
    ['issueDate', '出票日期'],
    ['dueDate', '到期日期']
  ];
  const missing = required.filter(([key]) => !draft[key] || String(draft[key]).trim() === '');
  if (missing.length) {
    errorText.value = `请补充必填项：${missing.map(([, label]) => label).join('、')}`;
    return;
  }
  const amount = Number(draft.amount);
  if (!Number.isFinite(amount) || amount <= 0) {
    errorText.value = '票面金额需为大于 0 的数字';
    return;
  }
  emit('confirm', {
    holder: String(draft.holder || props.entities[0] || '集团本级'),
    billType: String(draft.billType || 'bank') as BillType,
    billNo: String(draft.billNo),
    amount,
    issueDate: String(draft.issueDate),
    dueDate: String(draft.dueDate),
    drawerName: String(draft.drawerName || ''),
    payeeName: String(draft.payeeName || ''),
    acceptorName: String(draft.acceptorName || ''),
    receiveDate: new Date().toISOString().slice(0, 10),
    bizOrderNo: String(draft.bizOrderNo || ''),
    status: 'holding',
    handleMethod: '持有待到期',
    remark: ''
  });
}
</script>
