// 融资管理统一数据 Store：页面修改写入 overrides，上传快照保持只读。
//
// 职责边界（疑点 2 拆分后）：
//  - 状态容器与 CRUD（updateField/overwriteRows/addRow/removeRow）
//  - LPR/LIBOR 管理、报告草稿、主体筛选（setEntityFilter）
//  - 持久化（loadOverrides/applyOverrides）与订阅
//  - refreshDerived / refreshFromModel（内部委托派生计算与台账装配）
// 派生计算见 financing-derivations.ts（纯函数 buildFinancingDerivations），
// 台账行装配见 financing-ledger-model.ts（modelRows）。

import { localFinancingRepository, financingSnapshotId } from './local-financing-repository';
import { isRecord } from '../../utils/coerce';
import { FINANCING_LEDGER_CORE_FIELDS } from './financing-ledger-template';
import {
  buildFinancingDerivations,
  clone,
  formatCell,
  normalizeRows,
  numberValue,
  text
} from './financing-derivations';
import { modelRows } from './financing-ledger-model';
import type { FinancingRepository } from './financing-repository';
import type {
  FinancingColumn,
  FinancingDomainModel,
  FinancingLedger,
  FinancingLedgerConfig,
  FinancingLiborCurrent,
  FinancingLprCurrent,
  FinancingLprState,
  FinancingRow,
  FinancingStore,
  FinancingStoreEvent,
  FinancingStoreState
} from '../../types/financing';

export interface CreateFinancingStoreOptions {
  tabs?: Record<string, FinancingLedgerConfig>;
  repository?: FinancingRepository;
  snapshotId?: string;
  model?: FinancingDomainModel | null;
  dataset?: Record<string, unknown> | null;
  lpr?: Partial<FinancingLprState>;
  sourceType?: FinancingStoreState['source']['type'];
  today?: string | number | Date;
}

interface FinancingOverrides {
  sourceConfirmedAt?: string;
  snapshotId?: string;
  ledgers?: Record<string, FinancingRow[]>;
  lpr?: Partial<FinancingLprState>;
  reportDraft?: string;
}

const OVERRIDE_KEY = 'bon_financing_overrides_v3';
const CORE_FIELDS: Record<string, string[]> = { ...FINANCING_LEDGER_CORE_FIELDS };

