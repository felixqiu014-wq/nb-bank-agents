// financing-upload 统一收口审计：融资底表（确认数据集）读写必须走 review-dataset-store，
// 快照 key（bon_financing_snapshot_v3）只作迁移期兼容读取源，不得成为第二个底表写入源。

import { beforeEach, describe, expect, it } from 'vitest';
import fixture from '../../../tests/fixtures/financing/standard-dataset.json';
import { writeJson } from '../../utils/storage';
import { loadReviewDataset, saveReviewDataset } from '../storage/review-dataset-store';
import { snapshotCache } from '../storage/snapshot-store';
import { localFinancingRepository } from './local-financing-repository';
import { readCurrentFinancingUpload, saveMergedFinancingData } from './financing-upload';

describe('financing-upload 底表读写统一走 review-dataset-store', () => {
  beforeEach(() => {
    localStorage.clear();
    snapshotCache.clear();
  });

  it('saveMergedFinancingData 写入统一确认数据集（统一 key + 缓存），不再写快照 key', () => {
    const result = saveMergedFinancingData(fixture, 'sheet');
    expect(result.data).not.toBeNull();

    // 统一链路可读（review-dataset-store）
    const stored = loadReviewDataset('financing');
    expect(stored?.target).toBe('financing');
    expect(stored?.tables?.length).toBeGreaterThan(0);
    // 内存缓存同步命中
    expect(snapshotCache.get('financing')).not.toBeNull();
    // 快照 key 不再被融资业务写入（底表唯一写入源为 review-dataset-store）
    expect(localStorage.getItem('bon_financing_snapshot_v3')).toBeNull();
  });

  it('contract 模式外币合同落入 forex 表并统一落库', () => {
    const result = saveMergedFinancingData({
      target: 'financing',
      version: 3,
      extractions: {
        fields: [
          { key: 'contractNo', value: 'HT-001' },
          { key: 'finEntity', value: '测试主体' },
          { key: 'loanBank', value: '汇丰银行' },
          { key: 'financingType', value: '外币贷款' },
          { key: 'loanAmount', value: '100万元' },
          { key: 'currency', value: 'USD' },
          { key: 'startDate', value: '2026-01-01' },
          { key: 'maturityDate', value: '2027-01-01' },
          { key: 'interestRate', value: '5.2%' }
        ]
      },
      documents: [{ documentId: 'd1', fileName: 'contract.pdf' }]
    }, 'contract');

    expect(result.data).not.toBeNull();
    const stored = loadReviewDataset('financing');
    const forex = (stored?.tables || []).find(table => table.tableId === 'forex');
    expect(forex?.records).toHaveLength(1);
    expect((forex?.records[0] as Record<string, unknown>).currency).toBe('USD');
  });

  it('readCurrentFinancingUpload 只读统一 key（含外币表），旧快照不进入业务底表', () => {
    // 旧快照：无 forex，confirmedAt 早
    const oldTables = (fixture.tables || []).filter(
      (table: { tableId?: string }) => table.tableId !== 'forex'
    );
    writeJson('bon_financing_snapshot_v3', {
      target: 'financing',
      snapshotId: 'financing-old',
      revision: 1,
      confirmedAt: '2026-06-01T00:00:00.000Z',
      createdAt: '2026-06-01T00:00:00.000Z',
      data: { ...fixture, tables: oldTables, confirmedAt: '2026-06-01T00:00:00.000Z' }
    });
    // 统一 key：含 forex，confirmedAt 新
    saveReviewDataset({ ...fixture, confirmedAt: '2026-08-20T00:00:00.000Z' });

    const current = readCurrentFinancingUpload();
    const tables = current?.tables || [];
    expect(tables.some((table: { tableId?: string }) => table.tableId === 'forex')).toBe(true);
  });

  it('合成数据（mock）不作为业务底表读取', () => {
    saveReviewDataset({
      target: 'financing',
      __mockData: true,
      files: [{ name: 'mock-financing.xlsx' }],
      tables: [{ tableId: 'financingLedger', records: [{ loanBank: '演示银行' }] }]
    });
    expect(readCurrentFinancingUpload()).toBeNull();
  });

  it('统一 key 为空时返回 null，不读旧快照 key（严格单链路）', () => {
    writeJson('bon_financing_snapshot_v3', {
      target: 'financing',
      snapshotId: 'financing-legacy',
      revision: 1,
      confirmedAt: '2026-07-01T00:00:00.000Z',
      createdAt: '2026-07-01T00:00:00.000Z',
      data: fixture
    });

    expect(readCurrentFinancingUpload()).toBeNull();
  });

  it('快照 Repository.saveSnapshot 只写快照 key，不写统一确认数据 key', () => {
    localFinancingRepository.saveSnapshot(fixture as Record<string, unknown>);

    expect(localStorage.getItem('bon_financing_snapshot_v3')).toBeTruthy();
    expect(localStorage.getItem('bon_review_confirmed_dataset_v3_financing')).toBeNull();
    expect(localStorage.getItem('bon_review_confirmed_dataset_v3')).toBeNull();
    // 统一链路读不到快照 key 的直写（快照仅为历史版本/兼容读取源）
    expect(loadReviewDataset('financing')).toBeNull();
  });
});
