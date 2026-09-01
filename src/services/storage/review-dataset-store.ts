// 上传审阅确认数据 Store：统一 key 和数据协议。
// 读路径走 SnapshotCache（同步），写路径写缓存 + 异步写 IDB 持久层，localStorage 保留为兜底。

import { readJson, removeItem, writeJson } from '../../utils/storage';
import {
  buildSnapshotRecord,
  getActiveStore,
  snapshotCache
} from './snapshot-store';
import {
  readTaskStore,
  registerTaskInstance,
  saveTaskStore,
  TARGET_TO_AGENT
} from '../tasks/task-store';
import type {
  ReviewDataset,
  ReviewDatasetCounts,
  ReviewDocument,
  ReviewExtraction,
  ReviewTable,
  ReviewTarget
} from '../../types/review-dataset';

export const REVIEW_CONFIRMED_DATA_KEY = 'bon_review_confirmed_dataset_v3';
export const REVIEW_CONFIRMED_DATA_KEY_PREFIX = 'bon_review_confirmed_dataset_v3_';

export function reviewDatasetKey(target: ReviewTarget): string {
  return `${REVIEW_CONFIRMED_DATA_KEY_PREFIX}${target}`;
}

export function loadReviewDataset(target = ''): ReviewDataset | null {
  if (!target) return loadLatestConfirmedDataset();

  // 1. 读内存缓存（同步）：启动预加载的 IDB 权威数据直接返回；
  //    会话内写入（localStorage 同步兜底）以 localStorage 为真相源重新校验，
  //    兼容测试清理 / 外部（如融资 Repository）更新 localStorage 后缓存残留的失效。
  const cached = snapshotCache.peek(target);
  if (cached) {
    if (cached.origin === 'idb') return normalizeReviewDataset(cached.record.dataset);
    const local = readStoredDataset(reviewDatasetKey(target));
    if (local?.target === target) return local;
    snapshotCache.remove(target);
  }

  // 2. 缓存未命中回退 localStorage（兼容旧数据/迁移期），命中即回填缓存。
  const scoped = readStoredDataset(reviewDatasetKey(target));
  if (scoped?.target === target) {
    snapshotCache.set(buildSnapshotRecord(scoped), 'session');
    return scoped;
  }

  const legacy = readStoredDataset(REVIEW_CONFIRMED_DATA_KEY);
  if (legacy?.target !== target) return null;
  writeJson(reviewDatasetKey(target), legacy);
  snapshotCache.set(buildSnapshotRecord(legacy), 'session');
  return legacy;
}

export function saveReviewDataset(data: unknown): ReviewDataset {
  const normalized = normalizeReviewDataset(data);
  const record = buildSnapshotRecord(normalized);

  // 1. 同步写 localStorage 兜底（保留旧 key，兼容旧页面/回退读取；超限失败时降级只靠 IDB）。
  let localFallbackOk = true;
  try {
    writeJson(reviewDatasetKey(normalized.target), normalized);
    // 兼容旧页面：该键只代表最近一次确认，不再用于跨 Agent 路由判断。
    writeJson(REVIEW_CONFIRMED_DATA_KEY, normalized);
  } catch (error) {
    localFallbackOk = false;
    console.warn(`[review-dataset-store] localStorage 兜底写入失败（${normalized.target}）：`, error);
  }

  // 2. 同步更新内存缓存（页面装配立即可见；localStorage 兜底失败时依赖 IDB 持久，不校验）。
  snapshotCache.set(record, localFallbackOk ? 'session' : 'idb');

  // 3. 异步写持久层（IDB；IDB 不可用时回退实现写 localStorage）。
  void getActiveStore().saveSnapshot(record).catch(error => {
    console.warn(`[review-dataset-store] 快照持久化失败（${normalized.target}）：`, error);
  });

  // 4. 标记"最近一次确认"target（无 target 读取统一走缓存链路，不再直接读旧 key）。
  snapshotCache.markWritten(normalized.target);

  // 5. 确认数据落库即注册任务实例（与 v2 缓存层行为一致）：upload → review。
  const agentKey = TARGET_TO_AGENT[normalized.target];
  if (agentKey) {
    saveTaskStore(registerTaskInstance(readTaskStore(), agentKey, normalized.confirmedAt));
  }
  return normalized;
}