export function createFinancingStore(options: CreateFinancingStoreOptions = {}): FinancingStore {
  const tabs = clone(options.tabs || {});
  const repository = options.repository || localFinancingRepository;
  const model = options.model || null;
  const modelRowsByLedger = modelRows(model, tabs);
  const ledgers: Record<string, FinancingLedger> = {};

  Object.keys(tabs).forEach(key => {
    const config = tabs[key];
    const rows = modelRowsByLedger[key]?.length
      ? modelRowsByLedger[key]
      : options.sourceType === 'empty' || options.sourceType === 'review-dataset'
        ? []
        : config.rows;
    ledgers[key] = {
      label: config.label || key,
      fileName: config.fileName || config.label || key,
      columns: clone(config.columns),
      rows: normalizeRows(rows, config.columns, key)
    };
  });

  const initialLpr = options.lpr;
  const state: FinancingStoreState = {
    version: 1,
    source: {
      type: options.sourceType || (model ? 'review-dataset' : 'empty'),
      snapshotId: text(options.snapshotId)
        || (options.sourceType === 'review-dataset' ? financingSnapshotId(text(options.dataset?.confirmedAt)) : ''),
      confirmedAt: text(options.dataset?.confirmedAt),
      dataset: clone(options.dataset || null)
    },
    ledgers,
    lpr: {
      current: {
        date: initialLpr?.current?.date || '',
        y1: initialLpr?.current?.y1 || '',
        y5: initialLpr?.current?.y5 || ''
      },
      history: clone(initialLpr?.history || []),
      libor: {
        current: {
          date: initialLpr?.libor?.current?.date || '',
          on1m: initialLpr?.libor?.current?.on1m || '',
          on3m: initialLpr?.libor?.current?.on3m || '',
          on6m: initialLpr?.libor?.current?.on6m || '',
          on12m: initialLpr?.libor?.current?.on12m || ''
        },
        history: clone(initialLpr?.libor?.history || [])
      }
    },
    reportDraft: '',
    entityFilter: []
  };

  const overrides = state.source.type === 'review-dataset'
    ? loadOverrides(repository, state.source.snapshotId, state.source.confirmedAt)
    : {};
  applyOverrides(state, overrides);
  const listeners = new Set<(state: FinancingStoreState, event: FinancingStoreEvent) => void>();

  function notify(event: FinancingStoreEvent): void {
    listeners.forEach(listener => {
      try {
        listener(state, event);
      } catch (error) {
        console.error('[融资 Store] 监听器执行失败', error);
      }
    });
  }

  function persist(preserveReportDraft = false): void {
    if (!preserveReportDraft) state.reportDraft = '';
    if (state.source.type !== 'review-dataset' || !state.source.snapshotId) return;
    repository.saveRevision({
      revisionId: `revision-${state.source.snapshotId}-${Date.now()}`,
      snapshotId: state.source.snapshotId,
      baseRevision: 1,
      sourceConfirmedAt: state.source.confirmedAt,
      changedAt: new Date().toISOString(),
      changedBy: 'local-user',
      reason: '页面人工编辑',
      state: {
        ledgers: Object.fromEntries(
          Object.entries(state.ledgers).map(([key, ledger]) => [key, ledger.rows])
        ),
        lpr: state.lpr,
        reportDraft: state.reportDraft
      }
    });
  }

  function findRow(ledger: string, id: unknown): FinancingRow | undefined {
    return state.ledgers[ledger]?.rows.find(row => row.__id === String(id));
  }

  function columnsFor(ledger: string, view = 'all'): FinancingColumn[] {
    const current = state.ledgers[ledger];
    if (!current) return [];
    if (view !== 'core') return current.columns;
    const allowed = new Set(CORE_FIELDS[ledger] || current.columns.map(column => column.key));
    return current.columns.filter(column => allowed.has(column.key));
  }

  function getLedger(ledger: string, view = 'all'): FinancingLedger & { allColumns: FinancingColumn[] } {
    const current = state.ledgers[ledger] || {
      label: ledger,
      fileName: ledger,
      columns: [],
      rows: []
    };
    return {
      label: current.label,
      fileName: current.fileName,
      columns: columnsFor(ledger, view),
      allColumns: current.columns,
      rows: current.rows.filter(entityAllowed)
    };
  }

  function updateField(
    ledger: string,
    id: string,
    key: string,
    value: unknown,
    updateOptions: { silent?: boolean } = {}
  ): boolean {
    const row = findRow(ledger, id);
    if (!row) return false;
    const column = state.ledgers[ledger]?.columns.find(item => item.key === key);
    row[key] = column?.type === 'num'
      ? value === '' || value === '--' ? null : numberValue(value, 0)
      : String(value ?? '').trim();
    if (ledger === 'credit' && (key === 'creditLimit' || key === 'creditUsed')) {
      row.creditRemain = Math.max(0, numberValue(row.creditLimit) - numberValue(row.creditUsed));
    }
    if (!updateOptions.silent) {
      persist();
      notify({ type: 'update', ledger, id: row.__id, key });
    }
    return true;
  }

  function overwriteRows(ledger: string, rows: FinancingRow[]): void {
    const target = state.ledgers[ledger];
    if (!target) return;
    target.rows = normalizeRows(rows, target.columns, ledger);
    persist();
    notify({ type: 'overwrite', ledger });
  }

  function addRow(ledger: string, row: FinancingRow): FinancingRow | null {
    const target = state.ledgers[ledger];
    if (!target) return null;
    const index = target.rows.length + 1;
    const normalized = normalizeRows([{
      ...row,
      __id: row.__id || `${ledger}-${Date.now()}-${index}`
    }], target.columns, ledger)[0];
    target.rows.push(normalized);
    persist();
    notify({ type: 'add', ledger, id: normalized.__id });
    return normalized;
  }

  function removeRow(ledger: string, id: string): FinancingRow | null {
    const target = state.ledgers[ledger];
    if (!target) return null;
    const index = target.rows.findIndex(row => row.__id === String(id));
    if (index < 0) return null;
    const removed = target.rows.splice(index, 1)[0];
    persist();
    notify({ type: 'remove', ledger, id: removed.__id });
    return removed;
  }

  function setLprCurrent(patch: Partial<FinancingLprCurrent>): void {
    state.lpr.current = { ...state.lpr.current, ...patch };
    persist();
    notify({ type: 'lpr-edit' });
  }

  function updateLprCurrent(
    next: Partial<FinancingLprCurrent> & { y1?: string | number; y5?: string | number }
  ): void {
    const previous = clone(state.lpr.current);
    if (previous.date || previous.y1 || previous.y5) {
      state.lpr.history.unshift([previous.date, previous.y1, previous.y5, '上一执行利率，自动归档']);
    }
    state.lpr.current = {
      date: next.date || previous.date,
      y1: `${numberValue(next.y1).toFixed(2)}%`,
      y5: `${numberValue(next.y5).toFixed(2)}%`
    };
    persist();
    notify({ type: 'lpr-update' });
  }

  function updateLprHistory(index: number, row: unknown[]): void {
    if (!state.lpr.history[index]) return;
    state.lpr.history[index] = [0, 1, 2, 3].map(position => text(row[position]));
    persist();
    notify({ type: 'lpr-history-update', index });
  }

  /* ---------- F-12 LIBOR 外币利率 ---------- */
  function setLiborCurrent(patch: Partial<FinancingLiborCurrent>): void {
    state.lpr.libor.current = { ...state.lpr.libor.current, ...patch };
    persist();
    notify({ type: 'libor-update' });
  }

  function replaceLibor(current: FinancingLiborCurrent, history: string[][]): void {
    state.lpr.libor.current = {
      date: text(current.date),
      on1m: text(current.on1m),
      on3m: text(current.on3m),
      on6m: text(current.on6m),
      on12m: text(current.on12m)
    };
    state.lpr.libor.history = (history || [])
      .filter(Array.isArray)
      .map(row => row.map(item => text(item)));
    persist();
    notify({ type: 'libor-update' });
  }

  function updateLiborHistory(index: number, row: unknown[]): void {
    if (!state.lpr.libor.history[index]) return;
    state.lpr.libor.history[index] = [0, 1, 2, 3, 4, 5].map(position => text(row[position]));
    persist();
    notify({ type: 'libor-history-update', index });
  }

  function getReportDraft(): string {
    return state.reportDraft;
  }

  function setReportDraft(value: string): void {
    state.reportDraft = String(value || '');
    persist(true);
    notify({ type: 'report-draft-update' });
  }

  /* ---------- F-01 主体筛选 ---------- */
  /** 判断某行是否属于当前选中的主体范围。
   *  - 常规行：直接取 entity/unit/issuer/creditEntity
   *  - 还款计划行：无主体字段，通过 loanId 关联到贷款行取主体（数据联动关键）
   */
  function rowEntity(row: FinancingRow): string {
    return text(row.entity ?? row.unit ?? row.issuer ?? row.creditEntity);
  }

  function entityAllowed(row: FinancingRow): boolean {
    if (!state.entityFilter.length) return true;
    let entity = rowEntity(row);
    // 还款计划：通过 loanId/contractNo 关联贷款行取主体
    if (!entity && row.loanId != null) {
      const loan = (state.ledgers.loans?.rows || []).find(item =>
        text(item.__id) === text(row.loanId)
        || text(item.contractNo) === text(row.loanId)
        || text(item.id) === text(row.loanId)
        || text(item.sourceRecord?.financingBusinessNo) === text(row.loanId)
        || text(item.sourceRecord?.contractNo) === text(row.loanId)
      );
      if (loan) entity = rowEntity(loan);
    }
    return state.entityFilter.includes(entity);
  }

  function setEntityFilter(ids: string[]): void {
    state.entityFilter = Array.isArray(ids) ? ids.filter(Boolean) : [];
    notify({ type: 'entity-filter', ids: state.entityFilter });
  }

  /** F-04 台账手动调整后点「刷新」：通知所有派生视图（图表/卡片）同步重算。 */
  function refreshDerived(): void {
    notify({ type: 'refresh' });
  }

  function getToday(): Date {
    const today = new Date(options.today || new Date());
    today.setHours(0, 0, 0, 0);
    return today;
  }

  // 派生计算：纯函数层只读 state，注入与状态相关的 helper。
  const derived = buildFinancingDerivations(state, { entityAllowed, getToday });

  function refreshFromModel(
    nextModel: FinancingDomainModel | null,
    nextDataset: Record<string, unknown> | null = null,
    nextSourceType: FinancingStoreState['source']['type'] = nextModel ? 'review-dataset' : 'empty',
    nextLpr?: Partial<FinancingLprState>,
    nextSnapshotId = ''
  ): void {
    // 上传确认回流：用新模型原地重建各台账，保留页面已持有的列配置。
    const nextRowsByLedger = modelRows(nextModel, tabs);
    Object.keys(tabs).forEach(key => {
      const config = tabs[key];
      const current = state.ledgers[key];
      const columns = current?.columns || clone(config.columns);
      state.ledgers[key] = {
        label: current?.label || config.label || key,
        fileName: current?.fileName || config.fileName || config.label || key,
        columns,
        rows: normalizeRows(nextRowsByLedger[key] || [], columns, key)
      };
    });
    state.source = {
      type: nextSourceType,
      snapshotId: nextSnapshotId
        || (nextSourceType === 'review-dataset' ? financingSnapshotId(text(nextDataset?.confirmedAt)) : ''),
      confirmedAt: text(nextDataset?.confirmedAt),
      dataset: clone(nextDataset)
    };
    if (nextLpr?.current) state.lpr.current = clone(nextLpr.current);
    if (nextLpr?.history) state.lpr.history = clone(nextLpr.history);
    if (nextLpr?.libor) state.lpr.libor = clone(nextLpr.libor);
    state.reportDraft = '';
    // 同一次确认数据的手动覆盖（台账修改、LPR 修改、报告草稿）继续生效。
    applyOverrides(state, nextSourceType === 'review-dataset'
      ? loadOverrides(repository, state.source.snapshotId, state.source.confirmedAt)
      : {});
    notify({ type: 'refresh' });
  }

  function subscribe(
    listener: (state: FinancingStoreState, event: FinancingStoreEvent) => void
  ): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
  }

  return {
    getState: () => state,
    getLedger,
    getKpis: derived.getKpis,
    getAlerts: derived.getAlerts,
    getFinanceCards: derived.getFinanceCards,
    getBankExposure: derived.getBankExposure,
    getBankBalanceDistribution: derived.getBankBalanceDistribution,
    getEntityDistribution: derived.getEntityDistribution,
    getCreditDistribution: derived.getCreditDistribution,
    getInterest: derived.getInterest,
    getMaturityDistribution: derived.getMaturityDistribution,
    getFinancingProducts: derived.getFinancingProducts,
    getCreditSummary: derived.getCreditSummary,
    getLpr: () => state.lpr,
    formatCell,
    updateField,
    overwriteRows,
    addRow,
    removeRow,
    setLprCurrent,
    updateLprCurrent,
    updateLprHistory,
    setLiborCurrent,
    replaceLibor,
    updateLiborHistory,
    getReportDraft,
    setReportDraft,
    setEntityFilter,
    refreshDerived,
    refreshFromModel,
    subscribe,
    storageKey: OVERRIDE_KEY,
    repositoryKey: 'financing.local'
  };
}

