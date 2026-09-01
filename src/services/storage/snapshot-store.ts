// 统一快照存储层：StoragePort 接口 + SnapshotCache 内存缓存层 + 启动预加载/旧数据迁移编排。
// 设计：页面同步读缓存（loadXxxSession 保持同步装配），持久层异步（IDB 优先、localStorage 回退），
// 生产可切换 HttpSnapshotStore（薄后端）而页面/缓存零改动。

import { createIndexedDBSnapshotStore } from './indexeddb-snapshot-store';
import { createLocalSnapshotStore } from './local-snapshot-store';

/* ---------- 领域模型（与设计文档 4 节一致） ---------- */

export interface SnapshotRecord {
  snapshotId: string;
  target: string;
  confirmedAt: string;
  baselineDate?: string;
  /** 业务数据（ReviewDataset 结构，由业务层归一化）。 */
  dataset: unknown;
  createdAt: string;
}

export interface RevisionRecord {
  revisionId: string;
  snapshotId: string;
  target: string;
  baseRevision: number;
  changedAt: string;
  changedBy: string;
  reason: string;
  state: unknown;
}

/** 存储端口：本地实现（IDB/localStorage）与未来 HTTP 实现共用的语义操作。 */
export interface SnapshotStore {
  ready(): Promise<void>;
  saveSnapshot(record: SnapshotRecord): Promise<void>;
  loadSnapshot(target: string): Promise<SnapshotRecord | null>;
  listSnapshots(target?: string): Promise<SnapshotRecord[]>;
  removeSnapshot(target: string): Promise<void>;
  saveRevision(record: RevisionRecord): Promise<void>;
  listRevisions(snapshotId: string): Promise<RevisionRecord[]>;
}

/* ---------- SnapshotCache 内存缓存层 ---------- */

/** 缓存条目来源：idb=启动预加载/持久层权威；session=会话内写入（localStorage 兜底同步）。 */
export type CacheOrigin = 'idb' | 'session';

export interface CachedSnapshot {
  record: SnapshotRecord;
  origin: CacheOrigin;
}

/**
 * 内存缓存层：同步读，启动时异步填充，写入后同步更新。
 * 供各 View 的同步装配（loadReviewDataset 等）直接命中，避免页面读路径变异步。
 */
export class SnapshotCache {
  private snapshots = new Map<string, CachedSnapshot>();
  private revisions = new Map<string, RevisionRecord[]>();
  /** 会话内最后一次业务写入的 target（saveReviewDataset 标记），供无 target 读取"最近一次确认"。 */
  lastWrittenTarget: string | null = null;

  /** 标记某 target 为"最近一次确认"（业务写入路径调用；启动预加载/兼容回填不改变该语义）。 */
  markWritten(target: string): void {
    this.lastWrittenTarget = target;
  }

  /** 读条目（含来源标记），未命中返回 null。 */
  peek(target: string): CachedSnapshot | null {
    return this.snapshots.get(target) ?? null;
  }

  /** 同步读：取 target 最新快照记录，未命中返回 null。 */
  get(target: string): SnapshotRecord | null {
    return this.snapshots.get(target)?.record ?? null;
  }

  /** 写入后同步更新缓存；同 target 覆盖为最新。 */
  set(record: SnapshotRecord, origin: CacheOrigin = 'session'): void {
    this.snapshots.set(record.target, { record, origin });
  }

  remove(target: string): void {
    this.snapshots.delete(target);
    if (this.lastWrittenTarget === target) this.lastWrittenTarget = null;
  }

  clear(): void {
    this.snapshots.clear();
    this.revisions.clear();
    this.lastWrittenTarget = null;
  }

  list(target?: string): SnapshotRecord[] {
    const records = [...this.snapshots.values()].map(entry => entry.record);
    return target ? records.filter(record => record.target === target) : records;
  }

  putRevision(record: RevisionRecord): void {
    const list = this.revisions.get(record.snapshotId) ?? [];
    this.revisions.set(record.snapshotId, [record, ...list]);
  }

  listRevisions(snapshotId: string): RevisionRecord[] {
    return this.revisions.get(snapshotId) ?? [];
  }
}

/** 全局单例缓存（应用进程内唯一）。 */
export const snapshotCache = new SnapshotCache();

/* ---------- 活动存储实现（启动预加载后指向 IDB；默认/回退为 localStorage） ---------- */

let activeStore: SnapshotStore | null = null;

/** 当前生效的持久层实现：main.ts 启动预加载后为 IDB；未初始化或不可用时为 localStorage。 */
export function getActiveStore(): SnapshotStore {
  if (!activeStore) activeStore = createLocalSnapshotStore();
  return activeStore;
}

export function setActiveStore(store: SnapshotStore): void {
  activeStore = store;
}

/* ---------- 场景清单 / 旧数据 key / 迁移标记 ---------- */

