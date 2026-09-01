// 经营分析 Store：模块 / 口径 / 手动补录 / 异动穿透 / 本地问答的领域测试。

import { describe, expect, it } from 'vitest';
import { createAnalysisStore } from './analysis-store';
import { parseIndicatorModel, answerAnalysisQuestion, analysisQuestions } from './analysis-session';
import standardDataset from '../../../tests/fixtures/analysis/standard-dataset.json';
import type { AnalysisStore } from '../../types/business-analysis';
import fixture from '../../../tests/fixtures/analysis/indicator-dataset.json';

function createStore(): AnalysisStore {
  const model = parseIndicatorModel(fixture);
  expect(model).not.toBeNull();
  return createAnalysisStore({ model: model as NonNullable<typeof model> });
}

describe('分析会话数据链路', () => {
  it('标准确认快照没有 indicatorModel 时也能生成四大模块', () => {
    const model = parseIndicatorModel(standardDataset);
    expect(model?.modules.map(module => module.key)).toEqual(['finance', 'revenue', 'cost', 'cashflow']);
    expect(model?.periods.current.key).toBe('2026-07');
  });

  it('标准数据集：销售费用预算不得被当成收入预算，缺失的预算达成率支持手动补录', () => {
    const model = parseIndicatorModel(standardDataset);
    expect(model).not.toBeNull();
    const metric = model?.modules.find(module => module.key === 'revenue')?.groups
      .flatMap(group => group.metrics)
      .find(item => item.key === 'budgetRate');
    // 回归防线：fixture 预算表仅有“销售费用”费用预算行，达成率必须保持缺失（不得算出 10160%）。
    expect(metric?.completeness).toBe('missing');
    expect(metric?.current).toBeNull();
    // 代入过程展示实际收入，缺失预算显式留“？”：手动补录按“实际收入 ÷ 补录预算 × 100%”取数。
    expect(metric?.substitution).toContain('25,400 万 ÷ ？（预算收入缺失）');
    const store = createAnalysisStore({ model });
    // 实际收入 25,400 万 ÷ 补录预算 26,000 万 ≈ 97.7%
    const result = store.applyManualMetric('budgetRate', 26000);
    expect(result.ok).toBe(true);
    expect(result.value).toBeCloseTo(97.7, 1);
  });

  it('标准确认数据集：图表按 PRD 结构生成（finance 雷达图 + cashflow 三折线），数据全部来自确认记录', () => {
    const model = parseIndicatorModel(standardDataset);
    expect(model).not.toBeNull();

    // finance：3 图且第一张为营运能力雷达图（PRD 图 1）
    const finance = model!.charts.finance;
    expect(finance.length).toBe(3);
    expect(finance[0].type).toBe('radar');
    expect(finance[0].title).toBe('营运能力雷达图');
    expect(finance[0].indicators).toEqual(['应收账款周转率', '存货周转率', '流动资产周转率', '总资产周转率', '固定资产周转率']);
    const radarSeries = finance[0].series || [];
    expect(radarSeries.length).toBe(2); // 本期 vs 对比期
    radarSeries.forEach(serie => {
      expect(serie.values.length).toBe(finance[0].indicators?.length);
      expect(serie.values.slice(0, 4).every(value => Number(value) > 0)).toBe(true);
      expect(Number.isFinite(serie.values[4])).toBe(true);
    });
    // 其余两图：资产负债结构（bar）+ 营运效率趋势（line）
    expect(finance[1].type).toBe('bar');
    expect(finance[1].categories).toEqual(['流动资产', '流动负债', '所有者权益']);
    expect(finance[2].type).toBe('line');
    expect(finance[2].categories).toEqual(['2026-06', '2026-07']);

    // cashflow：3 张折线（经营 / 投资 / 筹资，PRD 图 11-13）
    const cashflow = model!.charts.cashflow;
    expect(cashflow.length).toBe(3);
    expect(cashflow.map(chart => chart.type)).toEqual(['line', 'line', 'line']);
    expect(cashflow[0].series?.[0]?.name).toBe('经营活动净现金流');
    // 经营净现金流按期间汇总：2026-06 = 800+400+300 = 1500；2026-07 = 1500+500-500 = 1500
    expect(cashflow[0].series?.[0]?.values).toEqual([1500, 1500]);

    // revenue：收入与毛利趋势（barLine 双轴）+ 主体收入结构（PRD 图 4）
    const revenue = model!.charts.revenue;
    expect(revenue.length).toBeGreaterThanOrEqual(2);
    expect(revenue[0].type).toBe('barLine');
    expect(revenue[0].bar?.values).toEqual([24000, 25400]);
    expect(revenue[0].line?.values?.length).toBe(2);

    // cost：成本与费用结构（堆叠柱）+ 费用率拆解（PRD 图 8-9）
    const cost = model!.charts.cost;
    expect(cost.length).toBeGreaterThanOrEqual(2);
    expect(cost[0].type).toBe('stackBar');
    expect(cost[1].type).toBe('bar');

    // 不 import/兜底 indicator-dataset：缺少客户 / 供应商 / 账龄明细时不生成对应图表
    const allCharts = Object.values(model!.charts).flat();
    expect(allCharts.some(chart => /客户/.test(chart.title))).toBe(false);
    expect(allCharts.some(chart => /供应商/.test(chart.title))).toBe(false);
    expect(allCharts.some(chart => /账龄/.test(chart.title))).toBe(false);
  });
});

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
    // L7：补录值单独存于 manualMetrics（单一数据源），不原地改写模型。
    const after = store.getModule('revenue')?.groups.find(group => group.key === 'scale')
      ?.metrics.find(item => item.key === 'budgetRate');
    expect(after?.completeness).toBe('missing'); // 模型元数据不被污染
    expect(store.getState().manualMetrics['budgetRate']?.value).toBeCloseTo(96.2, 1);
    expect(store.getState().manualMetrics['budgetRate']?.note).toContain('手动补录');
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
