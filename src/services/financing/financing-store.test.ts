import { beforeEach, describe, expect, it } from 'vitest';
import { createFinancingStore } from './financing-store';
import type {
  FinancingDomainModel,
  FinancingLedgerConfig,
  FinancingLoanModelRow
} from '../../types/financing';

const tabs: Record<string, FinancingLedgerConfig> = {
  loans: {
    label: '贷款明细',
    fileName: '贷款明细',
    columns: [
      { key: 'unit', label: '融资主体' },
      { key: 'bank', label: '银行' },
      { key: 'balance', label: '余额', type: 'num' }
    ],
    rows: []
  }
};

const loan: FinancingLoanModelRow = {
  entity: '测试公司',
  bank: '测试银行',
  amount: 100,
  originalAmount: 100,
  rate: 3.5,
  maturity: '2027-01-01',
  status: '正常'
};

const model: FinancingDomainModel = { ledger: [loan] };

describe('financing-store 无刷新回流', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('refreshFromModel 将空数据源切换为上传数据源并重建台账', () => {
    const store = createFinancingStore({ tabs, sourceType: 'empty', today: '2026-08-01' });
    expect(store.getState().source.type).toBe('empty');

    store.refreshFromModel(
      model,
      { target: 'financing', confirmedAt: '2026-08-02T00:00:00Z' },
      'review-dataset'
    );

    expect(store.getState().source.type).toBe('review-dataset');
    expect(store.getState().source.confirmedAt).toBe('2026-08-02T00:00:00Z');
    const loans = store.getLedger('loans');
    expect(loans.rows).toHaveLength(1);
    expect(loans.rows[0].unit).toBe('测试公司');
    expect(loans.rows[0].bank).toBe('测试银行');
    expect(store.getKpis().totalOutstanding).toBe(100);
  });

  it('refreshFromModel 可切回空数据源并清空台账', () => {
    const store = createFinancingStore({
      tabs,
      model,
      sourceType: 'review-dataset',
      today: '2026-08-01'
    });
    expect(store.getLedger('loans').rows).toHaveLength(1);

    store.refreshFromModel(null, null, 'empty');

    expect(store.getState().source.type).toBe('empty');
    expect(store.getLedger('loans').rows).toHaveLength(0);
    expect(store.getKpis().totalOutstanding).toBe(0);
  });

  it('refreshFromModel 可同步更新 LPR 状态', () => {
    const store = createFinancingStore({ tabs, sourceType: 'empty', today: '2026-08-01' });
    store.refreshFromModel(
      model,
      { target: 'financing', confirmedAt: '2026-08-02T00:00:00Z' },
      'review-dataset',
      {
        current: { date: '2026-08-03', y1: '3.10%', y5: '3.60%' },
        history: [['2026-08-03', '3.10%', '3.60%', '智能上传 LPR 文件']]
      }
    );
    expect(store.getLpr().current).toEqual({ date: '2026-08-03', y1: '3.10%', y5: '3.60%' });
    expect(store.getLpr().history).toHaveLength(1);
  });

  it('refreshFromModel 触发 refresh 订阅事件', () => {
    const store = createFinancingStore({ tabs, sourceType: 'empty', today: '2026-08-01' });
    const events: string[] = [];
    store.subscribe((_state, event) => events.push(event.type));

    store.refreshFromModel(model, null, 'review-dataset');

    expect(events).toContain('refresh');
  });
});
