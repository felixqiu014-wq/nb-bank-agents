// 资金预测派生计算测试：日流水装配、条件叠加、聚合、风险派生与沙盘规则。

import { describe, expect, it } from 'vitest';
import type { ForecastGranularity } from './forecast-types';
import {
  aggregate,
  applyConds,
  buildOriginal,
  canOverwriteConditions,
  computeRiskMetrics,
  defaultConditionDate,
  diso,
  fmtWan,
  genUploadedOriginal,
  historyConds,
  normalizeCondition,
  validateSandboxCondition
} from './forecast-calc';

const START = new Date('2026-08-13T00:00:00');

const events = [
  { id: 'F1', date: '2026-08-14', category: 'operating' as const, type: '经营流入', name: '现销回款', amount: 420000, source: '现金流事件汇总' },
  { id: 'F2', date: '2026-08-15', category: 'operating' as const, type: '经营流出', name: '工资社保', amount: -2120000, source: '现金流事件汇总' },
  { id: 'F3', date: '2026-08-20', category: 'investing' as const, type: '投资流出', name: '设备款', amount: -1200000, source: '现金流事件汇总' }
];

describe('genUploadedOriginal / buildOriginal', () => {
  it('把事件按日期映射到日流水并保留底表依据', () => {
    const daily = genUploadedOriginal(START, 14, events);
    expect(daily).toHaveLength(14);
    expect(daily[1].opIn).toBe(420000);       // 8/14
    expect(daily[2].opOut).toBe(2120000);     // 8/15
    expect(daily[7].ivOut).toBe(1200000);     // 8/20
    expect(daily[1].details[0]).toEqual(['经营流入', '现销回款', 420000, '现金流事件汇总']);
  });

  it('区间外事件忽略；无模型时 buildOriginal 返回空数组', () => {
    const daily = genUploadedOriginal(START, 2, events);
    expect(daily[1].ivOut).toBe(0);
    expect(buildOriginal(START, 14, null)).toEqual([]);
  });
});

describe('applyConds / historyConds（沙盘叠加）', () => {
  it('把条件金额叠加到指定日期，并写入人工调整明细', () => {
    const base = genUploadedOriginal(START, 14, events);
    const conds = [
      { id: 1, type: 'op_out' as const, item: '供应商A货款', amount: 500000, date: '2026-08-16' },
      { id: 2, type: 'fn_in' as const, item: '', amount: 300000, date: '2026-08-18' }
    ];
    const out = applyConds(base, conds, START);
    expect(out[3].opOut).toBe(500000);
    expect(out[5].fnIn).toBe(300000);
    expect(out[3].details).toContainEqual(['经营流出', '供应商A货款', -500000, '人工调整 · 沙盘']);
    // 不修改原数组
    expect(base[3].opOut).toBe(0);
  });

  it('区间外条件忽略；historyConds 平铺历史覆盖条件', () => {
    const base = genUploadedOriginal(START, 14, events);
    const out = applyConds(base, [{ id: 1, type: 'op_in' as const, item: 'x', amount: 1, date: '2026-09-01' }], START);
    expect(out[0].opIn).toBe(0);

    const history = [
      { id: 100, time: new Date(), timeText: '10:30', conds: [{ id: 1, type: 'op_in' as const, item: 'a', amount: 1, date: '2026-08-13' }] },
      { id: 101, time: new Date(), timeText: '11:00', conds: [{ id: 2, type: 'op_out' as const, item: 'b', amount: 2, date: '2026-08-14' }] }
    ];
    expect(historyConds(history)).toHaveLength(2);
  });
});

