// 资金预测 AI 上下文与沙盘意图识别测试。

import { describe, expect, it } from 'vitest';
import type { ForecastModel } from './forecast-types';
import { buildForecastAiContext, detectForecastIntent } from './forecast-ai-context';

const MODEL: ForecastModel = {
  source: 'review-dataset',
  dataset: null,
  balanceDate: '2026-07-31',
  bankBalance: 3200000,
  availableCredit: 9000000,
  monthlyReceivable: 2050000,
  billAssets: 2650000,
  totalLiquidity: 14900000,
  bankBalanceShare: 3200000 / 14900000,
  creditShare: 9000000 / 14900000,
  safeLine: 2000000,
  cycleDays: 84,
  events: [
    { id: 'F1', date: '2026-08-14', category: 'operating', type: '经营流入', name: '现销回款', amount: 420000, source: '现金流事件汇总' }
  ],
  counts: { bankAccounts: 1, receivables: 0, payables: 0, bills: 0, credits: 0, events: 1 }
};

describe('buildForecastAiContext', () => {
  it('只暴露标量摘要，不含 dataset 与原始记录对象', () => {
    const context = buildForecastAiContext({
      model: MODEL,
      source: 'uploaded',
      snapshotId: 'snap-1',
      gran: 'week',
      conds: [{ id: 1, type: 'op_out', item: '供应商A货款', amount: 500000, date: '2026-08-16' }],
      start: new Date('2026-08-13T00:00:00'),
      days: 84,
      opening: 3200000,
      safeLine: 2000000
    });

    expect(context.source).toBe('forecast-dashboard');
    expect(context.dataSource).toBe('uploaded');
    expect(context.snapshotId).toBe('snap-1');
    expect(context.gran).toBe('week');
    // 兼容旧 variables 字段
    expect(context.conds).toBe(1);
    expect(context.condItems[0]).toEqual({ type: 'op_out', label: '经营流出', item: '供应商A货款', amount: 500000, date: '2026-08-16' });
    // range 使用 diso（toISOString 语义），与 View 展示一致
    expect(context.range).toEqual({
      start: new Date('2026-08-13T00:00:00').toISOString().slice(0, 10),
      end: new Date(new Date('2026-08-13T00:00:00').getTime() + 84 * 86400000).toISOString().slice(0, 10)
    });
    expect(context.kpis.bankBalance).toBe(3200000);
    expect(context.safeLine).toBe(2000000);
    expect(context.events).toHaveLength(1);
    expect(context.events[0]).not.toHaveProperty('sourceRecord');
  });

  it('空态下 KPI 回退为 0，事件为空', () => {
    const context = buildForecastAiContext({
      model: null,
      source: 'empty',
      snapshotId: '',
      gran: 'day',
      conds: [],
      start: new Date('2026-08-13T00:00:00'),
      days: 84,
      opening: 0,
      safeLine: 0
    });
    expect(context.dataSource).toBe('empty');
    expect(context.kpis.bankBalance).toBe(0);
    expect(context.events).toEqual([]);
  });
});

describe('detectForecastIntent（沙盘意图识别）', () => {
  it('识别推迟付款为沙盘条件（op_out + 延期天数）', () => {
    const intent = detectForecastIntent('把给供应商A的100万付款推迟15天');
    expect(intent).toEqual({
      kind: 'sandbox',
      type: 'op_out',
      item: '供应商A货款',
      amount: 100,
      delay: 15
    });
  });

  it('识别回款/收入为经营流入', () => {
    const intent = detectForecastIntent('下个月有一笔200万回款');
    expect(intent?.kind).toBe('sandbox');
    expect(intent && intent.kind === 'sandbox' && intent.type).toBe('op_in');
  });

  it('识别买理财为 wealth 意图（不入条件区）', () => {
    const intent = detectForecastIntent('我账上有500万，想买一个3个月的理财');
    expect(intent).toEqual({ kind: 'wealth', amount: 500 });
  });

  it('无法识别时返回 null', () => {
    expect(detectForecastIntent('今天天气怎么样')).toBeNull();
    expect(detectForecastIntent('无金额的付款')).toBeNull();
  });
});
