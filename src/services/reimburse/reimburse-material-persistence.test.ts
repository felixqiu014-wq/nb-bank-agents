// 报销材料 Metadata 持久化回归：审批工作区生成的材料上下文必须合并回确认数据集，
// 且刷新/重进后可从 loadReviewDataset 原样恢复；再次确认不覆盖已入库的上下文。

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { writeJson } from '../../utils/storage';
import { loadReviewDataset } from '../storage/review-dataset-store';
import {
  mergeConfirmedReimburseMaterials,
  persistReimburseMaterials
} from './reimburse-material-persistence';
import type { ReimburseMaterialMetadata, ReimburseMaterialReference } from './reimburse-material-linker';
import type { ReimburseReviewMaterial } from './reimburse-review-workbench';

const REVIEW_KEY = 'bon_review_confirmed_dataset_v3_reimburse';

function metadataField(value: string): ReimburseMaterialMetadata {
  return {
    tag: '价税合计',
    key: 'amount',
    label: '价税合计',
    value,
    normalizedValue: value,
    evidence: [{ fileName: '发票A.pdf', quote: '价税合计 138.70' }],
    confidence: 0.95,
    status: 'auto'
  };
}

function material(overrides: Partial<ReimburseReviewMaterial> = {}): ReimburseReviewMaterial {
  return {
    materialId: 'mat-1',
    claimId: 'EXP-001',
    linkStatus: 'linked',
    kind: 'invoice',
    fileIndex: 0,
    fileName: '发票A.pdf',
    uploadId: 'fp-abc-0',
    sourceKey: '',
    previewUrl: '/data/reimburse-samples/发票A.pdf',
    documentId: 'doc-a',
    imageId: '',
    imageUrl: '',
    sectionId: '',
    sheetName: '',
    rowIndex: null,
    cellRef: '',
    source: 'file',
    ...overrides
  } as ReimburseReviewMaterial;
}

function writeDataset(overrides: Record<string, unknown> = {}): void {
  writeJson(REVIEW_KEY, {
    version: 3,
    metadataVersion: 'test',
    target: 'reimburse',
    confirmedAt: '2026-08-20T08:00:00.000Z',
    files: [],
    tables: [{ tableId: 'reimburseClaims', records: [{ claimId: 'EXP-001' }] }],
    documents: [],
    extractions: { schemaVersion: 'document_metadata_v1', fields: [], errors: [] },
    ...overrides
  });
}

describe('persistReimburseMaterials', () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => localStorage.clear());

  it('已有材料的 Metadata 合并回确认数据集，刷新后可恢复', () => {
    writeDataset({ reimburseMaterials: [material()] });
    const result = persistReimburseMaterials([
      material({ metadata: [metadataField('138.70')] })
    ]);

    expect(result).toMatchObject({ persisted: true, updatedCount: 1, appendedCount: 0 });
    const dataset = loadReviewDataset('reimburse') as Record<string, unknown>;
    const stored = (dataset.reimburseMaterials as ReimburseMaterialReference[])[0];
    expect(stored.metadata?.[0]?.value).toBe('138.70');
    // 保留 dataset 其他字段与 confirmedAt，不产生新快照实例
    expect((dataset.tables as { tableId: string }[])[0].tableId).toBe('reimburseClaims');
    expect(dataset.confirmedAt).toBe('2026-08-20T08:00:00.000Z');
  });

  it('旧快照无材料清单时，兼容路径临时材料追加入库', () => {
    writeDataset();
    const result = persistReimburseMaterials([
      material({
        materialId: 'claim-invoice:EXP-001:1',
        fileName: '发票-001',
        metadata: [metadataField('47.90')]
      })
    ]);

    expect(result).toMatchObject({ persisted: true, updatedCount: 0, appendedCount: 1 });
    const dataset = loadReviewDataset('reimburse') as Record<string, unknown>;
    const stored = dataset.reimburseMaterials as ReimburseMaterialReference[];
    expect(stored).toHaveLength(1);
    expect(stored[0].materialId).toBe('claim-invoice:EXP-001:1');
    expect(stored[0].metadata?.[0]?.value).toBe('47.90');
  });

  it('无有效上下文的材料不写入（no-change）', () => {
    writeDataset({ reimburseMaterials: [material()] });
    const result = persistReimburseMaterials([material()]);
    expect(result.reason).toBe('no-change');
    expect(result.persisted).toBe(false);
  });

  it('确认数据集缺失时不伪造（no-dataset）', () => {
    const result = persistReimburseMaterials([material({ metadata: [metadataField('1')] })]);
    expect(result.reason).toBe('no-dataset');
    expect(result.persisted).toBe(false);
  });
});

describe('mergeConfirmedReimburseMaterials（上传页再次确认）', () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => localStorage.clear());

  it('新 manifest 无 metadata 时保留旧库上下文；未重新上传的旧材料追加保留', () => {
    writeDataset({
      reimburseMaterials: [
        material({ materialId: 'mat-1', metadata: [metadataField('138.70')] }),
        material({ materialId: 'mat-2', fileName: '发票B.pdf', metadata: [metadataField('62.00')] })
      ]
    });
    // 本批只重新上传了 mat-1（且本次未重新抽取 metadata）
    const merged = mergeConfirmedReimburseMaterials([material({ materialId: 'mat-1' })]);

    expect(merged).toHaveLength(2);
    expect(merged.find(item => item.materialId === 'mat-1')?.metadata?.[0]?.value).toBe('138.70');
    expect(merged.find(item => item.materialId === 'mat-2')?.metadata?.[0]?.value).toBe('62.00');
  });

  it('新 manifest 带新 metadata 时优先新值', () => {
    writeDataset({
      reimburseMaterials: [material({ metadata: [metadataField('旧值')] })]
    });
    const merged = mergeConfirmedReimburseMaterials([
      material({ metadata: [metadataField('新值')] })
    ]);
    expect(merged[0]?.metadata?.[0]?.value).toBe('新值');
  });

  it('旧库无材料清单时原样返回新 manifest', () => {
    writeDataset();
    const next = [material({ metadata: [metadataField('1')] })];
    expect(mergeConfirmedReimburseMaterials(next)).toBe(next);
  });
});
