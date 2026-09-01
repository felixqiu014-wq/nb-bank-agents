import { describe, expect, it } from 'vitest';
import {
  amountWan,
  buildFinancingDerivations,
  dateKey,
  formatCell,
  numberValue,
  normalizeRows,
  percent,
  text
} from './financing-derivations';
import type { FinancingColumn, FinancingLedger, FinancingRow, FinancingStoreState } from '../../types/financing';

/* ---------- 纯函数工具 ---------- */

describe('financing-derivations 纯函数工具', () => {
  it('numberValue 解析数值文本（去千分位/币种符号/空格）', () => {
    expect(numberValue(12.5)).toBe(12.5);
    expect(numberValue('1,234.56')).toBe(1234.56);
    expect(numberValue('￥ 1,000')).toBe(1000);
    expect(numberValue('--')).toBe(0);
    expect(numberValue('abc')).toBe(0);
    expect(numberValue('3.5%')).toBe(3.5);
    expect(numberValue('')).toBe(0);
  });

  it('amountWan 按单位换算为万元', () => {
    expect(amountWan(500)).toBe(500);
    expect(amountWan('800万元')).toBe(800);
    expect(amountWan('2亿元')).toBe(20000);
    expect(amountWan('15000元')).toBeCloseTo(1.5);
    expect(amountWan('1000')).toBe(1000);
  });

  it('percent 小数转百分比，带 % 不重复放大', () => {
    expect(percent(0.035)).toBeCloseTo(3.5);
    expect(percent('3.5%')).toBe(3.5);
    expect(percent(3.5)).toBe(3.5);
    expect(percent('--')).toBe(0);
  });

  it('dateKey 归一化多种日期格式为 yyyy-MM-dd', () => {
    expect(dateKey('2026-08-15')).toBe('2026-08-15');
    expect(dateKey('2026/8/5')).toBe('2026-08-05');
    expect(dateKey('2026年8月15日')).toBe('2026-08-15');
    expect(dateKey('2026.08.01')).toBe('2026-08-01');
    expect(dateKey('')).toBe('');
  });

  it('text 去空白并支持回退默认值', () => {
    expect(text('  测试  ')).toBe('测试');
    expect(text('')).toBe('');
    expect(text(undefined, '默认')).toBe('默认');
    expect(text(null, '--')).toBe('--');
  });

  it('formatCell 按列类型格式化（利率保留两位，金额千分位）', () => {
    expect(formatCell(null)).toBe('--');
    // 非数字文本经 numberValue 归一为 0（既有行为）
    expect(formatCell('abc', { key: 'x', label: '余额', type: 'num' })).toBe('0');
    expect(formatCell('1234.5', { key: 'x', label: '余额', type: 'num' })).toBe('1,234.5');
    expect(formatCell('3.5', { key: 'x', label: '利率(%)', type: 'num' })).toBe('3.50');
  });

  it('normalizeRows 补齐 __id 并归一化 num 列', () => {
    const columns: FinancingColumn[] = [
      { key: 'amount', label: '金额', type: 'num' },
      { key: 'bank', label: '银行' }
    ];
    const rows: FinancingRow[] = [
      { __id: 'r1', amount: '1,000', bank: '测试银行' },
      { __id: 'r2', amount: '--', bank: '银行B' }
    ];
    const normalized = normalizeRows(rows, columns, 'loans');
    expect(normalized[0].amount).toBe(1000);
    expect(normalized[1].amount).toBeNull();
    expect(normalized[0].__id).toBe('r1');
    const fallback = normalizeRows([{ bank: '银行C' }], columns, 'loans');
    expect(fallback[0].__id).toBe('loans-1');
  });
});

/* ---------- buildFinancingDerivations 派生层 ---------- */

function makeState(overrides: Partial<FinancingStoreState> = {}): FinancingStoreState {
  const base: FinancingStoreState = {
    version: 1,
    source: { type: 'empty', snapshotId: '', confirmedAt: '', dataset: null },
    ledgers: {},
    lpr: {
      current: { date: '', y1: '', y5: '' },
      history: [],
      libor: { current: { date: '', on1m: '', on3m: '', on6m: '', on12m: '' }, history: [] }
    },
    reportDraft: '',
    entityFilter: []
  };
  return { ...base, ...overrides, ledgers: overrides.ledgers || base.ledgers };
}

function makeLedger(rows: FinancingRow[]): FinancingLedger {
  return { label: 'l', fileName: 'l', columns: [], rows };
}