function loadOverrides(
  repository: FinancingRepository,
  snapshotId: string,
  sourceConfirmedAt: string
): FinancingOverrides {
  if (!snapshotId) return {};
  const revision = repository.loadRevision(snapshotId);
  if (!revision) return {};
  if (
    revision.sourceConfirmedAt
    && sourceConfirmedAt
    && revision.sourceConfirmedAt !== sourceConfirmedAt
  ) return {};
  return {
    snapshotId: revision.snapshotId,
    sourceConfirmedAt: revision.sourceConfirmedAt || sourceConfirmedAt,
    ledgers: normalizeOverrideLedgers(revision.state.ledgers),
    lpr: normalizeOverrideLpr(revision.state.lpr),
    reportDraft: typeof revision.state.reportDraft === 'string' ? revision.state.reportDraft : ''
  };
}

function applyOverrides(state: FinancingStoreState, overrides: FinancingOverrides): void {
  Object.entries(overrides.ledgers || {}).forEach(([ledger, rows]) => {
    const target = state.ledgers[ledger];
    if (!target) return;
    const byId = new Map(rows.map(row => [text(row.__id || row.id), row]));
    const baseIds = new Set(target.rows.map(row => text(row.__id)));
    target.rows = target.rows.map(row => {
      const override = byId.get(text(row.__id));
      if (!override) return row;
      const merged = { ...row, ...clone(override), __id: row.__id };
      // 覆盖行可能来自旧版修订（未保存分类字段）：从来源快照兜底恢复，
      // 确保外币贷款/押汇/国际证仍能参与产品台账外币分组。
      if (!text(merged.category)) {
        const source = isRecord(merged.sourceRecord) ? merged.sourceRecord : {};
        merged.category = text(source.financingType || source.bizType || source.instrumentType || source.category) || merged.category;
      }
      return merged;
    });
    rows
      .filter(row => !baseIds.has(text(row.__id || row.id)))
      .forEach(row => target.rows.push(clone(row)));
  });
  if (overrides.lpr?.current) {
    state.lpr.current = { ...state.lpr.current, ...overrides.lpr.current };
  }
  if (overrides.lpr?.history) state.lpr.history = clone(overrides.lpr.history);
  if (overrides.lpr?.libor) {
    if (overrides.lpr.libor.current) {
      state.lpr.libor.current = { ...state.lpr.libor.current, ...overrides.lpr.libor.current };
    }
    if (overrides.lpr.libor.history) state.lpr.libor.history = clone(overrides.lpr.libor.history);
  }
  if (typeof overrides.reportDraft === 'string') state.reportDraft = overrides.reportDraft;
}

