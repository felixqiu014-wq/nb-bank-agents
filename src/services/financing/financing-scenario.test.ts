import { beforeEach, describe, expect, it } from 'vitest';
import fixture from '../../../tests/fixtures/financing/standard-dataset.json';
import { agentData } from '../../domain/agent-data';
import { buildFinancingLedgerTabs } from './financing-ledger-template';
import { createFinancingStore } from './financing-store';

/** 第一场景闭环：测试资料包 → 模型 → 看板 Store → 编辑回写 → 重建。 */
describe('融资管理场景闭环', () => {
  beforeEach(() => localStorage.clear());

  it('加载第一套数据并完成台账编辑与回流重建', () => {
    const model = agentData.buildFinancingModel(fixture, { today: '2026-07-29' });
    expect(model).not.toBeNull();

    const store = createFinancingStore({
      tabs: buildFinancingLedgerTabs(),
      model,
      dataset: fixture,
      sourceType: 'review-dataset',
      today: '2026-07-29'
    });

    expect(store.getState().source.type).toBe('review-dataset');
    // 7-sheet 拆分：本币贷款 4 + 外币贷款 1 + 押汇 1
    expect(store.getLedger('loans').rows).toHaveLength(4);
    expect(store.getLedger('forex').rows).toHaveLength(1);
    expect(store.getLedger('advance').rows).toHaveLength(1);
    expect(store.getLedger('credit').rows).toHaveLength(3);
    expect(store.getLedger('repayment').rows).toHaveLength(5);
    expect(store.getKpis()).toMatchObject({
      // 本币 22,000 + 外币贷款 250 + 进口押汇 100（外币不折算，直接计入）
      totalOutstanding: 22350,
      totalCredit: 43000
    });

    const firstLoanId = String(store.getLedger('loans').rows[0].__id);
    expect(store.updateField('loans', firstLoanId, 'balance', '8,800')).toBe(true);
    expect(store.getKpis().totalOutstanding).toBe(22150);

    const restored = createFinancingStore({
      tabs: buildFinancingLedgerTabs(),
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

  it('7-sheet 台账：按新模版拆分本币贷款/外币贷款/押汇/银承/国际证并保留新模版字段', () => {
    const model = agentData.buildFinancingModel(fixture, { today: '2026-07-29' });
    expect(model).not.toBeNull();

    const store = createFinancingStore({
      tabs: buildFinancingLedgerTabs(),
      model,
      dataset: fixture,
      sourceType: 'review-dataset',
      today: '2026-07-29'
    });

    // 7-sheet 拆分：本币贷款 4（含流动/固贷/项目/租赁），外币贷款 1，押汇 1
    expect(store.getLedger('loans').rows).toHaveLength(4);
    expect(store.getLedger('forex').rows).toHaveLength(1);
    expect(store.getLedger('advance').rows).toHaveLength(1);
    // 表外：银承+国内证 2 条（本币），国际证 1 条（外币）
    expect(store.getLedger('bills').rows).toHaveLength(2);
    expect(store.getLedger('lc').rows).toHaveLength(1);
    expect(store.getLedger('credit').rows).toHaveLength(3);
    expect(store.getLedger('repayment').rows).toHaveLength(5);

    // 新模版字段落地：借款主体/事业部/合同名称/利率调整日/计息基准/利息计算方式
    const firstLoan = store.getLedger('loans', 'all').rows[0];
    expect(firstLoan.entity).toBe('华东水务集团');
    expect(firstLoan.division).toBe('水务板块');
    expect(firstLoan.contractName).toBe('流动资金贷款合同-01');
    expect(firstLoan.rateAdjustDay).toBe('每月5日');
    expect(firstLoan.accrualBasis).toBe('ACT/360');
    expect(firstLoan.interestCalc).toBe('算头不算尾');

    // 外币贷款 tab：LIBOR 字段可见
    const forex = store.getLedger('forex', 'all').rows[0];
    expect(forex.ccy).toBe('USD');
    expect(forex.liborRate).toBeCloseTo(5.2, 1);
    expect(forex.balance).toBe(250);

    // 押汇 tab：业务类型/关联贸易信息/有无追索权
    const advance = store.getLedger('advance', 'all').rows[0];
    expect(advance.bizType).toContain('进口押汇');
    expect(advance.recourse).toBe('有追索权');
    expect(advance.amount).toBe(100);

    // 银承 tab：业务总金额 = 融资金额 + 保证金
    const bill = store.getLedger('bills', 'all').rows[0];
    expect(bill.totalAmount).toBe(800);
    expect(bill.margin).toBe(240);
    expect(bill.financeAmount).toBe(560);
    expect(bill.contractRate).toBeCloseTo(2.85, 2);

    // 国际证 tab：外币不折算
    const lc = store.getLedger('lc', 'all').rows[0];
    expect(lc.ccy).toBe('USD');
    expect(lc.amount).toBe(80);

    // 融资余额 = 本币贷款 + 外币贷款 + 押汇（外币不折算直接计入）
    expect(store.getKpis().totalOutstanding).toBe(22350);
  });
});
