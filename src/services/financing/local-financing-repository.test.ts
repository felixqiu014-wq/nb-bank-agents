import { beforeEach, describe, expect, it } from 'vitest';
import fixture from '../../../tests/fixtures/financing/standard-dataset.json';
import { agentData } from '../../domain/agent-data';
import { writeJson } from '../../utils/storage';
import { buildFinancingLedgerTabs } from './financing-ledger-template';
import { createFinancingStore } from './financing-store';
import {
  FINANCING_REVISION_STORAGE_KEY,
  FINANCING_SNAPSHOT_STORAGE_KEY,
  createLocalFinancingRepository
} from './local-financing-repository';

describe('LocalFinancingRepository', () => {
  beforeEach(() => localStorage.clear());

  it('保存并读取快照，业务数据与 snapshotId 一起恢复', () => {
    const repository = createLocalFinancingRepository(localStorage);
    const snapshot = repository.saveSnapshot(fixture);

    expect(snapshot.target).toBe('financing');
    expect(snapshot.snapshotId).toContain('financing-');
    expect(repository.loadCurrentSnapshot()).toMatchObject({
      snapshotId: snapshot.snapshotId,
      confirmedAt: snapshot.confirmedAt,
      data: { target: 'financing' }
    });
    expect(localStorage.getItem(FINANCING_SNAPSHOT_STORAGE_KEY)).toBeTruthy();
  });

  it('Store 人工编辑保存为 revision，重新创建 Store 后恢复修订', () => {
    const repository = createLocalFinancingRepository(localStorage);
    const snapshot = repository.saveSnapshot(fixture);
    const model = agentData.buildFinancingModel(fixture, { today: '2026-07-29' });

    const first = createFinancingStore({
      repository,
      snapshotId: snapshot.snapshotId,
      tabs: buildFinancingLedgerTabs(),
      model,
      dataset: fixture,
      sourceType: 'review-dataset',
      today: '2026-07-29'
    });
    const firstLoanId = String(first.getLedger('loans').rows[0].__id);
    expect(first.updateField('loans', firstLoanId, 'balance', '8,800')).toBe(true);
    expect(localStorage.getItem(FINANCING_REVISION_STORAGE_KEY)).toBeTruthy();

    const restored = createFinancingStore({
      repository,
      snapshotId: snapshot.snapshotId,
      tabs: buildFinancingLedgerTabs(),
      model,
      dataset: fixture,
      sourceType: 'review-dataset',
      today: '2026-07-29'
    });
    expect(restored.getLedger('loans').rows[0].balance).toBe(8800);

    restored.setReportDraft('AI 修改后的融资报告');
    const restoredAgain = createFinancingStore({
      repository,
      snapshotId: snapshot.snapshotId,
      tabs: buildFinancingLedgerTabs(),
      model,
      dataset: fixture,
      sourceType: 'review-dataset',
      today: '2026-07-29'
    });
    expect(restoredAgain.getReportDraft()).toBe('AI 修改后的融资报告');
    expect(restoredAgain.updateField('loans', firstLoanId, 'balance', 8801)).toBe(true);
    expect(restoredAgain.getReportDraft()).toBe('');
  });

  it('loadCurrentSnapshot 只读快照 key，不再与统一确认数据集双源比较（BI 单链路）', () => {
    const repository = createLocalFinancingRepository(localStorage);
    // 旧快照：无 forex
    const oldTables = (fixture.tables || []).filter(table => table.tableId !== 'forex');
    writeJson(FINANCING_SNAPSHOT_STORAGE_KEY, {
      target: 'financing',
      snapshotId: 'financing-old',
      revision: 1,
      confirmedAt: '2026-06-01T00:00:00.000Z',
      createdAt: '2026-06-01T00:00:00.000Z',
      data: { ...fixture, tables: oldTables, confirmedAt: '2026-06-01T00:00:00.000Z' }
    });
    // 统一确认数据集（review-dataset-store 写入，含 forex）
    writeJson('bon_review_confirmed_dataset_v3_financing', {
      ...fixture,
      confirmedAt: '2026-08-20T00:00:00.000Z'
    });

    // Repository 只反映快照 key（历史版本），不代表当前 BI 底表
    const snapshot = repository.loadCurrentSnapshot();
    const tables = (snapshot?.data?.tables as Array<{ tableId: string }>) || [];
    expect(tables.some(table => table.tableId === 'forex')).toBe(false);
  });

  it('saveSnapshot 只写快照 key，loadCurrentSnapshot 返回精确 snapshotId（不再双写统一确认数据 key）', () => {
    const repository = createLocalFinancingRepository(localStorage);
    const snapshot = repository.saveSnapshot({ ...fixture, confirmedAt: '2026-08-20T00:00:00.000Z' });

    const loaded = repository.loadCurrentSnapshot();
    expect(loaded?.snapshotId).toBe(snapshot.snapshotId);
    expect(loaded?.confirmedAt).toBe('2026-08-20T00:00:00.000Z');
    expect(loaded?.data?.target).toBe('financing');
  });

  it('新快照不会恢复旧快照的人工修订', () => {
    const repository = createLocalFinancingRepository(localStorage);
    const first = repository.saveSnapshot({ ...fixture, confirmedAt: '2026-08-01T00:00:00.000Z' });
    repository.saveRevision({
      revisionId: 'revision-1',
      snapshotId: first.snapshotId,
      baseRevision: 1,
      sourceConfirmedAt: first.confirmedAt,
      changedAt: '2026-08-01T01:00:00.000Z',
      changedBy: 'test',
      reason: '测试修改',
      state: { ledgers: { loans: [{ __id: 'loans-1', balance: 1 }] }, lpr: {} }
    });

    const second = repository.saveSnapshot({ ...fixture, confirmedAt: '2026-08-02T00:00:00.000Z' });
    expect(second.snapshotId).not.toBe(first.snapshotId);
    expect(repository.loadRevision(second.snapshotId)).toBeNull();
  });

  it('saveSnapshot 快照保留外币台账（forex 随快照 key 保存）', () => {
    const repository = createLocalFinancingRepository(localStorage);
    const snapshot = repository.saveSnapshot({ ...fixture, confirmedAt: '2026-08-17T09:00:00.000Z' });

    const loaded = repository.loadCurrentSnapshot();
    expect(loaded?.snapshotId).toBe(snapshot.snapshotId);
    const loadedTables = (loaded?.data?.tables as Array<{ tableId: string }>) || [];
    expect(loadedTables.some(table => table.tableId === 'forex')).toBe(true);
  });
});
