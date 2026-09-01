// 付款审核 Store：过滤、人工覆盖判定、统计、导出与上传确认回流的领域测试。

import { describe, expect, it } from 'vitest';
import { createReimburseStore } from './reimburse-store';
import { parseReimburseClaims, parseReimburseHistory } from './reimburse-session';
import fixture from '../../../tests/fixtures/reimburse/standard-dataset.json';

describe('createReimburseStore', () => {
  it('从 fixture 解析 6 单并计算统计卡（结论由规则引擎推导）', () => {
    const store = createReimburseStore({
      claims: parseReimburseClaims(fixture),
      history: parseReimburseHistory(fixture),
      today: '2026-08-17'
    });
    const stats = store.getStats();
    expect(store.getState().claims.length).toBe(6);
    // 通过 4（金戈、黄颖×2、黄蕾）/ 存疑 0 / 打回 2（任雁鸣东星斑违规、张大壮地点/审批链异常）
    expect(stats.passCount).toBe(4);
    expect(stats.warnCount).toBe(0);
    expect(stats.rejectCount).toBe(2);
    expect(stats.totalAmount).toBe(48 + 898 + 440.70 + 727 + 3089 + 138.70);
  });

  it('状态过滤只返回对应结论的单据', () => {
    const store = createReimburseStore({ claims: parseReimburseClaims(fixture), history: parseReimburseHistory(fixture) });
    store.setFilter('reject');
    const rejects = store.filteredClaims();
    expect(rejects.length).toBe(2);
    expect(rejects.every(claim => store.effectiveStatus(claim) === 'reject')).toBe(true);
    store.setFilter('all');
    expect(store.filteredClaims().length).toBe(6);
  });

  it('人工覆盖判定优先于 AI 结论，并支持撤销', () => {
    const store = createReimburseStore({ claims: parseReimburseClaims(fixture), history: parseReimburseHistory(fixture) });
    const claim = store.getState().claims.find(item => item.claimId === 'BX-2026-1005')!;
    expect(store.effectiveStatus(claim)).toBe('reject');
    store.setOverride(claim.__id, 'pass');
    expect(store.effectiveStatus(claim)).toBe('pass');
    expect(store.isOverridden(claim.__id)).toBe(true);
    store.deleteOverride(claim.__id);
    expect(store.effectiveStatus(claim)).toBe('reject');
  });

  it('人工覆盖后统计卡联动', () => {
    const store = createReimburseStore({ claims: parseReimburseClaims(fixture), history: parseReimburseHistory(fixture) });
    const claim = store.getState().claims.find(item => item.claimId === 'BX-2026-1006')!;
    store.setOverride(claim.__id, 'warn');
    const stats = store.getStats();
    expect(stats.rejectCount).toBe(1);
    expect(stats.warnCount).toBe(1);
  });

  it('reviewOf 输出完整复核详情（三单匹配 + 规则命中 + 建议动作 + 专项校验块）', () => {
    const store = createReimburseStore({ claims: parseReimburseClaims(fixture), history: parseReimburseHistory(fixture) });
    const claim = store.getClaim('claim-bx-1001')!;
    const review = store.reviewOf(claim);
    expect(review.checks.length).toBe(11); // R-01 ~ R-06 + 5 新增专项
    expect(review.checks.every(item => ['pass', 'warn', 'fail'].includes(item.level))).toBe(true);
    // 专项校验块 7 个
    expect(review.validations).toBeDefined();
    expect(review.validations.length).toBe(7);
  });

  it('exportRows 生成报告导出明细（含有效结论）', () => {
    const store = createReimburseStore({ claims: parseReimburseClaims(fixture), history: parseReimburseHistory(fixture) });
    const rows = store.exportRows();
    expect(rows.length).toBe(6);
    const rejectRow = rows.find(row => row[0] === 'BX-2026-1005')!;
    expect(rejectRow[9]).toBe('已打回');
  });

  it('上传确认后 refresh 原地回流，重置筛选与覆盖并触发订阅', () => {
    const store = createReimburseStore({ claims: parseReimburseClaims(fixture), history: parseReimburseHistory(fixture) });
    store.setFilter('warn');
    const claim = store.getState().claims[0];
    store.setOverride(claim.__id, 'pass');
    const events: string[] = [];
    const unsubscribe = store.subscribe((_state, event) => events.push(event.type));
    store.refresh({ claims: [], history: [], sourceType: 'empty' });
    expect(events).toContain('refresh');
    expect(store.getState().source.type).toBe('empty');
    expect(store.getState().filter).toBe('all');
    expect(store.getState().overrides).toEqual({});
    expect(store.getState().claims.length).toBe(0);
    unsubscribe();
  });
});