function normalizeOverrideLedgers(value: unknown): Record<string, FinancingRow[]> | undefined {
  if (!isRecord(value)) return undefined;
  const result: Record<string, FinancingRow[]> = {};
  Object.entries(value).forEach(([key, rows]) => {
    if (!Array.isArray(rows)) return;
    result[key] = rows.filter(isRecord).map(row => ({ ...row }));
  });
  return result;
}

function normalizeOverrideLpr(value: unknown): Partial<FinancingLprState> | undefined {
  if (!isRecord(value)) return undefined;
  const result: Partial<FinancingLprState> = {};
  if (isRecord(value.current)) {
    result.current = {
      date: text(value.current.date),
      y1: text(value.current.y1),
      y5: text(value.current.y5)
    };
  }
  if (Array.isArray(value.history)) {
    result.history = value.history
      .filter(Array.isArray)
      .map(row => row.map(item => text(item)));
  }
  // F-12 LIBOR 外币利率
  if (isRecord(value.libor)) {
    const libor: FinancingLprState['libor'] = { current: {
      date: '', on1m: '', on3m: '', on6m: '', on12m: ''
    }, history: [] };
    if (isRecord(value.libor.current)) {
      libor.current = {
        date: text(value.libor.current.date),
        on1m: text(value.libor.current.on1m),
        on3m: text(value.libor.current.on3m),
        on6m: text(value.libor.current.on6m),
        on12m: text(value.libor.current.on12m)
      };
    }
    if (Array.isArray(value.libor.history)) {
      libor.history = value.libor.history
        .filter(Array.isArray)
        .map(row => row.map(item => text(item)));
    }
    result.libor = libor;
  }
  return result;
}
