// 统一快照存储层：SnapshotCache 内存缓存 + buildSnapshotRecord + initSnapshotStore 回退编排。

import { beforeEach, describe, expect, it } from 'vitest';
import {
  buildSnapshotRecord,
  initSnapshotStore,
  MIGRATION_FLAG_KEY,
  resolveSnapshotSource,
  snapshotCache,
  type RevisionRecord,
  type SnapshotRecord,
  type SnapshotStore
} from './snapshot-store';

function makeSnapshot(target = 'bill', confirmedAt = '2026-08-17T09:00:00.000Z'): SnapshotRecord {
  return buildSnapshotRecord(
    { target, confirmedAt, tables: [{ tableId: 'billLedger', records: [{ id: 'r1' }] }] },
    target
  );
}

function makeRevision(snapshotId = 'bill', revisionId = 'rev-1'): RevisionRecord {
  return {
    revisionId,
    snapshotId,
    target: 'bill',
    baseRevision: 1,
    changedAt: '2026-08-18T00:00:00.000Z',
    changedBy: 'tester',
    reason: '单测',
    state: { ledgers: {} }
  };
}

describe('SnapshotCache', () => {
  beforeEach(() => snapshotCache.clear());

  it('同步读写：set 后 get 立即命中', () => {
    const record = makeSnapshot();
    snapshotCache.set(record, 'idb');
    expect(snapshotCache.get('bill')).toEqual(record);
    expect(snapshotCache.get('missing')).toBeNull();
  });

  it('peek 返回带来源标记的条目', () => {
    snapshotCache.set(makeSnapshot(), 'idb');
    expect(snapshotCache.peek('bill')?.origin).toBe('idb');
    expect(snapshotCache.peek('bill')?.record.target).toBe('bill');
  });

  it('同 target 覆盖为最新，remove/clear 后失效', () => {
    snapshotCache.set(makeSnapshot('bill', '2026-08-17T00:00:00.000Z'));
    const newer = makeSnapshot('bill', '2026-08-18T00:00:00.000Z');
    snapshotCache.set(newer);
    expect(snapshotCache.get('bill')?.confirmedAt).toBe('2026-08-18T00:00:00.000Z');

    snapshotCache.remove('bill');
    expect(snapshotCache.get('bill')).toBeNull();

    snapshotCache.set(makeSnapshot('bill'));
    snapshotCache.set(makeSnapshot('financing'));
    snapshotCache.clear();
    expect(snapshotCache.list()).toHaveLength(0);
  });

  it('list 支持按 target 过滤，revision 读写', () => {
    snapshotCache.set(makeSnapshot('bill'));
    snapshotCache.set(makeSnapshot('financing'));
    expect(snapshotCache.list('bill')).toHaveLength(1);
    expect(snapshotCache.list()).toHaveLength(2);

    snapshotCache.putRevision(makeRevision());
    expect(snapshotCache.listRevisions('bill')).toHaveLength(1);
    expect(snapshotCache.listRevisions('other')).toHaveLength(0);
  });
});

describe('buildSnapshotRecord', () => {
  it('从数据集推导 target/confirmedAt，snapshotId 以 target 为稳定键', () => {
    const record = buildSnapshotRecord(
      { target: 'audit', confirmedAt: '2026-08-01T00:00:00.000Z', baselineDate: '2026-08-01' }
    );
    expect(record.snapshotId).toBe('audit');
    expect(record.target).toBe('audit');
    expect(record.confirmedAt).toBe('2026-08-01T00:00:00.000Z');
    expect(record.baselineDate).toBe('2026-08-01');
    expect(record.createdAt).toBe('2026-08-01T00:00:00.000Z');
  });

  it('缺失字段时兜底推导，非对象数据不抛错', () => {
    const record = buildSnapshotRecord(null, 'forecast');
    expect(record.target).toBe('forecast');
    expect(record.confirmedAt).toBeTruthy();
    expect(record.dataset).toEqual({});
  });
});

describe('initSnapshotStore（无 IndexedDB 环境回退 localStorage）', () => {
  beforeEach(() => {
    localStorage.clear();
    snapshotCache.clear();
  });

  it('jsdom 无 indexedDB 时回退 local store，预加载把 localStorage 旧数据读入缓存', async () => {
    // 直接写旧 localStorage key（等价于历史版本的确认数据）
    localStorage.setItem('bon_review_confirmed_dataset_v3_bill', JSON.stringify({
      target: 'bill',
      confirmedAt: '2026-08-17T09:00:00.000Z',
      tables: [{ tableId: 'billLedger', records: [{ id: 'legacy-1' }] }]
    }));

    await initSnapshotStore();

    // 预加载后缓存命中（origin=session，localStorage 为真相源）
    expect(snapshotCache.get('bill')?.dataset).toMatchObject({ target: 'bill' });
    expect(snapshotCache.get('bill')?.target).toBe('bill');
    // 无 IDB 时不写迁移标记（迁移仅面向 IDB 持久层）
    expect(localStorage.getItem(MIGRATION_FLAG_KEY)).toBeNull();
  });

  it('预加载不覆盖无旧数据的场景缓存状态', async () => {
    await initSnapshotStore();
    expect(snapshotCache.get('forecast')).toBeNull();
  });
});

