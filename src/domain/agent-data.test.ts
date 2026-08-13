import { describe, expect, it } from 'vitest';
import analysisFixture from '../../tests/fixtures/analysis/standard-dataset.json';
import { agentData } from './agent-data';

describe('经营分析数据模型', () => {
  it('使用测试数据集生成成本、利润和现金流模型，不依赖页面演示基线', () => {
    const model = agentData.buildAnalysisModel(analysisFixture);

    expect(model).not.toBeNull();
    expect(model?.latestPeriod).toBe('2026-07');
    expect(model?.previousPeriod).toBe('2026-06');
    expect(model?.costTrend).toHaveLength(2);
    expect(model?.costSummary?.current.total || 0).toBeGreaterThan(0);
    expect(model?.costSummary?.previous.total || 0).toBeGreaterThan(0);
    expect(model?.profitFunnel).toHaveLength(3);
    expect(model?.cashWaterfall.at(-1)?.name).toBe('期末余额');
    expect(model?.sectorContribution.length).toBeGreaterThan(0);
    expect(Number.isFinite(model?.quality.cashProfitRatio)).toBe(true);
  });

  it('没有已确认业务表时返回空模型', () => {
    expect(agentData.buildAnalysisModel({ target: 'analysis', tables: [] })).toBeNull();
  });
});
