<template>
  <section class="panel bill-ledger" aria-label="分类台账">
    <div class="section-head">
      <div>
        <h2>分类台账</h2>
        <p>3 类票据各自独立成表、独立导出（23 字段抬头一致） · 按到期日排序 · 点击行展开全部字段</p>
      </div>
    </div>

    <div class="bill-ledger-toolbar">
      <!-- k1 顶部栏配套：状态筛选使用紧凑参数胶囊，保留承兑人文本过滤。 -->
      <ScopeRails
        class="bill-status-rails"
        :levels="statusRailLevels"
        :active="statusRailActive"
        @update:active="statusRailActive = $event"
        @change="onStatusRailChange"
      />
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
                <button v-if="!readonly" type="button" @click="emit('status', row.__id)">更新状态</button>
                <button v-if="!readonly" type="button" @click="emit('edit', row.__id)">编辑</button>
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
      <span class="ledger-foot-hint">下载当前类型台账已收敛至顶部轨道「导出 ▾」</span>
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';
import ScopeRails from '../scope-rails/ScopeRails.vue';
import type { ActiveMap, RailsChangePayload, RailsLevel } from '../scope-rails/types';
import type { BillRecord, BillStatus, BillStore, BillType } from '../../types/bill';
import { BILL_STATUS_LABELS } from '../../types/bill';
import { billLedgerFields, effectiveStatus } from '../../services/bill/bill-store';

const props = defineProps<{ store: BillStore; activeType: BillType; /** 只读查看模式：隐藏「更新状态 / 编辑」等数据维护操作。 */ readonly?: boolean }>();
const emit = defineEmits<{
  detail: [id: string];
  status: [id: string];
  edit: [id: string];
}>();

const statusLabels = BILL_STATUS_LABELS;
const statusRailLevels: RailsLevel[] = [{
  key: 'status', mode: 'chips', param: true, label: '状态',
  items: [
    { key: '__all', label: '全部状态' },
    ...(Object.keys(BILL_STATUS_LABELS) as BillStatus[]).map(key => ({
      key, label: BILL_STATUS_LABELS[key], tooltip: `仅显示「${BILL_STATUS_LABELS[key]}」状态的票据`
    }))
  ]
}];
const statusRailActive = ref<ActiveMap>({ status: ['__all'] });
const selectedStatuses = computed(() => {
  const statuses = statusRailActive.value.status as string[];
  return Array.isArray(statuses) && !statuses.includes('__all') ? statuses : [];
});

function onStatusRailChange(payload: RailsChangePayload): void {
  if (payload.levelKey !== 'status') return;
  const values = [...((payload.activeMap.status as string[]) || [])];
  if (payload.itemKey === '__all') {
    statusRailActive.value = { ...payload.activeMap, status: ['__all'] };
    return;
  }
  const next = values.filter(key => key !== '__all');
  statusRailActive.value = { ...payload.activeMap, status: next.length ? next : ['__all'] };
}
const acceptorFilter = ref('');
const expandedId = ref('');
const sortKey = ref<'billNo' | 'amount' | 'dueDate'>('dueDate');
const sortAsc = ref(true);

/** store 为非响应式，父级用 storeTick 触发重算；这里通过调用 store 方法取最新值。 */
const rows = computed<BillRecord[]>(() => {
  const list = props.store.byType(props.activeType).filter(record => {
    if (selectedStatuses.value.length && !selectedStatuses.value.includes(effectiveStatus(record, props.store.getState().today))) return false;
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

function allFields(row: BillRecord): Array<{ label: string; value: string }> {
  return billLedgerFields(row, props.store.getState().today);
}
</script>