/* ---------- 内存 SnapshotStore（模拟 IDB 持久层，供 storeFactory 注入） ---------- */

function createMemoryStore(initial: SnapshotRecord[] = []): SnapshotStore {
  const snapshots = new Map<string, SnapshotRecord>();
  const revisions = new Map<string, RevisionRecord[]>();
  initial.forEach(record => snapshots.set(record.snapshotId, record));
  return {
    async ready(): Promise<void> {},
    async saveSnapshot(record: SnapshotRecord): Promise<void> {
      snapshots.set(record.snapshotId, record);
    },
    async loadSnapshot(target: string): Promise<SnapshotRecord | null> {
      return snapshots.get(target) ?? null;
    },
    async listSnapshots(target?: string): Promise<SnapshotRecord[]> {
      const records = [...snapshots.values()].filter(record => !target || record.target === target);
      return records.sort((a, b) => (a.confirmedAt < b.confirmedAt ? 1 : -1));
    },
    async removeSnapshot(target: string): Promise<void> {
      snapshots.delete(target);
    },
    async saveRevision(record: RevisionRecord): Promise<void> {
      revisions.set(record.snapshotId, [record, ...(revisions.get(record.snapshotId) ?? [])]);
    },
    async listRevisions(snapshotId: string): Promise<RevisionRecord[]> {
      return revisions.get(snapshotId) ?? [];
    }
  };
}

function memoryDataset(recordId: string, confirmedAt: string): Record<string, unknown> {
  return {
    target: 'bill',
    confirmedAt,
    tables: [{ tableId: 'billLedger', records: [{ id: recordId }] }]
  };
}

function legacyRecord(recordId: string, confirmedAt: string): SnapshotRecord {
  return {
    snapshotId: 'bill',
    target: 'bill',
    confirmedAt,
    dataset: memoryDataset(recordId, confirmedAt),
    createdAt: confirmedAt
  };
}

describe('resolveSnapshotSource（local 兼容迁移源 vs IDB 持久层，按 confirmedAt 取新）', () => {
  it('仅 localStorage 有 → 用 localStorage（session，兼容迁移源）', () => {
    const resolved = resolveSnapshotSource(legacyRecord('local', '2026-08-17T00:00:00.000Z'), null);
    expect(resolved?.origin).toBe('session');
    expect(resolved?.record.confirmedAt).toBe('2026-08-17T00:00:00.000Z');
  });

  it('仅 IDB 有 → 用 IDB（idb，持久层权威）', () => {
    const resolved = resolveSnapshotSource(null, legacyRecord('idb', '2026-08-18T00:00:00.000Z'));
    expect(resolved?.origin).toBe('idb');
    expect(resolved?.record.confirmedAt).toBe('2026-08-18T00:00:00.000Z');
  });

  it('IDB 新于 localStorage → 用 IDB，旧 local 不覆盖', () => {
    const resolved = resolveSnapshotSource(
      legacyRecord('local-old', '2026-08-17T00:00:00.000Z'),
      legacyRecord('idb-new', '2026-08-18T00:00:00.000Z')
    );
    expect(resolved?.origin).toBe('idb');
    expect(resolved?.record.confirmedAt).toBe('2026-08-18T00:00:00.000Z');
  });

  it('localStorage 新于 IDB → 用 localStorage（回写 IDB 由调用方执行）', () => {
    const resolved = resolveSnapshotSource(
      legacyRecord('local-new', '2026-08-19T00:00:00.000Z'),
      legacyRecord('idb-old', '2026-08-18T00:00:00.000Z')
    );
    expect(resolved?.origin).toBe('session');
    expect(resolved?.record.confirmedAt).toBe('2026-08-19T00:00:00.000Z');
  });

  it('时间戳相等或缺失 → 以 IDB 为准（持久层权威）', () => {
    const equal = resolveSnapshotSource(
      legacyRecord('local', '2026-08-18T00:00:00.000Z'),
      legacyRecord('idb', '2026-08-18T00:00:00.000Z')
    );
    expect(equal?.origin).toBe('idb');

    const noTimestamp = resolveSnapshotSource(
      { snapshotId: 'bill', target: 'bill', confirmedAt: '', dataset: {}, createdAt: '' },
      { snapshotId: 'bill', target: 'bill', confirmedAt: '', dataset: {}, createdAt: '' }
    );
    expect(noTimestamp?.origin).toBe('idb');
  });

  it('两源都无 → null', () => {
    expect(resolveSnapshotSource(null, null)).toBeNull();
  });
});

