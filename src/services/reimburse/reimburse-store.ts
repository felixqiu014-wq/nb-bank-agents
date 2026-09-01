// 付款审核统一数据 Store：报销单列表、状态过滤、人工覆盖判定、统计与导出数据。
// 与票据/融资 Store 同一模式：非响应式对象 + subscribe 事件，页面用 storeTick 联动重算。

import { runReimburseRules } from './reimburse-rules';
import type {
  HistoryInvoice,
  ReimburseClaim,
  ReimburseReview,
  ReimburseStats,
  ReimburseStatus,
  ReimburseStore,
  ReimburseStoreEvent,
  ReimburseStoreState
} from './reimburse-types';

export interface CreateReimburseStoreOptions {
  claims?: ReimburseClaim[];
  history?: HistoryInvoice[];
  snapshotId?: string;
  sourceType?: ReimburseStoreState['source']['type'];
  today?: string | number | Date;
}

function toDateKey(value: string | number | Date): string {
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  const date = value instanceof Date ? value : new Date(value);
  const pad = (item: number): string => String(item).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function createReimburseStore(options: CreateReimburseStoreOptions = {}): ReimburseStore {
  const state: ReimburseStoreState = {
    source: {
      type: options.sourceType ?? (options.claims?.length ? 'review-dataset' : 'empty'),
      snapshotId: options.snapshotId || ''
    },
    claims: options.claims || [],
    history: options.history || [],
    filter: 'all',
    overrides: {},
    today: toDateKey(options.today ?? new Date())
  };
  const listeners = new Set<(state: ReimburseStoreState, event: ReimburseStoreEvent) => void>();

  function emit(event: ReimburseStoreEvent): void {
    listeners.forEach(listener => listener(state, event));
  }

  function effectiveStatus(claim: ReimburseClaim): ReimburseStatus {
    return state.overrides[claim.__id] || runReimburseRules(claim, state.history).status;
  }

  function getStats(): ReimburseStats {
    const counts = { pass: 0, warn: 0, reject: 0 };
    state.claims.forEach(claim => {
      counts[effectiveStatus(claim)] += 1;
    });
    return {
      totalCount: state.claims.length,
      totalAmount: state.claims.reduce((sum, claim) => sum + (claim.amount || 0), 0),
      passCount: counts.pass,
      warnCount: counts.warn,
      rejectCount: counts.reject
    };
  }

  const store: ReimburseStore = {
    getState: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    setFilter(filter) {
      state.filter = filter;
      emit({ type: 'filter-change' });
    },
    setOverride(claimId, status) {
      state.overrides[claimId] = status;
      emit({ type: 'override-change' });
    },
    deleteOverride(claimId) {
      delete state.overrides[claimId];
      emit({ type: 'override-change' });
    },
    effectiveStatus,
    isOverridden(claimId) {
      return Boolean(state.overrides[claimId]);
    },
    filteredClaims() {
      return state.claims.filter(claim => state.filter === 'all' || effectiveStatus(claim) === state.filter);
    },
    getClaim(id) {
      return state.claims.find(claim => claim.__id === id);
    },
    reviewOf(claim) {
      return runReimburseRules(claim, state.history);
    },
    getStats,
    exportRows() {
      return state.claims.map(claim => {
        const review = runReimburseRules(claim, state.history);
        const invoiceTotal = claim.invoices.reduce((sum, invoice) => sum + invoice.total, 0);
        return [
          claim.claimId,
          claim.person,
          claim.dept,
          claim.item,
          claim.amount,
          claim.invoices.length,
          invoiceTotal,
          claim.payment.no,
          claim.payment.amount,
          STATUS_LABELS[effectiveStatus(claim)],
          review.action.text,
          claim.note || ''
        ];
      });
    },
    refresh(input) {
      state.claims = input.claims;
      state.history = input.history;
      state.filter = 'all';
      state.overrides = {};
      state.source = {
        type: input.sourceType ?? (input.claims.length ? 'review-dataset' : 'empty'),
        snapshotId: input.snapshotId ?? state.source.snapshotId
      };
      if (input.today) state.today = input.today;
      emit({ type: 'refresh' });
    }
  };

  return store;
}

/** 复核结论标签（列表/导出用）。 */
export const STATUS_LABELS: Record<ReimburseStatus, string> = {
  pass: '复核通过',
  warn: '存疑',
  reject: '已打回'
};

export type { ReimburseReview };
