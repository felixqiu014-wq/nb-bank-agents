<template>
  <section class="panel bill-ledger" aria-label="分类台账">
    <div class="section-head">
      <div>
        <h2>分类台账</h2>
        <p>按到期日排序 · 点击行展开全部字段 · 不同状态以颜色标签区分</p>
      </div>
      <div class="ledger-tabs" role="tablist">
        <button
          v-for="tab in tabs"
          :key="tab.key"
          type="button"
          role="tab"
          :class="{ active: activeType === tab.key }"
          @click="activeType = tab.key"
        >{{ tab.label }}（{{ store.byType(tab.key).length }}）</button>
      </div>
    </div>

    <div class="bill-ledger-toolbar">
      <div class="bl-filter">
        <span>状态</span>
        <UiSelect v-model="statusFilter" :options="statusOptions" :width="150" />
      </div>
      <label class="bl-filter">
        承兑人
        <input v-model.trim="acceptorFilter" type="text" placeholder="模糊匹配承兑行/企业" />
      </label>
    </div>

    <div class="ledger-wrap">
      <table class="ledger-table">
        <thead>
          <tr>
            <th class="th-sort" @click="toggleSort('billNo')">票据号码<span class="sort-arrow">{{ sortArrow('billNo') }}</span></th>
            <th class="th-sort th-num" @click="toggleSort('amount')">票面金额(元)<span class="sort-arrow">{{ sortArrow('amount') }}</span></th>
            <th class="th-sort" @click="toggleSort('dueDate')">到期日期<span class="sort-arrow">{{ sortArrow('dueDate') }}</span></th>
            <th>出票人</th>
            <th>承兑人</th>
            <th>持票主体</th>
            <th>状态</th>
            <th>操作</th>
          </tr>
        </thead>
        <tbody>
          <template v-for="row in rows" :key="row.__id">
            <tr :class="{ 'is-overdue': effective(row) === 'overdue' }">
              <td class="cell-center mono-cell">{{ row.billNo }}</td>
              <td class="cell-num">{{ row.amount.toLocaleString('zh-CN') }}</td>
              <td class="cell-center">{{ row.dueDate }}<i v-if="daysTag(row)" class="due-tag" :class="daysTag(row)!.level">{{ daysTag(row)!.text }}</i></td>
              <td class="cell-center">{{ row.drawerName }}</td>
              <td class="cell-center">{{ row.acceptorName }}</td>
              <td class="cell-center">{{ row.holder }}</td>
              <td class="cell-center"><span class="bill-status" :class="`st-${effective(row)}`">{{ statusLabels[effective(row)] }}</span></td>
              <td class="cell-center bill-row-ops">
                <button type="button" @click="emit('detail', row.__id)">详情</button>
                <button type="button" @click="emit('status', row.__id)">更新状态</button>
                <button type="button" @click="emit('edit', row.__id)">编辑</button>
                <button type="button" @click="toggleExpand(row.__id)">{{ expandedId === row.__id ? '收起' : '展开' }}</button>
              </td>
            </tr>
            <tr v-if="expandedId === row.__id" class="bill-expand-row">
              <td colspan="8">
                <dl class="bill-field-grid">
                  <div v-for="field in allFields(row)" :key="field.label"><dt>{{ field.label }}</dt><dd>{{ field.value || '--' }}</dd></div>
                </dl>
              </td>
            </tr>
          </template>
          <tr v-if="!rows.length"><td colspan="8" class="cell-center bill-empty">当前筛选条件下暂无票据</td></tr>
        </tbody>
      </table>
    </div>

    <div class="ledger-foot">
      <button class="ghost-btn" type="button" :disabled="!rows.length" @click="download">下载当前台账 Excel</button>
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';
import UiSelect from '../ui/UiSelect.vue';
import type { BillRecord, BillStatus, BillStore, BillType } from '../../types/bill';
import { BILL_STATUS_LABELS, BILL_TYPE_LABELS } from '../../types/bill';
import { billTermDays, effectiveStatus } from '../../services/bill/bill-store';
import { exportTableExcel } from '../../utils/table-export';

const props = defineProps<{ store: BillStore }>();
const emit = defineEmits<{
  detail: [id: string];
  status: [id: string];
  edit: [id: string];
}>();

