import { describe, expect, it } from 'vitest';
import { agentData } from '../../domain/agent-data';
import fixture from '../../../tests/fixtures/financing/standard-dataset.json';

/**
 * 第一套融资业务测试数据只允许在测试中使用，不能被生产页面 import。
 * 该测试验证“资料包 → 领域模型”的第一段闭环，后续接入真实存储时继续复用。
 */
describe('融资管理第一套数据集', () => {
  it('可以从正式测试资料包构建融资模型', () => {
    const model = agentData.buildFinancingModel(fixture, { today: '2026-07-29' });

    expect(model).not.toBeNull();
    expect(model?.ledger).toHaveLength(4);
    expect(model?.credits).toHaveLength(3);
    expect(model?.repayments).toHaveLength(5);
    expect(model?.kpis.totalOutstanding).toBe(22000);
    expect(model?.kpis.totalCredit).toBe(43000);
    expect(model?.kpis.currentMonthDue).toBeGreaterThan(0);
    expect(model?.source).toBe('review-dataset');
  });

  it('无目标或无业务记录的数据不能进入融资看板', () => {
    expect(agentData.buildFinancingModel({ target: 'forecast', tables: [] })).toBeNull();
    expect(agentData.buildFinancingModel({ target: 'financing', tables: [] })).toBeNull();
  });
});
