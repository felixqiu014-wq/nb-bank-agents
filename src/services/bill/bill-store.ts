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

/**
 * 承兑人决定归类（客户核心诉求）：按承兑人名称关键词判定票据类型。
 * - 含「银行」字样（承兑行）→ 银行承兑汇票
 * - 含「财务」字样（财务公司）→ 财务公司承兑汇票
 * - 其余企业名 → 商业承兑汇票
 * 空承兑人无判定依据时默认银承（与历史兜底一致）。
 */
export function classifyBillType(acceptorName: string | undefined | null): BillType {
  const name = String(acceptorName || '').trim();
  if (!name) return 'bank';
  if (name.includes('银行')) return 'bank';
  if (name.includes('财务')) return 'finance';
  return 'commercial';
}

/**
 * 台账 23 字段（对齐 PRD docx 表格 4 顺序）。
 * 三类票据（银承 / 商承 / 财司票）抬头完全一致，唯一区别是承兑人决定归类到哪张表，
 * 因此 3 个 Tab 共用同一份字段定义，保证表头与导出列完全一致。
 */
export function billLedgerFields(record: BillRecord, today: string): Array<{ label: string; value: string }> {
  const entries: Array<[string, string | number | undefined]> = [
    ['持票主体', record.holder],
    ['票据号码', record.billNo],
    ['票面金额(元)', record.amount ? record.amount.toLocaleString('zh-CN') : ''],
    ['出票日期', record.issueDate],
    ['到期日期', record.dueDate],
    ['票据期限(天)', billTermDays(record)],
    ['出票人全称', record.drawerName],
    ['出票人账号', record.drawerAccount],
    ['出票人开户银行', record.drawerBank],
    ['收款人全称', record.payeeName],
    ['收款人账号', record.payeeAccount],
    ['承兑人', record.acceptorName],
    ['收票日期', record.receiveDate],
    ['关联业务单号', record.bizOrderNo],
    ['票据状态', BILL_STATUS_LABELS[effectiveStatus(record, today)]],
    ['处理方式', record.handleMethod],
    ['背书人', record.endorser],
    ['被背书人', record.endorsee],
    ['贴现日期', record.discountDate],
    ['贴现银行', record.discountBank],
    ['托收日期', record.collectionDate],
    ['兑付日期', record.paidDate],
    ['备注', record.remark]
  ];
  return entries.map(([label, value]) => ({ label, value: value === undefined || value === null ? '' : String(value) }));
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

  function detailRows(kind: BillCardKey): BillRecord[] {
    const rows = state.records.filter(matchesFilter);
    switch (kind) {
      case 'holdingCount':
      case 'holdingAmount':
        return rows.filter(record => record.status !== 'paid');
      case 'monthDueCount':
      case 'monthDueAmount':
        return rows.filter(record => isMonth(record.dueDate, currentMonth()));
      // 待兑付口径：本月到期且未兑付 / 未背书 / 未贴现（与统计卡 getStats 的 pending 口径一致）
      case 'monthPendingAmount':
        return rows.filter(record =>
          isMonth(record.dueDate, currentMonth()) &&
          !['paid', 'endorsed', 'discounted'].includes(record.status)
        );
      case 'overdueCount':
        return rows.filter(record => effectiveStatus(record, state.today) === 'overdue');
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
