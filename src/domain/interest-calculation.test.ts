/**
 * 利息测算引擎单元测试
 * 基准算例：计算逻辑.xlsx Sheet2（贷款 1000 万、2020/11/1 起息、每月 5 日付息、
 * 每月 8 日调利率 3.85%→3.8%→3.75%、还本 600(2020/11/25)/300(2020/12/18)/100(2021/1/1)）
 * 四模式合计：模式一 360 算头不算尾 3.65444444444444
 *             模式二 360 算头又算尾 3.75944444444444
 *             模式三 365 算头不算尾 3.60438356164384
 *             模式四 365 算头又算尾 3.70794520547945
 */

import { describe, expect, it } from 'vitest';
import {
  calculateInterest,
  type InterestCalculationInput
} from './interest-calculation';

function baseInput(overrides: Partial<InterestCalculationInput> = {}): InterestCalculationInput {
  return {
    startDate: '2020/11/1',
    amount: 1000,
    initialRate: 0.0385,
    rateAdjustments: [
      { date: '2020/11/8', rate: 0.038 },
      { date: '2020/12/8', rate: 0.0375 }
    ],
    interestDates: ['2020/11/5', '2020/12/5'],
    principalPayments: [
      { date: '2020/11/25', amount: 600 },
      { date: '2020/12/18', amount: 300 },
      { date: '2021/1/1', amount: 100 }
    ],
    basis: 360,
    method: 'exclude-end',
    ...overrides
  };
}

describe('利息测算引擎 · 四模式基准算例', () => {
  it('模式一：360 天 算头不算尾，总利息 3.65444444444444', () => {
    const result = calculateInterest(baseInput());
    expect(result.totalInterest).toBeCloseTo(3.65444444444444, 6);
  });

  it('模式二：360 天 算头又算尾，总利息 3.75944444444444', () => {
    const result = calculateInterest(baseInput({
      method: 'include-both-ends'
    }));
    expect(result.totalInterest).toBeCloseTo(3.75944444444444, 6);
  });

  it('模式三：365 天 算头不算尾，总利息 3.60438356164384', () => {
    const result = calculateInterest(baseInput({ basis: 365 }));
    expect(result.totalInterest).toBeCloseTo(3.60438356164384, 6);
  });

  it('模式四：365 天 算头又算尾，总利息 3.70794520547945', () => {
    const result = calculateInterest(baseInput({
      basis: 365,
      method: 'include-both-ends'
    }));
    expect(result.totalInterest).toBeCloseTo(3.70794520547945, 6);
  });
});

describe('利息测算引擎 · 模式一分段明细对齐算例 Sheet2 表格', () => {
  const result = calculateInterest(baseInput());
  const events = result.events;
  expect(events).toHaveLength(5);

  it('事件序列：11/5 付息 → 11/25 还本 600 → 12/5 付息 → 12/18 还本 300 → 1/1 还本 100', () => {
    expect(events.map(event => event.type)).toEqual([
      'interest', 'principal', 'interest', 'principal', 'principal'
    ]);
    expect(events[1].principal).toBe(600);
    expect(events[3].principal).toBe(300);
    expect(events[4].principal).toBe(100);
  });

  it('事件 1（11/5 付息）：单段 5 天，利率 3.85%，利息 0.534722222222222', () => {
    const event = events[0];
    expect(event.segments).toHaveLength(1);
    const segment = event.segments[0];
    expect(segment.days).toBe(5);
    expect(segment.rate).toBe(0.0385);
    expect(segment.principal).toBe(1000);
    expect(segment.interest).toBeCloseTo(0.534722222222222, 6);
    expect(event.interest).toBeCloseTo(0.534722222222222, 6);
  });

  it('事件 2（11/25 还本 600）：两段 2 天 3.85% + 17 天 3.8%，合计 1.205', () => {
    const event = events[1];
    expect(event.segments).toHaveLength(2);
    const [first, second] = event.segments;
    expect(first.days).toBe(2);
    expect(first.rate).toBe(0.0385);
    expect(first.interest).toBeCloseTo(0.128333333333333, 6);
    expect(second.days).toBe(17);
    expect(second.rate).toBe(0.038);
    expect(second.interest).toBeCloseTo(1.07666666666667, 6);
    expect(event.interest).toBeCloseTo(1.205, 3);
    // 还本后剩余本金
    expect(event.remainingAfter).toBe(400);
  });

  it('事件 3（12/5 付息）：计息本金为剩余 400，两段合计 1.26777777777778', () => {
    const event = events[2];
    expect(event.principal).toBe(400);
    expect(event.segments[0].days).toBe(2);
    expect(event.segments[0].rate).toBe(0.0385);
    expect(event.segments[0].interest).toBeCloseTo(0.0855555555555556, 6);
    expect(event.segments[1].days).toBe(28);
    expect(event.segments[1].rate).toBe(0.038);
    expect(event.segments[1].interest).toBeCloseTo(1.18222222222222, 6);
    expect(event.interest).toBeCloseTo(1.26777777777778, 6);
  });

  it('事件 4（12/18 还本 300）：两段 2 天 3.8% + 10 天 3.75%，合计 0.375833333333333', () => {
    const event = events[3];
    expect(event.segments[0].days).toBe(2);
    expect(event.segments[0].rate).toBe(0.038);
    expect(event.segments[1].days).toBe(10);
    expect(event.segments[1].rate).toBe(0.0375);
    expect(event.segments[1].interest).toBeCloseTo(0.3125, 6);
    expect(event.interest).toBeCloseTo(0.375833333333333, 6);
    expect(event.remainingAfter).toBe(100);
  });

  it('事件 5（1/1 还本 100）：两段 2 天 3.8% + 24 天 3.75%，合计 0.271111111111111', () => {
    const event = events[4];
    expect(event.segments[0].days).toBe(2);
    expect(event.segments[0].rate).toBe(0.038);
    expect(event.segments[0].interest).toBeCloseTo(0.0211111111111111, 6);
    expect(event.segments[1].days).toBe(24);
    expect(event.segments[1].rate).toBe(0.0375);
    expect(event.segments[1].interest).toBeCloseTo(0.25, 6);
    expect(event.interest).toBeCloseTo(0.271111111111111, 6);
    expect(event.remainingAfter).toBe(0);
  });
});