/** 上传审阅确认数据覆盖的场景（v3 六个智能体）。 */
export const SNAPSHOT_TARGETS = ['forecast', 'financing', 'analysis', 'audit', 'reimburse', 'bill'] as const;

/** 旧数据迁移完成标记（localStorage）。 */
export const MIGRATION_FLAG_KEY = 'bon_snapshot_migration_v1';

/** 旧 localStorage 确认数据 key 前缀（与 review-dataset-store 的 REVIEW_CONFIRMED_DATA_KEY_PREFIX 一致）。 */
export const LEGACY_DATASET_KEY_PREFIX = 'bon_review_confirmed_dataset_v3_';

/** 由业务数据集构造快照记录；snapshotId 以 target 为稳定键（单版本阶段，与旧数据 key 一一对应）。 */
export function buildSnapshotRecord(dataset: unknown, target = '', confirmedAt = ''): SnapshotRecord {
  const record = isRecord(dataset) ? dataset : {};
  const resolvedTarget =
    target || (typeof record.target === 'string' && record.target ? record.target : '');
  const resolvedConfirmedAt =
    confirmedAt ||
    (typeof record.confirmedAt === 'string' && record.confirmedAt ? record.confirmedAt : '') ||
    new Date().toISOString();
  return {
    snapshotId: resolvedTarget,
    target: resolvedTarget,
    confirmedAt: resolvedConfirmedAt,
    baselineDate: typeof record.baselineDate === 'string' ? record.baselineDate : undefined,
    dataset: record,
    createdAt: resolvedConfirmedAt
  };
}

/* ---------- 旧数据读取（不依赖 review-dataset-store，避免循环依赖） ---------- */

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** 读 localStorage 旧确认数据（bon_review_confirmed_dataset_v3_<target>），失败返回 null。 */
function readLegacyDataset(target: string, storage: Storage = window.localStorage): Record<string, unknown> | null {
  const raw = storage.getItem(`${LEGACY_DATASET_KEY_PREFIX}${target}`);
  if (!raw) return null;
  try {
    const value: unknown = JSON.parse(raw);
    return isRecord(value) ? value : null;
  } catch {
    return null;
  }
}

/** 读 localStorage 旧确认数据并包装为 SnapshotRecord；缺失或损坏返回 null。 */
function wrapLegacyDataset(target: string): SnapshotRecord | null {
  const dataset = readLegacyDataset(target);
  if (!dataset) return null;
  return buildSnapshotRecord(dataset, target);
}

/**
 * 解析同一 target 的两个来源（localStorage 兼容迁移源 vs IDB 持久层），按 confirmedAt 取较新记录：
 * - 仅 IDB 有 → 用 IDB（持久层权威）；
 * - 仅 localStorage 有 → 用 localStorage（兼容迁移源，回写 IDB 由调用方决定）；
 * - 两者都有 → 按 confirmedAt（createdAt 兜底，ISO 字典序即时间序）取较新者；
 *   时间戳缺失或相等时以 IDB 为准——旧 localStorage 绝不覆盖较新的 IDB 数据。
 */
export function resolveSnapshotSource(
  local: SnapshotRecord | null,
  idb: SnapshotRecord | null
): { record: SnapshotRecord; origin: CacheOrigin } | null {
  if (!local) return idb ? { record: idb, origin: 'idb' } : null;
  if (!idb) return { record: local, origin: 'session' };
  const localAt = local.confirmedAt || local.createdAt;
  const idbAt = idb.confirmedAt || idb.createdAt;
  if (localAt && idbAt && localAt > idbAt) return { record: local, origin: 'session' };
  return { record: idb, origin: 'idb' };
}

/** 读取迁移完成标记（version=1 表示旧数据已搬入 IDB，幂等跳过全量迁移）。 */
function readMigrationFlag(): boolean {
  try {
    const raw = window.localStorage.getItem(MIGRATION_FLAG_KEY);
    if (!raw) return false;
    const value: unknown = JSON.parse(raw);
    return isRecord(value) && value.version === 1;
  } catch {
    return false;
  }
}

/** 扫描 localStorage 中全部旧确认数据 key 对应的 target。 */
function scanLegacyTargets(storage: Storage = window.localStorage): string[] {
  const targets: string[] = [];
  for (let index = 0; index < storage.length; index++) {
    const key = storage.key(index);
    if (key && key.startsWith(LEGACY_DATASET_KEY_PREFIX)) {
      targets.push(key.slice(LEGACY_DATASET_KEY_PREFIX.length));
    }
  }
  return targets;
}

function withTimeout<T>(promise: Promise<T>, timeoutMs: number, message: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(message)), timeoutMs);
    promise.then(
      value => { clearTimeout(timer); resolve(value); },
      error => { clearTimeout(timer); reject(error); }
    );
  });
}