describe('aggregate（周期聚合与期末水位）', () => {
  it('日粒度：每期 1 天，期末 = 期初 + 流入 − 流出', () => {
    const base = genUploadedOriginal(START, 14, events);
    const periods = aggregate(base, 'day', 3200000);
    expect(periods).toHaveLength(14);
    expect(periods[0].ending).toBe(3200000);           // 8/13 无流水
    expect(periods[1].ending).toBe(3200000 + 420000);  // 8/14
    expect(periods[2].ending).toBe(3200000 + 420000 - 2120000); // 8/15
    expect(periods[7].ending).toBe(3200000 + 420000 - 2120000 - 1200000); // 8/20
  });

  it('周粒度：7 天一组并生成区间标签', () => {
    const base = genUploadedOriginal(START, 14, events);
    const periods = aggregate(base, 'week', 0);
    expect(periods).toHaveLength(2);
    expect(periods[0].label).toBe('8/13~8/19');
    expect(periods[0].inflow).toBe(420000);
    expect(periods[0].outflow).toBe(2120000);
    expect(periods[0].ending).toBe(420000 - 2120000);
    expect(periods[1].ending).toBe(periods[0].ending - 1200000);
  });

  it('月粒度：30 天一组（84 天 → 3 期）', () => {
    const base = genUploadedOriginal(START, 84, events);
    const periods = aggregate(base, 'month', 0);
    expect(periods).toHaveLength(3);
  });
});

describe('computeRiskMetrics（风险五要素与预警分析）', () => {
  it('从聚合周期推导最低水位、低位持续与预警文本', () => {
    const base = genUploadedOriginal(START, 14, events);
    const periods = aggregate(base, 'week', 3200000);
    const risk = computeRiskMetrics(periods, 2000000, base);

    expect(risk.lowestEnding).toBe(3200000 + 420000 - 2120000 - 1200000);
    expect(risk.gapDayText).toBe('8/20');
    // 周粒度 2 期：第 2 期末位 30 万 < 安全线 200 万 × 60% → 1 期
    expect(risk.lowDaysText).toBe('1 期');
    expect(risk.eventCount).toBe(3);
    expect(risk.lowestText).toBe(fmtWan(3200000 + 420000 - 2120000 - 1200000) + '万');
    expect(risk.analysisText).toContain('预警分析：预测期最低水位出现在 8/20');
    expect(risk.analysisText).toContain('预测期共识别 3 个现金流事项');
    expect(risk.analysisText).toContain('代表事项包括');
  });
});

describe('沙盘领域规则', () => {
  it('normalizeCondition：细项缺省补「人工增补」（意见#7）', () => {
    expect(normalizeCondition({ type: 'op_in', item: '   ', amount: 100, date: '2026-08-20' }, 1).item).toBe('人工增补');
    expect(normalizeCondition({ type: 'op_in', item: '租金', amount: 100, date: '2026-08-20' }, 2).item).toBe('租金');
  });

  it('validateSandboxCondition：金额或时间缺失给出提示', () => {
    expect(validateSandboxCondition(0, '2026-08-20')).toBe('请填写金额与时间');
    expect(validateSandboxCondition(100, '')).toBe('请填写金额与时间');
    expect(validateSandboxCondition(100, '2026-08-20')).toBeNull();
  });

  it('canOverwriteConditions：需已开启模拟盘且有变动条件', () => {
    expect(canOverwriteConditions(false, [{ id: 1, type: 'op_in', item: 'x', amount: 1, date: '2026-08-20' }])).toBe(false);
    expect(canOverwriteConditions(true, [])).toBe(false);
    expect(canOverwriteConditions(true, [{ id: 1, type: 'op_in', item: 'x', amount: 1, date: '2026-08-20' }])).toBe(true);
  });

  it('defaultConditionDate：起始日 +7 天', () => {
    expect(defaultConditionDate(START)).toBe(diso(new Date(START.getTime() + 7 * 86400000)));
  });
});

describe('gran 切换与 diso 工具', () => {
  it('diso 输出 ISO 日期（toISOString 语义），非法值返回空串', () => {
    expect(diso(START)).toBe(START.toISOString().slice(0, 10));
    expect(diso(new Date('invalid'))).toBe('');
  });

  it('aggregate 支持三种粒度枚举', () => {
    const base = genUploadedOriginal(START, 14, events);
    (['day', 'week', 'month'] as ForecastGranularity[]).forEach(gran => {
      expect(aggregate(base, gran, 0).length).toBeGreaterThan(0);
    });
  });
});