describe('buildFinancingDerivations 派生计算', () => {
  it('getKpis 聚合贷款余额与加权成本率（本币+外币+押汇）', () => {
    const loan: FinancingRow = {
      __id: 'loan-1',
      unit: '主体A',
      bank: '银行A',
      amount: 100,
      balance: 80,
      rate: 3.5,
      ccy: '人民币'
    };
    const forex: FinancingRow = {
      __id: 'forex-1',
      unit: '主体A',
      bank: '银行B',
      amount: 50,
      balance: 50,
      rate: 6,
      ccy: 'USD'
    };
    const state = makeState({
      ledgers: {
        loans: makeLedger([loan]),
        forex: makeLedger([forex])
      }
    });
    const derived = buildFinancingDerivations(state, {
      entityAllowed: () => true,
      getToday: () => new Date('2026-08-15T00:00:00')
    });
    const kpis = derived.getKpis();
    expect(kpis.totalOutstanding).toBe(130);
    // (80*3.5 + 50*6) / 130
    expect(kpis.weightedCostRate).toBeCloseTo((80 * 3.5 + 50 * 6) / 130);
  });

  it('getFinanceCards 融资余额 = 贷款余额 + 债券 + 表外敞口', () => {
    const loan: FinancingRow = {
      __id: 'loan-1',
      unit: '主体A',
      bank: '银行A',
      amount: 100,
      balance: 60,
      ccy: '人民币'
    };
    const bill: FinancingRow = {
      __id: 'bill-1',
      unit: '主体A',
      bank: '银行C',
      amount: 40,
      exposure: 30,
      dueDate: '2026-09-01',
      category: '银行承兑汇票'
    };
    const bond: FinancingRow = {
      __id: 'bond-1',
      issuer: '主体A',
      amount: 20,
      balance: 20,
      dueDate: '2026-10-01',
      category: '债券融资'
    };
    const state = makeState({
      ledgers: {
        loans: makeLedger([loan]),
        bills: makeLedger([bill]),
        bonds: makeLedger([bond])
      }
    });
    const derived = buildFinancingDerivations(state, {
      entityAllowed: () => true,
      getToday: () => new Date('2026-08-15T00:00:00')
    });
    const cards = derived.getFinanceCards();
    expect(cards).toHaveLength(8);
    // 融资余额 = 60（贷款）+ 20（债券）+ 40（票据 amount）
    expect(cards.find(c => c.key === 'balance')?.value).toBe(120);
  });

  it('entityAllowed 注入后派生视图按主体范围过滤', () => {
    const state = makeState({
      ledgers: {
        loans: makeLedger([
          { __id: 'l1', unit: '主体A', amount: 100, balance: 100, ccy: '人民币' },
          { __id: 'l2', unit: '主体B', amount: 50, balance: 50, ccy: '人民币' }
        ])
      }
    });
    const derived = buildFinancingDerivations(state, {
      entityAllowed: row => row.unit === '主体A',
      getToday: () => new Date('2026-08-15T00:00:00')
    });
    expect(derived.getKpis().totalOutstanding).toBe(100);
  });

  it('getMaturityDistribution 从下月起 6 个月，按本币/外币拆分', () => {
    const state = makeState({
      ledgers: {
        loans: makeLedger([
          { __id: 'l1', unit: '主体A', amount: 100, balance: 100, ccy: '人民币', dueDate: '2026-12-15', category: '流动资金贷款' },
          { __id: 'l2', unit: '主体A', amount: 50, balance: 50, ccy: 'USD', dueDate: '2026-12-20', category: '外币贷款' }
        ])
      }
    });
    const derived = buildFinancingDerivations(state, {
      entityAllowed: () => true,
      getToday: () => new Date('2026-08-15T00:00:00')
    });
    const dist = derived.getMaturityDistribution();
    expect(dist.points).toHaveLength(6);
    expect(dist.points[0].month).toBe('2026-09');
    const dec = dist.points.find(p => p.month === '2026-12');
    expect(dec?.local).toBe(100);
    expect(dec?.foreign).toBe(50);
    expect(dist.localTypes).toContain('流动贷款');
    expect(dist.foreignTypes).toContain('外币贷款');
  });

  it('getMaturityDistribution 外币贷款经 forex 台账纳入：窗口内计入、窗口外不计入', () => {
    // 窗口内：下次还本 2026-10-05（today 2026-08-15，窗口 2026-09 ~ 2027-02）
    const forexIn: FinancingRow = {
      __id: 'forex-1',
      unit: '主体A',
      bank: '银行B',
      amount: 50,
      balance: 50,
      ccy: 'USD',
      category: '外币贷款',
      nextPrincipalDate: '2026-10-05'
    };
    // 窗口外：实际到期 2027-08-01 超出半年窗口，应不计入
    const forexOut: FinancingRow = {
      __id: 'forex-2',
      unit: '主体A',
      bank: '银行C',
      amount: 30,
      balance: 30,
      ccy: 'USD',
      category: '外币贷款',
      dueDate: '2027-08-01'
    };
    const loanLocal: FinancingRow = {
      __id: 'l1',
      unit: '主体A',
      amount: 100,
      balance: 100,
      ccy: '人民币',
      category: '流动资金贷款',
      nextPrincipalDate: '2026-09-15'
    };
    const state = makeState({
      ledgers: {
        loans: makeLedger([loanLocal]),
        forex: makeLedger([forexIn, forexOut])
      }
    });
    const derived = buildFinancingDerivations(state, {
      entityAllowed: () => true,
      getToday: () => new Date('2026-08-15T00:00:00')
    });
    const dist = derived.getMaturityDistribution();
    // 窗口内 forex（下次还本 2026-10-05）→ 2026-10 外币到期 50
    const oct = dist.points.find(p => p.month === '2026-10');
    expect(oct?.foreign).toBe(50);
    expect(dist.foreignTypes).toContain('外币贷款');
    // 本币 local 不受 forex 影响
    const sep = dist.points.find(p => p.month === '2026-09');
    expect(sep?.local).toBe(100);
    // 窗口外 forex（2027-08-01）不计入任何月份
    expect(dist.points.every(p => p.month !== '2027-08')).toBe(true);
    expect(dist.points.reduce((sum, p) => sum + p.foreign, 0)).toBe(50);
  });
});
