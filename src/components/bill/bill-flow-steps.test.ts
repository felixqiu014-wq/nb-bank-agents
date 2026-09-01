// 票据状态流转路径（B04）：6 态 steps 构建单测
// 语义依据：types/bill.ts BILL_STATUS_TRANSITIONS
// （持有 → 背书/贴现/托收；托收 → 兑付；其余终态；逾期可恢复为持有/托收/兑付）。

import { describe, expect, it } from 'vitest';
import { buildBillFlowSteps } from './bill-flow-steps';

describe('buildBillFlowSteps（状态流转 → ScopeRails steps）', () => {
  it('holding：当前态 active + 三分支下一步 todo（背书/贴现/托收）', () => {
    const steps = buildBillFlowSteps('holding');
    expect(steps.map(item => item.key)).toEqual(['holding', 'endorsed', 'discounted', 'collected']);
    expect(steps[0].state).toBe('active');
    expect(steps.slice(1).every(item => item.state === 'todo')).toBe(true);
  });

  it('collected：持有 done → 托收 active → 兑付 todo（唯一续链）', () => {
    const steps = buildBillFlowSteps('collected');
    expect(steps.map(item => item.state)).toEqual(['done', 'active', 'todo']);
    expect(steps.map(item => item.key)).toEqual(['holding', 'collected', 'paid']);
  });

  it('paid：终态，路径全部达成（持有→托收 done，兑付 active）', () => {
    const steps = buildBillFlowSteps('paid');
    expect(steps.map(item => item.key)).toEqual(['holding', 'collected', 'paid']);
    expect(steps.map(item => item.state)).toEqual(['done', 'done', 'active']);
  });

  it('endorsed / discounted：终态，展示已达成路径（持有 done → 终态 active）', () => {
    expect(buildBillFlowSteps('endorsed').map(item => [item.key, item.state]))
      .toEqual([['holding', 'done'], ['endorsed', 'active']]);
    expect(buildBillFlowSteps('discounted').map(item => [item.key, item.state]))
      .toEqual([['holding', 'done'], ['discounted', 'active']]);
  });

  it('overdue：异常态 risk 徽标 + 恢复路径 todo（持有/托收/兑付）', () => {
    const steps = buildBillFlowSteps('overdue');
    expect(steps[0]).toMatchObject({ key: 'overdue', state: 'active', badge: 1, badgeTone: 'risk' });
    expect(steps.slice(1).map(item => item.state).every(state => state === 'todo')).toBe(true);
  });
});
