// review-dataset-store 与 SnapshotCache 集成：读缓存 → 未命中回退 localStorage → 写缓存 + 异步落库。

import { beforeEach, describe, expect, it } from 'vitest';
import {
  clearReviewDataset,
  hasReviewDatasetFor,
  loadReviewDataset,
  REVIEW_CONFIRMED_DATA_KEY,
  saveReviewDataset,
  reviewDatasetKey
} from './review-dataset-store';
import { buildSnapshotRecord, snapshotCache } from './snapshot-store';

function buildDataset(target = 'bill'): Record<string, unknown> {
  return {
    version: 3,
    metadataVersion: '0.1.0',
    target,
    confirmedAt: '2026-08-17T09:00:00.000Z',
    files: [],
    tables: [{ tableId: 'billLedger', records: [{ id: 'r1' }] }],
    documents: [],
    extractions: { schemaVersion: 'document_metadata_v1', fields: [], errors: [] }
  };
}

describe('review-dataset-store × SnapshotCache', () => {
  beforeEach(() => {
    localStorage.clear();
    snapshotCache.clear();
  });

  it('saveReviewDataset 写缓存 + localStorage 兜底，loadReviewDataset 同步命中', () => {
    const saved = saveReviewDataset(buildDataset());
    expect(saved.target).toBe('bill');

    // localStorage 兜底（旧 key + 最近一次确认 key）
    expect(localStorage.getItem(reviewDatasetKey('bill'))).toContain('"target":"bill"');
    expect(localStorage.getItem(REVIEW_CONFIRMED_DATA_KEY)).toContain('"target":"bill"');

    // 缓存命中（origin=session，localStorage 校验通过）
    expect(snapshotCache.get('bill')?.target).toBe('bill');
    expect(loadReviewDataset('bill')?.tables).toHaveLength(1);
    expect(hasReviewDatasetFor('bill')).toBe(true);
  });

  it('localStorage 被清理后 session 缓存条目失效（读路径重新校验，不残留旧数据）', () => {
    saveReviewDataset(buildDataset());
    expect(loadReviewDataset('bill')).not.toBeNull();

    // 模拟测试/外部清理 localStorage：缓存条目应同步失效，不再返回残留数据。
    localStorage.clear();
    expect(loadReviewDataset('bill')).toBeNull();
    expect(snapshotCache.get('bill')).toBeNull();
    expect(hasReviewDatasetFor('bill')).toBe(false);
  });

  it('缓存未命中时回退读 localStorage 旧数据并回填缓存', () => {
    localStorage.setItem(reviewDatasetKey('audit'), JSON.stringify(buildDataset('audit')));
    const dataset = loadReviewDataset('audit');
    expect(dataset?.target).toBe('audit');
    expect(snapshotCache.peek('audit')?.origin).toBe('session');
  });

  it('无 target 读取最近一次确认数据', () => {
    expect(loadReviewDataset()).toBeNull();
    saveReviewDataset(buildDataset('bill'));
    expect(loadReviewDataset()?.target).toBe('bill');
  });

  it('clearReviewDataset 同步清缓存与 localStorage（异步清持久层不影响同步语义）', () => {
    saveReviewDataset(buildDataset('bill'));
    expect(loadReviewDataset('bill')).not.toBeNull();

    clearReviewDataset('bill');
    expect(loadReviewDataset('bill')).toBeNull();
    expect(localStorage.getItem(reviewDatasetKey('bill'))).toBeNull();
    expect(snapshotCache.get('bill')).toBeNull();
  });

  it('target 不匹配的旧数据不串场', () => {
    localStorage.setItem(reviewDatasetKey('forecast'), JSON.stringify(buildDataset('financing')));
    expect(loadReviewDataset('forecast')).toBeNull();
  });
});

describe('loadReviewDataset 无 target：统一走缓存链路（不直接读旧 key 绕过缓存）', () => {
  beforeEach(() => {
    localStorage.clear();
    snapshotCache.clear();
  });

  it('会话内最后一次写入优先（lastWrittenTarget 标记）', () => {
    saveReviewDataset(buildDataset('bill'));
    saveReviewDataset(buildDataset('audit'));
    expect(loadReviewDataset()?.target).toBe('audit');
  });

  it('缓存未写入时回退旧 legacy key 兼容历史数据', () => {
    localStorage.setItem(REVIEW_CONFIRMED_DATA_KEY, JSON.stringify(buildDataset('forecast')));
    expect(loadReviewDataset()?.target).toBe('forecast');
  });

  it('无 legacy key 时缓存兜底取 confirmedAt 最新快照', () => {
    const older = { ...buildDataset('bill'), confirmedAt: '2026-08-17T09:00:00.000Z' };
    const newer = { ...buildDataset('audit'), confirmedAt: '2026-08-18T09:00:00.000Z' };
    snapshotCache.set(buildSnapshotRecord(older), 'idb');
    snapshotCache.set(buildSnapshotRecord(newer), 'idb');
    expect(loadReviewDataset()?.target).toBe('audit');
  });

  it('无任何来源时返回 null', () => {
    expect(loadReviewDataset()).toBeNull();
  });
});
