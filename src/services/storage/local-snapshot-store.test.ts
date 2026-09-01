// LocalSnapshotStore：localStorage 兼容实现（IDB 不可用回退 / 旧数据迁移数据源）。

import { beforeEach, describe, expect, it } from 'vitest';
import {
  createLocalSnapshotStore,
  LEGACY_DATASET_KEY_PREFIX,
  LOCAL_REVISIONS_KEY_PREFIX
} from './local-snapshot-store';
import type { RevisionRecord, SnapshotRecord } from './snapshot-store';

const store = createLocalSnapshotStore();

function makeSnapshot(target = 'reimburse'): SnapshotRecord {
  return {
    snapshotId: target,
    target,
    confirmedAt: '2026-08-17T09:00:00.000Z',
    baselineDate: '2026-08-17',
    dataset: { target, confirmedAt: '2026-08-17T09:00:00.000Z', tables: [] },
    createdAt: '2026-08-17T09:00:00.000Z'
  };
}

describe('LocalSnapshotStore', () => {
  beforeEach(() => localStorage.clear());

  it('save/load 快照落旧确认数据 key（与历史格式兼容）', async () => {
    await store.saveSnapshot(makeSnapshot());
    const raw = localStorage.getItem(`${LEGACY_DATASET_KEY_PREFIX}reimburse`);
    expect(raw).toBeTruthy();
    // 旧 key 存的是 dataset 结构本身
    expect(JSON.parse(raw || '{}')).toMatchObject({ target: 'reimburse' });

    const loaded = await store.loadSnapshot('reimburse');
    expect(loaded?.target).toBe('reimburse');
    expect(loaded?.dataset).toMatchObject({ target: 'reimburse' });
    expect(await store.loadSnapshot('missing')).toBeNull();
  });

  it('可直接读取历史写入的旧确认数据（迁移数据源）', async () => {
    localStorage.setItem(`${LEGACY_DATASET_KEY_PREFIX}bill`, JSON.stringify({
      target: 'bill',
      confirmedAt: '2026-08-16T00:00:00.000Z',
      tables: [{ tableId: 'billLedger', records: [{ id: 'legacy' }] }]
    }));
    const record = await store.loadSnapshot('bill');
    expect(record?.target).toBe('bill');
    expect(record?.dataset).toMatchObject({ tables: [{ tableId: 'billLedger' }] });
  });

  it('listSnapshots 扫描前缀并按 confirmedAt 降序，支持按 target 过滤', async () => {
    await store.saveSnapshot(makeSnapshot('bill'));
    await store.saveSnapshot(makeSnapshot('reimburse'));
    const all = await store.listSnapshots();
    expect(all.map(record => record.target).sort()).toEqual(['bill', 'reimburse']);
    expect((await store.listSnapshots('bill')).map(record => record.target)).toEqual(['bill']);
  });

  it('removeSnapshot 同步删除对应 key', async () => {
    await store.saveSnapshot(makeSnapshot('bill'));
    await store.removeSnapshot('bill');
    expect(localStorage.getItem(`${LEGACY_DATASET_KEY_PREFIX}bill`)).toBeNull();
  });

  it('修订读写独立 key，兼容批量序列化', async () => {
    const revision: RevisionRecord = {
      revisionId: 'rev-1',
      snapshotId: 'bill',
      target: 'bill',
      baseRevision: 1,
      changedAt: '2026-08-18T00:00:00.000Z',
      changedBy: 'tester',
      reason: '人工编辑',
      state: { ledgers: {} }
    };
    await store.saveRevision(revision);
    expect(localStorage.getItem(`${LOCAL_REVISIONS_KEY_PREFIX}bill`)).toContain('rev-1');
    expect(await store.listRevisions('bill')).toHaveLength(1);
    expect(await store.listRevisions('other')).toHaveLength(0);
  });
});
