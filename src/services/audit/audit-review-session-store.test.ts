import { beforeEach, describe, expect, it } from 'vitest';
import { confirmAuditReview } from './audit-review-session';
import { createAuditReviewSessionStore } from './audit-review-session-store';
import { clearReviewDataset, saveReviewDataset } from '../storage/review-dataset-store';
import { snapshotCache } from '../storage/snapshot-store';

const baseInput = {
  scene: 'finance',
  documentId: 'doc-1',
  fileName: '融资申请.docx',
  documentReady: true,
  conclusions: [{
    id: 'cc-1',
    type: '申请金额',
    desc: '申请金额需要复核',
    status: 'warn' as const,
    ref: '',
    quote: '1000万元',
    manual: false
  }],
  overall: '请补充主管审批意见',
  reportHtml: '<h1>已确认报告</h1>'
};

describe('申请辅助审核确认会话存储', () => {
  beforeEach(() => {
    localStorage.clear();
    snapshotCache.clear();
  });

  it('只恢复确认快照，不保存原始文件对象或文档正文', () => {
    const store = createAuditReviewSessionStore(localStorage);
    const confirmation = confirmAuditReview(baseInput, '2026-08-10T00:00:00.000Z');
    store.save(confirmation);

    const stored = localStorage.getItem('bon_review_confirmed_dataset_v3_audit') || '';
    expect(stored).not.toContain('File');
    expect(stored).not.toContain('原始文档正文');
    expect(store.load('finance')).toMatchObject({
      scene: 'finance',
      documentId: 'doc-1',
      reportHtml: '<h1>已确认报告</h1>',
      conclusions: [{ type: '申请金额', status: 'warn' }]
    });
  });

  it('同一场景只保留最新确认，切换场景互不覆盖', () => {
    const store = createAuditReviewSessionStore(localStorage);
    saveReviewDataset({ target: 'audit', version: 3, metadataVersion: 'test', confirmedAt: '2026-08-09T00:00:00.000Z', files: [], tables: [], documents: [], extractions: { fields: [], errors: [] } });
    const first = confirmAuditReview(baseInput, '2026-08-10T00:00:00.000Z');
    const second = confirmAuditReview({ ...baseInput, overall: '第二版意见' }, '2026-08-11T00:00:00.000Z');
    const other = confirmAuditReview({ ...baseInput, scene: 'open' }, '2026-08-12T00:00:00.000Z');
    store.save(first);
    store.save(second);
    store.save(other);

    expect(store.load('finance')?.overall).toBe('第二版意见');
    expect(store.load('open')?.overall).toBe('请补充主管审批意见');
    store.clear('finance');
    expect(store.load('finance')).toBeNull();
    expect(store.load('open')).not.toBeNull();
    clearReviewDataset('audit');
  });
});
