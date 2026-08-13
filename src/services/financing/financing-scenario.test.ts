import { beforeEach, describe, expect, it } from 'vitest';
import fixture from '../../../tests/fixtures/financing/standard-dataset.json';
import { agentData } from '../../domain/agent-data';
import { LEDGER_TABS } from '../../views/financing-data';
import { createFinancingStore } from './financing-store';

/** 第一场景闭环：测试资料包 → 模型 → 看板 Store → 编辑回写 → 重建。 */
describe('融资管理场景闭环', () => {
  beforeEach(() => localStorage.clear());

  it('加载第一套数据并完成台账编辑与回流重建', () => {
    const model = agentData.buildFinancingModel(fixture, { today: '2026-07-29' });
    expect(model).not.toBeNull();

    const store = createFinancingStore({
      tabs: LEDGER_TABS,
      model,
      dataset: fixture,
      sourceType: 'review-dataset',
      today: '2026-07-29'
    });

    expect(store.getState().source.type).toBe('review-dataset');
    expect(store.getLedger('loans').rows).toHaveLength(4);
    expect(store.getLedger('credit').rows).toHaveLength(3);
    expect(store.getLedger('repayment').rows).toHaveLength(5);
    expect(store.getKpis()).toMatchObject({
      totalOutstanding: 22000,
      totalCredit: 43000
    });

    const firstLoanId = String(store.getLedger('loans').rows[0].__id);
    expect(store.updateField('loans', firstLoanId, 'balance', '8,800')).toBe(true);
    expect(store.getKpis().totalOutstanding).toBe(21800);

    const restored = createFinancingStore({
      tabs: LEDGER_TABS,
      model,
      dataset: fixture,
      sourceType: 'review-dataset',
      today: '2026-07-29'
    });
    expect(restored.getLedger('loans').rows[0].balance).toBe(8800);

    restored.refreshFromModel(null, null, 'empty');
    expect(restored.getState().source.type).toBe('empty');
    expect(restored.getLedger('loans').rows).toHaveLength(0);
  });
});