export function clearReviewDataset(target = ''): void {
  if (!target) {
    // 清全部：内存缓存 + 最近一次确认键；IDB 快照异步清理（fire-and-forget）。
    snapshotCache.clear();
    removeItem(REVIEW_CONFIRMED_DATA_KEY);
    void getActiveStore()
      .listSnapshots()
      .then(records => Promise.all(records.map(record => getActiveStore().removeSnapshot(record.target))))
      .catch(() => { /* 异步清理失败由持久层兜底 */ });
    return;
  }

  // 同步清缓存与 localStorage；IDB 异步删对应 target 快照。
  snapshotCache.remove(target);
  removeItem(reviewDatasetKey(target));
  const legacy = readStoredDataset(REVIEW_CONFIRMED_DATA_KEY);
  if (legacy?.target === target) removeItem(REVIEW_CONFIRMED_DATA_KEY);
  void getActiveStore().removeSnapshot(target).catch(() => { /* 异步清理失败由持久层兜底 */ });
}

export function hasReviewDatasetFor(target: ReviewTarget): boolean {
  return Boolean(loadReviewDataset(target));
}

/**
 * 无 target 读取"最近一次确认数据"（统一走 review-dataset-store + 缓存链路，不直接读旧 key 绕过缓存）：
 * 1. 会话内最后一次业务写入（saveReviewDataset 标记 lastWrittenTarget）；
 * 2. 旧 legacy key（bon_review_confirmed_dataset_v3）兼容历史数据，命中回填缓存；
 * 3. 缓存兜底：取 confirmedAt 最新的一条快照（启动预加载的 IDB 场景）。
 */
function loadLatestConfirmedDataset(): ReviewDataset | null {
  const written = snapshotCache.lastWrittenTarget;
  if (written) {
    const dataset = loadReviewDataset(written);
    if (dataset) return dataset;
  }
  const legacy = readStoredDataset(REVIEW_CONFIRMED_DATA_KEY);
  if (legacy) {
    if (legacy.target && legacy.target !== written) {
      snapshotCache.set(buildSnapshotRecord(legacy), 'session');
    }
    return legacy;
  }
  const records = snapshotCache.list();
  if (records.length) {
    const latest = records.reduce((left, right) =>
      ((right.confirmedAt || '') > (left.confirmedAt || '') ? right : left)
    );
    return normalizeReviewDataset(latest.dataset);
  }
  return null;
}

export function normalizeReviewDataset(data: unknown = {}): ReviewDataset {
  const source = asRecord(data);
  const tables = Array.isArray(source.tables) ? source.tables.map(normalizeReviewTable) : [];
  const documents = Array.isArray(source.documents) ? source.documents.map(normalizeReviewDocument) : [];
  const extractions = normalizeReviewExtractions(source.extractions);

  return {
    ...source,
    version: typeof source.version === 'number' ? source.version : 1,
    metadataVersion: typeof source.metadataVersion === 'string' ? source.metadataVersion : 'legacy',
    target: typeof source.target === 'string' && source.target ? source.target : 'forecast',
    confirmedAt: typeof source.confirmedAt === 'string' && source.confirmedAt
      ? source.confirmedAt
      : new Date().toISOString(),
    files: Array.isArray(source.files) ? source.files : [],
    tables,
    documents,
    extractions
  };
}

export function countReviewDatasetRecords(
  data: ReviewDataset | null = loadReviewDataset()
): ReviewDatasetCounts {
  if (!data) return { tableCount: 0, recordCount: 0, documentCount: 0, extractionCount: 0 };

  const tableCount = data.tables.length;
  const recordCount = data.tables.reduce((sum, table) => sum + table.records.length, 0);
  const documentCount = data.documents.length;
  const extractionCount = data.extractions.fields.length;
  return { tableCount, recordCount, documentCount, extractionCount };
}

function readStoredDataset(key: string): ReviewDataset | null {
  const raw: unknown = readJson<unknown>(key, null);
  if (!isRecord(raw)) return null;
  return normalizeReviewDataset(raw);
}

function normalizeReviewTable(value: unknown): ReviewTable {
  const source = asRecord(value);
  const records = Array.isArray(source.records)
    ? source.records.filter(isRecord)
    : [];
  return { ...source, records };
}

function normalizeReviewDocument(value: unknown): ReviewDocument {
  const source = asRecord(value);
  return {
    ...source,
    documentId: typeof source.documentId === 'string' ? source.documentId : '',
    fileName: typeof source.fileName === 'string' ? source.fileName : ''
  };
}

function normalizeReviewExtractions(value: unknown): ReviewExtraction {
  const source = asRecord(value);
  return {
    ...source,
    schemaVersion: typeof source.schemaVersion === 'string'
      ? source.schemaVersion
      : 'document_metadata_v1',
    fields: Array.isArray(source.fields) ? source.fields : [],
    errors: Array.isArray(source.errors) ? source.errors : []
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function asRecord(value: unknown): Record<string, unknown> {
  return isRecord(value) ? value : {};
}
