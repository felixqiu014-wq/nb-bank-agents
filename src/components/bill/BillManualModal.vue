<template>
  <div class="modal-layer" @pointerdown.self="emit('close')">
    <section class="modal bill-recognize-modal" role="dialog" aria-modal="true" aria-label="手动录入票据">
      <div class="modal-head">
        <div>
          <h2>手动录入票据</h2>
          <p>拍照 / 扫码 / 文件上传的自动识别走统一上传审阅；此表单作为兜底方案（PRD 4.2）</p>
        </div>
        <button class="close-btn" type="button" aria-label="关闭" @click="emit('close')">×</button>
      </div>

      <div class="modal-body">
        <div class="bill-recog-grid">
          <label class="bill-recog-field">
            <span class="br-label">票据类型 *</span>
            <UiSelect
              class="bill-recog-select"
              :model-value="String(draft.billType || '')"
              :options="billTypeOptions"
              :width="260"
              @update:model-value="draft.billType = $event"
            />
          </label>
          <label class="bill-recog-field">
            <span class="br-label">持票主体 *</span>
            <UiSelect
              class="bill-recog-select"
              :model-value="String(draft.holder || '')"
              :options="entityOptions"
              :width="260"
              @update:model-value="draft.holder = $event"
            />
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
            <UiDatePicker :model-value="String(draft.issueDate || '')" :label="''" :width="190" @update:model-value="draft.issueDate = $event" />
          </label>
          <label class="bill-recog-field">
            <span class="br-label">到期日期 *</span>
            <UiDatePicker :model-value="String(draft.dueDate || '')" :label="''" :width="190" @update:model-value="draft.dueDate = $event" />
          </label>
          <label class="bill-recog-field">
            <span class="br-label">出票人全称</span>
            <input v-model.trim="draft.drawerName" type="text" />
          </label>
          <label class="bill-recog-field">
            <span class="br-label">出票人账号</span>
            <input v-model.trim="draft.drawerAccount" type="text" />
          </label>
          <label class="bill-recog-field">
            <span class="br-label">出票人开户银行</span>
            <input v-model.trim="draft.drawerBank" type="text" />
          </label>
          <label class="bill-recog-field">
            <span class="br-label">收款人全称</span>
            <input v-model.trim="draft.payeeName" type="text" />
          </label>
          <label class="bill-recog-field">
            <span class="br-label">收款人账号</span>
            <input v-model.trim="draft.payeeAccount" type="text" />
          </label>
          <label class="bill-recog-field">
            <span class="br-label">承兑人</span>
            <input v-model.trim="draft.acceptorName" type="text" placeholder="输入后自动判定归类：XX银行→银承 / XX财务→财司票 / 企业→商承" />
          </label>
          <label class="bill-recog-field">
            <span class="br-label">收票日期</span>
            <UiDatePicker :model-value="String(draft.receiveDate || '')" :label="''" :width="190" @update:model-value="draft.receiveDate = $event" />
          </label>
          <label class="bill-recog-field">
            <span class="br-label">关联业务单号</span>
            <input v-model.trim="draft.bizOrderNo" type="text" placeholder="销售合同 / 订单 / 发票号" />
          </label>
          <label class="bill-recog-field">
            <span class="br-label">处理方式</span>
            <UiSelect
              class="bill-recog-select"
              :model-value="String(draft.handleMethod || '')"
              :options="handleMethodOptions"
              :width="260"
              @update:model-value="draft.handleMethod = $event"
            />
          </label>
          <label class="bill-recog-field bill-recog-remark">
            <span class="br-label">备注</span>
            <input v-model.trim="draft.remark" type="text" placeholder="特殊事项记录" />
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
import { reactive, ref, watch } from 'vue';
import type { BillRecord, BillType } from '../../types/bill';
import { BILL_TYPE_LABELS } from '../../types/bill';
import { classifyBillType } from '../../services/bill/bill-store';
import UiDatePicker from '../ui/UiDatePicker.vue';
import UiSelect from '../ui/UiSelect.vue';

const props = defineProps<{ entities: string[] }>();
const emit = defineEmits<{
  close: [];
  confirm: [record: Omit<BillRecord, '__id' | 'flowLog'>];
}>();

const typeLabels = BILL_TYPE_LABELS;
const billTypeOptions = Object.entries(typeLabels).map(([value, label]) => ({ value, label }));
const entityOptions = props.entities.map(value => ({ value, label: value }));
const handleMethodOptions = ['持有待到期', '背书转让', '贴现', '质押'].map(value => ({ value, label: value }));
const errorText = ref('');

const draft = reactive<Record<string, string | number | undefined>>({
  billType: 'bank',
  holder: props.entities[0] || '集团本级',
  billNo: '',
  amount: undefined,
  issueDate: '',
  dueDate: '',
  drawerName: '',
  drawerAccount: '',
  drawerBank: '',
  payeeName: '',
  payeeAccount: '',
  acceptorName: '',
  receiveDate: new Date().toISOString().slice(0, 10),
  bizOrderNo: '',
  handleMethod: '持有待到期',
  remark: ''
});

// 承兑人决定归类：输入承兑人后自动判定并同步票据类型（用户仍可手改，提交时再做一致性校验）
watch(
  () => draft.acceptorName,
  (name) => {
    const acceptor = String(name || '').trim();
    if (acceptor) draft.billType = classifyBillType(acceptor);
  }
);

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
  // 承兑人决定归类：承兑人非空且与手选类型冲突时拦截，避免归类错误
  const acceptor = String(draft.acceptorName || '').trim();
  if (acceptor && classifyBillType(acceptor) !== draft.billType) {
    errorText.value = `承兑人「${acceptor}」按规则应归为「${BILL_TYPE_LABELS[classifyBillType(acceptor)]}」，请调整票据类型或修正承兑人`;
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
    drawerAccount: String(draft.drawerAccount || ''),
    drawerBank: String(draft.drawerBank || ''),
    payeeName: String(draft.payeeName || ''),
    payeeAccount: String(draft.payeeAccount || ''),
    acceptorName: String(draft.acceptorName || ''),
    receiveDate: String(draft.receiveDate || new Date().toISOString().slice(0, 10)),
    bizOrderNo: String(draft.bizOrderNo || ''),
    status: 'holding',
    handleMethod: String(draft.handleMethod || '持有待到期'),
    remark: String(draft.remark || '')
  });
}
</script>
