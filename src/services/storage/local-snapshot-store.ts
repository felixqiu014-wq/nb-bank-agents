// LocalSnapshotStore：localStorage 兼容实现。
// 用途：IDB 不可用时的回退持久层；旧数据读取/迁移的数据源。
// 快照直接落旧确认数据 key（bon_review_confirmed_dataset_v3_<target>，dataset 结构，与历史格式兼容），
// 修订落独立 key（bon_snapshot_local_revisions_<snapshotId>，T18-2 融资换底前预留）。

import { readJson, removeItem, writeJson } from '../../utils/storage';
import type { RevisionRecord, SnapshotRecord, SnapshotStore } from './snapshot-store';

/** 旧确认数据 key 前缀（与 review-dataset-store 的 REVIEW_CONFIRMED_DATA_KEY_PREFIX 一致）。 */
export const LEGACY_DATASET_KEY_PREFIX = 'bon_review_confirmed_dataset_v3_';

/** 本地修订 key 前缀。 */
export const LOCAL_REVISIONS_KEY_PREFIX = 'bon_snapshot_local_revisions_';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** 把 localStorage 中的 dataset 包装成 SnapshotRecord；非对象返回 null。 */
function wrapDataset(dataset: unknown, target: string): SnapshotRecord | null {
  if (!isRecord(dataset)) return null;
  const confirmedAt =
    (typeof dataset.confirmedAt === 'string' && dataset.confirmedAt ? dataset.confirmedAt : '') ||
    new Date().toISOString();
  return {
    snapshotId: target,
    target,
    confirmedAt,
    baselineDate: typeof dataset.baselineDate === 'string' ? dataset.baselineDate : undefined,
    dataset,
    createdAt: confirmedAt
  };
}

/** 创建 localStorage 兼容存储实现（异步包装，接口形态与 IDB 实现一致，便于无缝切换）。 */
export function createLocalSnapshotStore(storage: Storage = window.localStorage): SnapshotStore {
  function datasetKey(target: string): string {
    return `${LEGACY_DATASET_KEY_PREFIX}${target}`;
  }

  function revisionKey(snapshotId: string): string {
    return `${LOCAL_REVISIONS_KEY_PREFIX}${snapshotId}`;
  }

  return {
    async ready(): Promise<void> {
      // localStorage 同步可用，无初始化动作。
    },

    async saveSnapshot(record: SnapshotRecord): Promise<void> {
      writeJson(datasetKey(record.target), record.dataset, storage);
    },

    async loadSnapshot(target: string): Promise<SnapshotRecord | null> {
      const raw = readJson<unknown>(datasetKey(target), null, storage);
      return wrapDataset(raw, target);
    },

    async listSnapshots(target?: string): Promise<SnapshotRecord[]> {
      const targets: string[] = [];
      for (let index = 0; index < storage.length; index++) {
        const key = storage.key(index);
        if (key && key.startsWith(LEGACY_DATASET_KEY_PREFIX)) {
          targets.push(key.slice(LEGACY_DATASET_KEY_PREFIX.length));
        }
      }
      const records: SnapshotRecord[] = [];
      for (const candidate of targets) {
        if (target && candidate !== target) continue;
        const record = await this.loadSnapshot(candidate);
        if (record) records.push(record);
      }
      // 与 IDB 实现一致的排序约定：confirmedAt 降序（最新在前）。
      return records.sort((a, b) => (a.confirmedAt < b.confirmedAt ? 1 : -1));
    },

    async removeSnapshot(target: string): Promise<void> {
      removeItem(datasetKey(target), storage);
    },

    async saveRevision(record: RevisionRecord): Promise<void> {
      // 按 snapshotId 维护修订列表（与 IDB 逐条记录的语义在接口层一致：listRevisions 返回全部）。
      const key = revisionKey(record.snapshotId);
      const existing = readJson<unknown[]>(key, [], storage);
      const list = Array.isArray(existing) ? existing : [];
      const next = list.filter(item => !isRecord(item) || item.revisionId !== record.revisionId);
      next.push(record);
      writeJson(key, next, storage);
    },

    async listRevisions(snapshotId: string): Promise<RevisionRecord[]> {
      const raw = readJson<unknown[]>(revisionKey(snapshotId), [], storage);
      if (!Array.isArray(raw)) return [];
      return raw as RevisionRecord[];
    }
  };
}