const tabs = (Object.keys(BILL_TYPE_LABELS) as BillType[]).map(key => ({ key, label: BILL_TYPE_LABELS[key] }));
const statusLabels = BILL_STATUS_LABELS;
const statusOptions = [
  { value: '', label: '全部状态' },
  ...Object.entries(statusLabels).map(([value, label]) => ({ value, label }))
];
const activeType = ref<BillType>('bank');
const statusFilter = ref('');
const acceptorFilter = ref('');
const expandedId = ref('');
const sortKey = ref<'billNo' | 'amount' | 'dueDate'>('dueDate');
const sortAsc = ref(true);

/** store 为非响应式，父级用 storeTick 触发重算；这里通过调用 store 方法取最新值。 */
const rows = computed<BillRecord[]>(() => {
  const list = props.store.byType(activeType.value).filter(record => {
    if (statusFilter.value && effectiveStatus(record, props.store.getState().today) !== statusFilter.value) return false;
    if (acceptorFilter.value && !record.acceptorName.includes(acceptorFilter.value)) return false;
    return true;
  });
  const key = sortKey.value;
  const factor = sortAsc.value ? 1 : -1;
  return [...list].sort((left, right) => {
    const a = left[key];
    const b = right[key];
    return (typeof a === 'number' && typeof b === 'number' ? a - b : String(a).localeCompare(String(b))) * factor;
  });
});

function effective(record: BillRecord): BillStatus {
  return effectiveStatus(record, props.store.getState().today);
}

function daysTag(record: BillRecord): { text: string; level: string } | null {
  const today = props.store.getState().today;
  if (['paid', 'endorsed', 'discounted'].includes(record.status)) return null;
  const days = Math.round((new Date(record.dueDate).getTime() - new Date(today).getTime()) / 86400000);
  if (days < 0) return { text: `逾期 ${-days} 天`, level: 'is-red' };
  if (days <= 30) return { text: `${days} 天后到期`, level: 'is-amber' };
  return null;
}

function toggleSort(key: 'billNo' | 'amount' | 'dueDate'): void {
  if (sortKey.value === key) sortAsc.value = !sortAsc.value;
  else {
    sortKey.value = key;
    sortAsc.value = true;
  }
}

function sortArrow(key: string): string {
  if (sortKey.value !== key) return '';
  return sortAsc.value ? '▲' : '▼';
}

function toggleExpand(id: string): void {
  expandedId.value = expandedId.value === id ? '' : id;
}

function allFields(row: BillRecord): Array<{ label: string; value: string | number | undefined }> {
  return [
    { label: '票据类型', value: BILL_TYPE_LABELS[row.billType] },
    { label: '票面金额(元)', value: row.amount.toLocaleString('zh-CN') },
    { label: '出票日期', value: row.issueDate },
    { label: '到期日期', value: row.dueDate },
    { label: '票据期限(天)', value: billTermDays(row) },
    { label: '出票人账号', value: row.drawerAccount },
    { label: '出票人开户银行', value: row.drawerBank },
    { label: '收款人全称', value: row.payeeName },
    { label: '收款人账号', value: row.payeeAccount },
    { label: '承兑人开户行', value: row.acceptorBank },
    { label: '承兑人开户行号', value: row.acceptorBankNo },
    { label: '交易合同号', value: row.tradeContractNo },
    { label: '是否可转让', value: row.transferable },
    { label: '收票日期', value: row.receiveDate },
    { label: '关联业务单号', value: row.bizOrderNo },
    { label: '处理方式', value: row.handleMethod },
    { label: '背书人', value: row.endorser },
    { label: '被背书人', value: row.endorsee },
    { label: '贴现日期', value: row.discountDate },
    { label: '贴现银行', value: row.discountBank },
    { label: '托收日期', value: row.collectionDate },
    { label: '兑付日期', value: row.paidDate },
    { label: '备注', value: row.remark }
  ];
}

function download(): void {
  exportTableExcel(
    `${BILL_TYPE_LABELS[activeType.value]}台账.xls`,
    ['票据号码', '票面金额(元)', '出票日期', '到期日期', '出票人', '承兑人', '持票主体', '状态'],
    rows.value.map(row => [
      row.billNo,
      row.amount,
      row.issueDate,
      row.dueDate,
      row.drawerName,
      row.acceptorName,
      row.holder,
      BILL_STATUS_LABELS[effective(row)]
    ])
  );
}
</script>
