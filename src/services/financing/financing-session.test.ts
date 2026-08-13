import { beforeEach, describe, expect, it } from 'vitest';
import fixture from '../../../tests/fixtures/financing/standard-dataset.json';
import { writeJson } from '../../utils/storage';
import { buildUploadedLprState, loadFinancingSession } from './financing-session';

describe('融资管理会话装配', () => {
  beforeEach(() => localStorage.clear());

  it('从第一套已确认数据集加载业务会话，不生成内置基线', () => {
    writeJson('bon_review_confirmed_dataset_v2_financing', fixture);
    const session = loadFinancingSession();

    expect(session.source).toBe('uploaded');
    expect(session.sourceType).toBe('review-dataset');
    expect(session.model?.ledger).toHaveLength(4);
    expect(session.dataset?.target).toBe('financing');
  });

  it('没有确认数据或历史演示缓存时返回空态', () => {
    writeJson('bon_review_confirmed_dataset_v2_financing', {
      target: 'financing',
      __mockData: true,
      files: [{ name: 'mock-financing.xlsx' }],
      tables: [{ tableId: 'financingLedger', records: [{ loanBank: '演示银行' }] }]
    });

    const session = loadFinancingSession();

    expect(session.source).toBe('empty');
    expect(session.model).toBeNull();
    expect(session.lpr.current).toEqual({ date: '', y1: '', y5: '' });
  });

  it('LPR 辅助数据按期限和生效日归一化', () => {
    writeJson('bon_financing_lpr_v1', {
      source: 'lpr',
      rows: [
        { term: '1年期', valueText: '3.00%', effectiveDate: '2026-07-20' },
        { term: '5年期以上', valueText: '3.50%', effectiveDate: '2026-07-20' }
      ],
      documents: []
    });

    expect(buildUploadedLprState().current).toEqual({
      date: '2026-07-20',
      y1: '3.00%',
      y5: '3.50%'
    });
  });
});