describe('initSnapshotStore：local 与 IDB 取新 + 初始化幂等（storeFactory 注入内存 IDB）', () => {
  beforeEach(() => {
    localStorage.clear();
    snapshotCache.clear();
  });

  it('IDB 快照新于 localStorage 旧数据：预加载以 IDB 为准，旧 local 不回写不覆盖', async () => {
    localStorage.setItem('bon_review_confirmed_dataset_v3_bill', JSON.stringify(memoryDataset('legacy-old', '2026-08-17T09:00:00.000Z')));
    const idb = createMemoryStore([legacyRecord('idb-new', '2026-08-18T09:00:00.000Z')]);

    await initSnapshotStore({ storeFactory: () => idb });

    // 缓存取 IDB 较新数据（idb 权威），local 旧数据不进缓存
    const entry = snapshotCache.peek('bill');
    expect(entry?.origin).toBe('idb');
    expect(entry?.record.dataset).toMatchObject(memoryDataset('idb-new', '2026-08-18T09:00:00.000Z'));
    // 关键：旧 localStorage（legacy-old）没有被回写进 IDB，IDB 仍是较新数据
    const stored = await idb.loadSnapshot('bill');
    expect(stored?.dataset).toMatchObject(memoryDataset('idb-new', '2026-08-18T09:00:00.000Z'));
    expect(stored?.dataset).not.toMatchObject(memoryDataset('legacy-old', '2026-08-17T09:00:00.000Z'));
  });

  it('localStorage 快照新于 IDB：迁移回写 IDB 保持持久层最新，缓存 origin=idb 且数据为 local-new', async () => {
    localStorage.setItem('bon_review_confirmed_dataset_v3_bill', JSON.stringify(memoryDataset('local-new', '2026-08-19T09:00:00.000Z')));
    const idb = createMemoryStore([legacyRecord('idb-old', '2026-08-17T09:00:00.000Z')]);

    await initSnapshotStore({ storeFactory: () => idb });

    // 首次启动：迁移先把 local 回写 IDB（两源一致），缓存取持久层权威（origin=idb）
    const entry = snapshotCache.peek('bill');
    expect(entry?.origin).toBe('idb');
    expect(entry?.record.dataset).toMatchObject(memoryDataset('local-new', '2026-08-19T09:00:00.000Z'));
    // 关键：fake store 已被 local-new 回写，旧 IDB 数据（idb-old）被较新数据替换
    const stored = await idb.loadSnapshot('bill');
    expect(stored?.dataset).toMatchObject(memoryDataset('local-new', '2026-08-19T09:00:00.000Z'));
    expect(stored?.dataset).not.toMatchObject(memoryDataset('idb-old', '2026-08-17T09:00:00.000Z'));
  });

  it('初始化幂等：迁移标记已存在时，旧 localStorage 不再覆盖较新 IDB', async () => {
    // 模拟首次迁移已完成
    localStorage.setItem(MIGRATION_FLAG_KEY, JSON.stringify({ version: 1, migratedAt: '2026-08-17T00:00:00.000Z', count: 1 }));
    // localStorage 残留旧数据（历史版本遗留在原地）
    localStorage.setItem('bon_review_confirmed_dataset_v3_bill', JSON.stringify(memoryDataset('legacy-old', '2026-08-17T09:00:00.000Z')));
    const idb = createMemoryStore([legacyRecord('idb-new', '2026-08-18T09:00:00.000Z')]);

    await initSnapshotStore({ storeFactory: () => idb });

    // 缓存与 IDB 均为较新数据，旧 local 未覆盖
    expect(snapshotCache.peek('bill')?.origin).toBe('idb');
    const stored = await idb.loadSnapshot('bill');
    expect(stored?.dataset).toMatchObject(memoryDataset('idb-new', '2026-08-18T09:00:00.000Z'));
    // 迁移标记保留
    expect(localStorage.getItem(MIGRATION_FLAG_KEY)).toBeTruthy();
  });

  it('连续初始化结果一致（幂等，不重复迁移/覆盖）', async () => {
    localStorage.setItem('bon_review_confirmed_dataset_v3_bill', JSON.stringify(memoryDataset('local-new', '2026-08-19T09:00:00.000Z')));
    const idb = createMemoryStore();

    await initSnapshotStore({ storeFactory: () => idb });
    expect(snapshotCache.peek('bill')?.record.dataset).toMatchObject(memoryDataset('local-new', '2026-08-19T09:00:00.000Z'));

    await initSnapshotStore({ storeFactory: () => idb });
    expect(snapshotCache.peek('bill')?.record.dataset).toMatchObject(memoryDataset('local-new', '2026-08-19T09:00:00.000Z'));
    // IDB 只保留一份最新数据
    const stored = await idb.loadSnapshot('bill');
    expect(stored?.dataset).toMatchObject(memoryDataset('local-new', '2026-08-19T09:00:00.000Z'));
  });
});
