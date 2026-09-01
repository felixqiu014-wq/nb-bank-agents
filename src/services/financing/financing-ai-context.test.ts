import { beforeEach, describe, expect, it } from 'vitest';
import fixture from '../../../tests/fixtures/financing/standard-dataset.json';
import { createFinancingStore } from './financing-store';
import { buildFinancingAiContext } from './financing-ai-context';
import { buildFinancingLedgerTabs } from './financing-ledger-template';
import { agentData } from '../../domain/agent-data';

function createStore() {
  const model = agentData.buildFinancingModel(fixture);
  return createFinancingStore({
    model,
    dataset: fixture,
    snapshotId: 'snapshot-ai-test',
    tabs: buildFinancingLedgerTabs(),
    sourceType: 'review-dataset'
  });
}

describe('融资管理 AI 上下文', () => {
  beforeEach(() => localStorage.clear());

  it('向 AI 提供当前业务摘要和可核对台账，不暴露内部 Store 对象', () => {
    const store = createStore();
    const context = buildFinancingAiContext(store, 'credit');

    expect(context).toMatchObject({
      source: 'financing-dashboard',
      dataSource: 'review-dataset',
      snapshotId: 'snapshot-ai-test',
      activeLedger: 'credit'
    });
    expect(context.kpis.totalOutstanding).toBeGreaterThan(0);
    expect(context.ledgers.loans.rowCount).toBeGreaterThan(0);
    expect(context.ledgers.loans.rows[0]).not.toHaveProperty('sourceRecord');
    expect(context).not.toHaveProperty('store');
    expect(JSON.stringify(context)).not.toContain('function');
  });

  it('空态上下文明确标记数据不足，不能伪造演示指标', () => {
    const store = createFinancingStore({ tabs: buildFinancingLedgerTabs(), sourceType: 'empty' });
    const context = buildFinancingAiContext(store);

    expect(context.dataSource).toBe('empty');
    expect(context.kpis.totalOutstanding).toBe(0);
    expect(context.ledgers.loans.rowCount).toBe(0);
    expect(context.alerts).toEqual({ principal: 0, interest: 0, other: 0 });
  });
});
