// 经营分析 Store：模块 / 口径 / 手动补录 / 异动穿透 / 本地问答的领域测试。

import { describe, expect, it } from 'vitest';
import { createAnalysisStore } from './analysis-store';
import { parseIndicatorModel, answerAnalysisQuestion, analysisQuestions } from './analysis-session';
import type { AnalysisStore } from '../../types/business-analysis';
import fixture from '../../../tests/fixtures/analysis/indicator-dataset.json';

function createStore(): AnalysisStore {
  const model = parseIndicatorModel(fixture);
  expect(model).not.toBeNull();
  return createAnalysisStore({ model: model as NonNullable<typeof model> });
}

describe('createAnalysisStore', () => {
  it('读取指标底表：四大模块与指标组齐全', () => {
    const store = createStore();
    const state = store.getState();
    expect(state.model?.modules.length).toBe(4);
    expect(store.getModule('finance')?.groups.length).toBe(4);
    expect(store.getModule('revenue')?.groups.length).toBe(4);
    expect(store.getModule('cashflow')?.groups.length).toBe(3);
    // 偿债与流动性 5 个指标卡（PRD 5.1 默认组）
    const solvency = store.getModule('finance')?.groups.find(group => group.key === 'solvency');
    expect(solvency?.metrics.length).toBe(5);
  });

  it('模块切换只影响 activeModule，触发订阅事件', () => {
    const store = createStore();
    const events: string[] = [];
    const unsubscribe = store.subscribe((_state, event) => events.push(event.type));
    store.setActiveModule('revenue');
    expect(store.getState().activeModule).toBe('revenue');
    expect(events).toContain('module-change');
    unsubscribe();
  });

  it('口径切换（集团合并 / 子公司拆分）', () => {
    const store = createStore();
    store.setScope('a');
    expect(store.getState().scope).toBe('a');
    store.setScope('group');
    expect(store.getState().scope).toBe('group');
  });

  it('缺数据指标手动补录：收入预算达成率 = 实际收入 ÷ 补录预算 × 100%', () => {
    const store = createStore();
    const metric = store.getModule('revenue')?.groups.find(group => group.key === 'scale')
      ?.metrics.find(item => item.key === 'budgetRate');
    expect(metric?.completeness).toBe('missing');
    // 实际收入 12,500 万 ÷ 预算 13,000 万 ≈ 96.2%
    const result = store.applyManualMetric('budgetRate', 13000);
    expect(result.ok).toBe(true);
    expect(result.value).toBeCloseTo(96.2, 1);
    const after = store.getModule('revenue')?.groups.find(group => group.key === 'scale')
      ?.metrics.find(item => item.key === 'budgetRate');
    expect(after?.completeness).toBe('approx');
    // 非法输入拒绝
    expect(store.applyManualMetric('budgetRate', -1).ok).toBe(false);
  });

  it('图表与异动：现金流模块 3 条折线，四类异动五层穿透结构完整', () => {
    const store = createStore();
    expect(store.getCharts('cashflow').length).toBe(3);
    expect(store.getCharts('finance').length).toBe(3);
    const anomalies = store.getAnomalies();
    expect(anomalies.length).toBe(4);
    anomalies.forEach(anomaly => {
      expect(anomaly.layers.fact).toBeTruthy();
      expect(anomaly.layers.cause.length).toBeGreaterThan(0);
      expect(anomaly.layers.evidence.length).toBeGreaterThan(0);
      expect(anomaly.layers.action.length).toBeGreaterThan(0);
      expect(anomaly.contributions.length).toBeGreaterThan(0);
    });
  });

  it('refresh 原地回流：确认新模型后重置口径与手动补录', () => {
    const store = createStore();
    store.applyManualMetric('budgetRate', 13000);
    store.setScope('b');
    store.setActiveModule('cost');
    store.refresh(parseIndicatorModel(fixture));
    const state = store.getState();
    expect(state.scope).toBe('group');
    expect(state.activeModule).toBe('finance');
    expect(Object.keys(state.manualMetrics)).toHaveLength(0);
  });
});

describe('本地问答与推荐提问', () => {
  it('推荐提问按模块切换词表（PRD 表 15）', () => {
    expect(analysisQuestions('finance')).toContain('流动比率下降主要由哪几家子公司造成？');
    expect(analysisQuestions('revenue')).toContain('收入增长是否来自单一客户或单一产品线？');
    expect(analysisQuestions('cost')).toContain('管理费用上升是哪些供应商或项目造成的？');
    expect(analysisQuestions('cashflow')).toContain('经营现金流转弱与应收、存货还是付款节奏有关？');
  });

  it('命中关键词时从底表取数拼答；未命中给引导语', () => {
    const model = parseIndicatorModel(fixture) as NonNullable<ReturnType<typeof parseIndicatorModel>>;
    const answer = answerAnalysisQuestion('流动比率下降主要由哪几家子公司造成？', model);
    expect(answer).toContain('流动比率');
    expect(answer).toContain('1.28');
    const fallback = answerAnalysisQuestion('随便问点什么', model);
    expect(fallback).toContain('我可以回答');
  });
});