/* ---------- 启动预加载 + 旧数据迁移 ---------- */

export interface InitSnapshotStoreOptions {
  /** IDB open 超时保护（毫秒），避免异常浏览器挂起阻塞首屏。 */
  timeoutMs?: number;
  /** 测试注入：自定义持久层实现；默认 createIndexedDBSnapshotStore（无 IDB 环境自动回退 localStorage）。 */
  storeFactory?: () => SnapshotStore;
}

/**
 * 启动预加载（main.ts 在 mount 前注册）：
 * 1. await IDB open，成功则切换到 IDB 持久层；失败回退 localSnapshotStore（localStorage）。
 * 2. 旧数据迁移：扫描 localStorage 的 bon_review_confirmed_dataset_v3_* 搬入 IDB（幂等，仅首次），
 *    按 confirmedAt 取新，旧 localStorage 不覆盖较新 IDB。
 * 3. 各场景快照读入内存缓存（local 与 IDB 取新；IDB 为持久层权威）。
 */
export async function initSnapshotStore(options: InitSnapshotStoreOptions = {}): Promise<void> {
  const { timeoutMs = 3000, storeFactory } = options;
  let idbOk = false;
  try {
    const idbStore = storeFactory ? storeFactory() : createIndexedDBSnapshotStore();
    await withTimeout(idbStore.ready(), timeoutMs, 'IndexedDB 打开超时');
    setActiveStore(idbStore);
    idbOk = true;
  } catch (error) {
    console.warn('[snapshot-store] IndexedDB 不可用，回退 localStorage：', error);
    setActiveStore(createLocalSnapshotStore());
  }

  const store = getActiveStore();

  if (idbOk) {
    const migrated = await migrateLegacyToIdb(store);
    try {
      window.localStorage.setItem(
        MIGRATION_FLAG_KEY,
        JSON.stringify({ version: 1, migratedAt: new Date().toISOString(), count: migrated })
      );
    } catch { /* 标记写失败不影响功能 */ }
  }

  await preloadSnapshots(store, idbOk);
}

/**
 * 迁移：把 localStorage 旧确认数据搬入 IDB（每条以 target 为 snapshotId）。
 * - 幂等：MIGRATION_FLAG_KEY（version=1）已标记时跳过全量扫描，避免重复回写；
 * - 逐 target 按 confirmedAt 取新：仅当 localStorage 较新或 IDB 缺失时才写入，
 *   旧 localStorage 仅作为兼容迁移源，绝不覆盖较新的 IDB 数据。
 */
async function migrateLegacyToIdb(store: SnapshotStore): Promise<number> {
  if (readMigrationFlag()) return 0;
  const targets = scanLegacyTargets();
  let count = 0;
  for (const target of targets) {
    const local = wrapLegacyDataset(target);
    if (!local) continue;
    let idb: SnapshotRecord | null = null;
    try {
      idb = await store.loadSnapshot(target);
    } catch (error) {
      console.warn(`[snapshot-store] 迁移读取 IDB 失败（${target}）：`, error);
      continue;
    }
    const resolved = resolveSnapshotSource(local, idb);
    // 仅 localStorage 较新（或 IDB 缺失）时才迁入，IDB 较新则保留不动。
    if (!resolved || resolved.origin !== 'session') continue;
    try {
      await store.saveSnapshot(resolved.record);
      count++;
    } catch (error) {
      console.warn(`[snapshot-store] 旧数据迁移失败（${target}）：`, error);
    }
  }
  return count;
}

/**
 * 预加载：各场景快照读入缓存。
 * - IDB 可用：local 与 IDB 按 confirmedAt 取新进缓存；local 较新时回写 IDB 保持持久层一致，
 *   绝不因 localStorage 残留旧数据而覆盖较新的 IDB（IDB 为持久层权威）。
 * - IDB 不可用（回退 local store）：localStorage 即持久层，直接入缓存（session 来源）。
 */
async function preloadSnapshots(store: SnapshotStore, useIdb: boolean): Promise<void> {
  for (const target of SNAPSHOT_TARGETS) {
    const local = wrapLegacyDataset(target);
    if (!useIdb) {
      if (local) snapshotCache.set(local, 'session');
      continue;
    }
    let idb: SnapshotRecord | null = null;
    try {
      idb = await store.loadSnapshot(target);
    } catch (error) {
      console.warn(`[snapshot-store] 快照预加载失败（${target}）：`, error);
    }
    const resolved = resolveSnapshotSource(local, idb);
    if (!resolved) continue;
    snapshotCache.set(resolved.record, resolved.origin);
    // local 较新（双写阶段）回写 IDB 保持持久层一致。
    if (resolved.origin === 'session') {
      await store.saveSnapshot(resolved.record).catch(() => { /* 回写失败由 localStorage 兜底 */ });
    }
  }
}
