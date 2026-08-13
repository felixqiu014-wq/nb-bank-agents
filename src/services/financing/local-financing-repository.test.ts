import { beforeEach, describe, expect, it } from 'vitest';
import fixture from '../../../tests/fixtures/financing/standard-dataset.json';
import { agentData } from '../../domain/agent-data';
import { LEDGER_TABS } from '../../views/financing-data';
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
      tabs: LEDGER_TABS,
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
      tabs: LEDGER_TABS,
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
      tabs: LEDGER_TABS,
      model,
      dataset: fixture,
      sourceType: 'review-dataset',
      today: '2026-07-29'
    });
    expect(restoredAgain.getReportDraft()).toBe('AI 修改后的融资报告');
    expect(restoredAgain.updateField('loans', firstLoanId, 'balance', 8801)).toBe(true);
    expect(restoredAgain.getReportDraft()).toBe('');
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
});