describe('利息测算引擎 · 模式二分段明细（算头又算尾）', () => {
  const result = calculateInterest(baseInput({ method: 'include-both-ends' }));

  it('11/5 付息：单段 5 天', () => {
    expect(result.events[0].segments[0].days).toBe(5);
    expect(result.events[0].interest).toBeCloseTo(0.534722222222222, 6);
  });

  it('11/25 还本：2 天 3.85% + 18 天 3.8%（还本当天计息）', () => {
    const event = result.events[1];
    expect(event.segments[0].days).toBe(2);
    expect(event.segments[1].days).toBe(18);
    expect(event.segments[1].rate).toBe(0.038);
    expect(event.segments[1].interest).toBeCloseTo(1.14, 6);
    expect(event.interest).toBeCloseTo(1.26833333333333, 6);
  });

  it('12/5 付息：2 天 + 28 天（结息日当天计息）', () => {
    const event = result.events[2];
    expect(event.segments[0].days).toBe(2);
    expect(event.segments[1].days).toBe(28);
    expect(event.interest).toBeCloseTo(1.26777777777778, 6);
  });
});

describe('利息测算引擎 · 断点与边界', () => {
  it('同一日既还本又付息，两类事件都产生（付息按还本前剩余本金计，再扣还本）', () => {
    const result = calculateInterest({
      startDate: '2026/1/1',
      amount: 500,
      initialRate: 0.04,
      rateAdjustments: [],
      interestDates: ['2026/1/31'],
      principalPayments: [{ date: '2026/1/31', amount: 200 }],
      basis: 360,
      method: 'exclude-end'
    });
    expect(result.events).toHaveLength(2);
    const [interest, principal] = result.events;
    expect(interest.type).toBe('interest');
    expect(interest.principal).toBe(500); // 还本前的剩余本金
    // 1/1 起息至 1/31 结息，算头不算尾、结息日计息 → [1/1, 2/1) 共 31 天
    expect(interest.interest).toBeCloseTo(500 * 0.04 / 360 * 31, 6);
    expect(principal.type).toBe('principal');
    expect(principal.principal).toBe(200);
    expect(principal.remainingAfter).toBe(300);
  });

  it('利率调整日在计息区间外不影响该事件（11/5 付息不受 11/8 调整影响）', () => {
    const result = calculateInterest(baseInput());
    expect(result.events[0].segments).toHaveLength(1);
    expect(result.events[0].segments[0].rate).toBe(0.0385);
  });

  it('无还本仅付息：剩余本金始终不变', () => {
    const result = calculateInterest({
      startDate: '2026/1/1',
      amount: 1000,
      initialRate: 0.04,
      rateAdjustments: [{ date: '2026/2/1', rate: 0.038 }],
      interestDates: ['2026/1/31', '2026/2/28'],
      principalPayments: [],
      basis: 365,
      method: 'include-both-ends'
    });
    expect(result.events).toHaveLength(2);
    result.events.forEach(event => {
      expect(event.type).toBe('interest');
      expect(event.principal).toBe(1000);
      expect(event.remainingAfter).toBe(1000);
    });
    // 1/1~1/31 用 4%（31 天），2/1~2/28 用 3.8%（28 天）
    expect(result.events[0].interest).toBeCloseTo(1000 * 0.04 / 365 * 31, 6);
    expect(result.events[1].interest).toBeCloseTo(1000 * 0.038 / 365 * 28, 6);
  });

  it('不支持含毫秒时区的日期输入时抛出可读错误', () => {
    expect(() => calculateInterest(baseInput({ startDate: 'bad-date' }))).toThrow();
  });
});
