// 预测页断言卡派生测试：3 张卡的结构、结论分段（荧光笔 hl 标记）与置信度推导。

import { describe, expect, it } from 'vitest';
import { buildAssertionCards, dataCompleteCount } from './forecast-assertions';
import type { ForecastModel } from '../../services/forecast/forecast-types';
import type { ForecastRiskMetrics } from '../../services/forecast/forecast-calc';

const RISK: ForecastRiskMetrics = {
  lowestEnding: 420000,
  lowestDate: new Date('2026-09-02T00:00:00'),
  lowDaysCount: 2,
  eventCount: 18,
  lowestText: '42万',
  gapDayText: '9/2',
  lowDaysText: '2 期',
  analysisText: '遗留字段（页面已改用断言卡）',
  lowestTotalLiquidity: 520000,
  lowestTotalLiquidityDate: new Date('2026-09-02T00:00:00'),
  lowestTotalLiquidityText: '52万',
  belowSafeCount: 1,
  rigidRatio: 0.8,
  adjustableTotal: 100000
};

const MODEL: ForecastModel = {
  source: 'review-dataset',
  dataset: {},
  balanceDate: '2026-08-13',
  bankBalance: 3200000,
  availableCredit: 1500000,
  monthlyReceivable: 800000,
  billAssets: 600000,
  totalLiquidity: 5300000,
  bankBalanceShare: 0.6,
  creditShare: 0.28,
  safeLine: 1000000,
  cycleDays: 84,
  events: [],
  counts: { bankAccounts: 1, receivables: 1, payables: 1, bills: 1, credits: 1, events: 1 }
};

describe('dataCompleteCount', () => {
  it('统计六项资料中已确认的项数', () => {
    expect(dataCompleteCount(MODEL)).toBe(6);
    expect(dataCompleteCount({ ...MODEL, counts: { ...MODEL.counts, bills: 0 } })).toBe(5);
    expect(dataCompleteCount(null)).toBe(0);
  });
});

describe('buildAssertionCards', () => {
  const cards = buildAssertionCards({
    risk: RISK,
    safeLine: 1000000,
    model: MODEL,
    bankShareText: '60.0%',
    creditShareText: '28.0%'
  });

  it('返回 3 张卡（综合水位 / 缺口风险 / 备付建议）', () => {
    expect(cards.map(card => card.key)).toEqual(['water', 'gap', 'liquidity']);
    expect(cards.map(card => card.no)).toEqual([1, 2, 3]);
  });

  it('卡①结论含荧光笔高亮的最低水位与安全线', () => {
    const [water] = cards;
    const hlText = water.conclusion.filter(seg => seg.hl).map(seg => seg.t);
    expect(hlText).toContain('42万');
    expect(hlText).toContain('100 万');
    expect(water.conclusion.some(seg => seg.t.includes('9/2'))).toBe(true);
    // 依据行复用底表/事项派生，不重复口径
    expect(water.evidence.some(line => line.includes('18 个现金流事项'))).toBe(true);
  });

  it('卡②结论含低位持续期数与头寸占比', () => {
    const [, gap] = cards;
    const hlText = gap.conclusion.filter(seg => seg.hl).map(seg => seg.t);
    expect(hlText).toContain('2 期');
    expect(hlText).toContain('60.0%');
    expect(gap.evidence.some(line => line.includes('安全线 × 60%'))).toBe(true);
  });

  it('卡③结论含可动用头寸与备付建议，依据行拆解头寸构成', () => {
    const [, , liquidity] = cards;
    const hlText = liquidity.conclusion.filter(seg => seg.hl).map(seg => seg.t);
    expect(hlText).toContain('530 万');
    expect(liquidity.conclusion.some(seg => seg.t.includes('提用授信 + 贴现票据'))).toBe(true);
    expect(liquidity.evidence.some(line => line.includes('银行余额 320 万'))).toBe(true);
    expect(liquidity.evidence.some(line => line.includes('已批未提授信 150 万'))).toBe(true);
    expect(liquidity.evidence.some(line => line.includes('票据存量 60 万'))).toBe(true);
  });

  it('置信度：六项全确认 → confirmed；部分确认 → partial', () => {
    expect(cards.every(card => card.confidence.level === 'confirmed')).toBe(true);
    expect(cards[0].confidence.label).toContain('6/6');
    const partial = buildAssertionCards({
      risk: RISK,
      safeLine: 1000000,
      model: { ...MODEL, counts: { ...MODEL.counts, receivables: 0, payables: 0 } },
      bankShareText: '60.0%',
      creditShareText: '28.0%'
    });
    expect(partial[0].confidence.level).toBe('partial');
    expect(partial[0].confidence.label).toContain('4/6');
  });

  it('无模型时头寸按 0 兜底且置信度标注演示数据', () => {
    const cards = buildAssertionCards({
      risk: RISK,
      safeLine: 1000000,
      model: null,
      bankShareText: '--',
      creditShareText: '--'
    });
    expect(cards[2].conclusion.some(seg => seg.t.includes('0 万'))).toBe(true);
    expect(cards[0].confidence.level).toBe('partial');
    expect(cards[0].confidence.label).toContain('演示数据');
  });
});
