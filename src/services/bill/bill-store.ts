// 票据管理统一数据 Store：台账状态、主体筛选、统计、预警、状态流转。
// 与融资 Store 同一模式：非响应式对象 + subscribe 事件，页面用 storeTick 联动重算。

import type {
  BillCardKey,
  BillFlowLogItem,
  BillRecord,
  BillStats,
  BillStatus,
  BillStore,
  BillStoreEvent,
  BillStoreState,
  BillType,
  BillWarning
} from '../../types/bill';
import { BILL_STATUS_LABELS, BILL_STATUS_TRANSITIONS } from '../../types/bill';

export interface CreateBillStoreOptions {
  records?: BillRecord[];
  entityFilter?: string[];
  snapshotId?: string;
  sourceType?: BillStoreState['source']['type'];
  today?: string | number | Date;
}

const DAY_MS = 24 * 60 * 60 * 1000;

function toDateKey(value: string | number | Date): string {
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  const date = value instanceof Date ? value : new Date(value);
  const pad = (item: number): string => String(item).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function daysBetween(from: string, to: string): number {
  return Math.round((new Date(to).getTime() - new Date(from).getTime()) / DAY_MS);
}

/** 前端预警判定：到期日已过且未兑付 → 逾期（与台账持久状态分开计算，保证演示数据随 today 变化仍正确）。 */
export function effectiveStatus(record: BillRecord, today: string): BillStatus {
  if (record.status === 'holding' && record.dueDate && record.dueDate < today) return 'overdue';
  return record.status;
}

export function billTermDays(record: Pick<BillRecord, 'issueDate' | 'dueDate'>): number {
  if (!record.issueDate || !record.dueDate) return 0;
  return daysBetween(record.issueDate, record.dueDate);
}

export function createBillStore(options: CreateBillStoreOptions = {}): BillStore {
  const today = toDateKey(options.today ?? new Date());
  const state: BillStoreState = {
    source: { type: options.sourceType ?? (options.records?.length ? 'review-dataset' : 'empty'), snapshotId: options.snapshotId || '' },
    records: (options.records || []).map((record, index) => ({
      ...record,
      __id: record.__id || `bill-${index + 1}`,
      flowLog: Array.isArray(record.flowLog) ? record.flowLog : []
    })),
    entityFilter: options.entityFilter || [],
    today
  };
  const listeners = new Set<(state: BillStoreState, event: BillStoreEvent) => void>();
  let seq = state.records.length;

  function emit(event: BillStoreEvent): void {
    listeners.forEach(listener => listener(state, event));
  }

  function matchesFilter(record: BillRecord): boolean {
    return !state.entityFilter.length || state.entityFilter.includes(record.holder);
  }

  function isMonth(dateKey: string, monthPrefix: string): boolean {
    return Boolean(dateKey) && dateKey.startsWith(monthPrefix);
  }

  function currentMonth(): string {
    return state.today.slice(0, 7);
  }

  function nextMonth(): string {
    const year = Number(state.today.slice(0, 4));
    const month = Number(state.today.slice(5, 7));
    return month === 12 ? `${year + 1}-01` : `${year}-${String(month + 1).padStart(2, '0')}`;
  }

  /** PRD 口径：持有 = 状态≠已兑付（含已背书/已贴现等在账票据），逾期按有效状态并入预警。 */
  function getStats(): BillStats {
    const rows = state.records.filter(matchesFilter);
    const held = rows.filter(record => record.status !== 'paid');
    const monthRows = rows.filter(record => isMonth(record.dueDate, currentMonth()));
    const pending = monthRows.filter(record => !['paid', 'endorsed', 'discounted'].includes(record.status));
    return {
      holdingCount: held.length,
      holdingAmount: held.reduce((sum, record) => sum + (record.amount || 0), 0),
      monthDueCount: monthRows.length,
      monthDueAmount: monthRows.reduce((sum, record) => sum + (record.amount || 0), 0),
      monthPendingAmount: pending.reduce((sum, record) => sum + (record.amount || 0), 0),
      overdueCount: rows.filter(record => effectiveStatus(record, state.today) === 'overdue').length
    };
  }

  function getWarnings(thresholdDays = 30): BillWarning[] {
    const warnings: BillWarning[] = [];
    state.records.filter(matchesFilter).forEach(record => {
      if (['paid', 'endorsed', 'discounted'].includes(record.status)) return;
      const days = daysBetween(state.today, record.dueDate);
      if (days < 0) warnings.push({ level: 'overdue', record, daysToDue: days });
      else if (isMonth(record.dueDate, currentMonth()) || days <= thresholdDays) {
        warnings.push({ level: 'due-soon', record, daysToDue: days });
      } else if (isMonth(record.dueDate, nextMonth())) {
        warnings.push({ level: 'due-next-month', record, daysToDue: days });
      }
    });
    const rank = { overdue: 0, 'due-soon': 1, 'due-next-month': 2 } as const;
    return warnings.sort((left, right) => rank[left.level] - rank[right.level] || left.daysToDue - right.daysToDue);
  }

  function detailRows(kind: BillCardKey | 'dueSoon' | 'dueNextMonth'): BillRecord[] {
    const rows = state.records.filter(matchesFilter);
    switch (kind) {
      case 'holdingCount':
      case 'holdingAmount':
        return rows.filter(record => record.status !== 'paid');
      case 'monthDueCount':
      case 'monthDueAmount':
      case 'monthPendingAmount':
        return rows.filter(record => isMonth(record.dueDate, currentMonth()));
      case 'overdueCount':
        return rows.filter(record => effectiveStatus(record, state.today) === 'overdue');
      case 'dueSoon':
        return getWarnings().filter(item => item.level === 'due-soon').map(item => item.record);
      case 'dueNextMonth':
        return getWarnings().filter(item => item.level === 'due-next-month').map(item => item.record);
      default:
        return rows;
    }
  }

  const store: BillStore = {
    getState: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    setEntityFilter(ids) {
      state.entityFilter = [...ids];
      emit({ type: 'entity-filter' });
    },
    filteredRecords: () => state.records.filter(matchesFilter),
    byType(type: BillType) {
      return state.records
        .filter(record => record.billType === type && matchesFilter(record))
        .sort((left, right) => left.dueDate.localeCompare(right.dueDate));
    },
    getStats,
    getWarnings,
    getRecord: id => state.records.find(record => record.__id === id),
    addRecord(input) {
      seq += 1;
      const record: BillRecord = {
        ...input,
        __id: `bill-new-${seq}`,
        flowLog: input.flowLog?.length
          ? input.flowLog
          : [{ at: state.today, action: '识别录入，生成台账', by: '吴跃' } satisfies BillFlowLogItem]
      };
      state.records.push(record);
      emit({ type: 'record-add' });
      return record;
    },
    updateRecord(id, patch) {
      const record = state.records.find(item => item.__id === id);
      if (!record) return { ok: false, message: '未找到票据记录' };
      Object.assign(record, patch, { __id: record.__id });
      record.flowLog.push({ at: state.today, action: '编辑台账字段', by: '吴跃' });
      emit({ type: 'record-update' });
      return { ok: true, message: '票据台账已更新' };
    },
    changeStatus(id, next, extra = {}) {
      const record = state.records.find(item => item.__id === id);
      if (!record) return { ok: false, message: '未找到票据记录' };
      const current = effectiveStatus(record, state.today);
      if (!BILL_STATUS_TRANSITIONS[current].includes(next)) {
        return { ok: false, message: `当前状态「${BILL_STATUS_LABELS[current]}」不允许流转为「${BILL_STATUS_LABELS[next]}」` };
      }
      record.status = next;
      Object.assign(record, extra, { __id: record.__id });
      record.flowLog.push({ at: state.today, action: `状态更新为「${BILL_STATUS_LABELS[next]}」`, by: '吴跃' });
      emit({ type: 'status-change' });
      return { ok: true, message: `已更新为「${BILL_STATUS_LABELS[next]}」，统计与预警已同步` };
    },
    detailRows,
    /** 上传审阅确认后原地回流：替换记录、重置筛选，重新计算全部派生视图。 */
    refresh(input: {
      records: BillRecord[];
      snapshotId?: string;
      sourceType?: BillStoreState['source']['type'];
      today?: string;
    }): void {
      state.records = input.records.map((record, index) => ({
        ...record,
        __id: record.__id || `bill-${index + 1}`,
        flowLog: Array.isArray(record.flowLog) ? record.flowLog : []
      }));
      seq = state.records.length;
      state.entityFilter = [];
      state.source = {
        type: input.sourceType ?? (input.records.length ? 'review-dataset' : 'empty'),
        snapshotId: input.snapshotId ?? state.source.snapshotId
      };
      if (input.today) state.today = input.today;
      emit({ type: 'refresh' });
    }
  };

  return store;
}
