// 预警分析 composable：全部口径由 Store 活数据派生（禁止写死 62%/4.2/38% 等营销文案）。
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ref } from 'vue';
import { buildFinancingInsightAnalysis, useFinancingInsights } from './useFinancingInsights';
import { agentData } from '../../domain/agent-data';
import { createFinancingStore } from '../../services/financing/financing-store';
import { buildFinancingLedgerTabs } from '../../services/financing/financing-ledger-template';
import fixture from '../../../tests/fixtures/financing/standard-dataset.json';

const TODAY = '2026-08-24';

function createStore(lpr: Record<string, unknown> = {}) {
  const model = agentData.buildFinancingModel(fixture, { today: '2026-07-29' });
  return createFinancingStore({
    tabs: buildFinancingLedgerTabs(),
    model,
    dataset: fixture,
    sourceType: 'review-dataset',
    lpr: {
      current: { date: '2026-07-20', y1: '3.00%', y5: '3.50%' },
      history: [],
      libor: { current: { date: '', on1m: '', on3m: '', on6m: '', on12m: '' }, history: [] },
      ...lpr
    },
    today: TODAY
  });
}

describe('useFinancingInsights 预警分析（活数据派生口径）', () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => localStorage.clear());

  it('期限结构：一年内到期本金占比由数据派生且 50% 阈值正确', () => {
    const store = createStore();
    const analysis = buildFinancingInsightAnalysis(store, { today: TODAY });
    // 一年内到期：F-001(9000) + F-003(4500) + F-004(2500) + F-005(250) + F-006(100)
    //             + BILL-2026-001(800) + LC-2026-003(80) = 17230；存量 22350
    expect(analysis.term.yearPrincipal).toBe(17230);
    expect(analysis.term.ratio).toBeCloseTo(17230 / 22350, 4);
    expect(analysis.term.attention).toBe(true);
    // 集中兑付窗口：未来半年连续两月最大 = 2026-12~2027-01（押汇 100 按到期日 12-14 落 12 月 + F-001 到期 01-14 落 01 月 = 9100，占 52.8%）
    expect(analysis.term.window).not.toBeNull();
    expect(analysis.term.window?.start).toBe('2026-12');
    expect(analysis.term.window?.end).toBe('2027-01');
    expect(analysis.term.window?.amount).toBe(9100);
    expect(analysis.term.window?.ratio).toBeCloseTo(9100 / 17230, 4);
    expect(analysis.term.windowAttention).toBe(true);
  });

  it('期限结构：一年内到期占比低于 50% 时不触发关注', () => {
    // 构造只有一笔 2028 年到期贷款（一年外）的 store，一年内到期本金应为 0
    const empty = createFinancingStore({
      tabs: buildFinancingLedgerTabs(),
      sourceType: 'review-dataset',
      today: TODAY
    });
    // 直接注入 loans 行：金额 10000，到期 2028-08-01（一年外）
    empty.overwriteRows('loans', [{
      __id: 'loan-far',
      unit: '主体A',
      bank: '银行A',
      amount: 10000,
      balance: 10000,
      rate: 3.5,
      dueDate: '2028-08-01',
      ccy: '人民币'
    }] as never);
    const analysis = buildFinancingInsightAnalysis(empty, { today: TODAY });
    expect(analysis.term.yearPrincipal).toBe(0);
    expect(analysis.term.ratio).toBe(0);
    expect(analysis.term.attention).toBe(false);
    expect(analysis.term.window).toBeNull();
  });

  it('健康度：缺 EBIT/经营性现金流字段 → 数据不足，但成本率与 LPR 利差可派生', () => {
    const store = createStore();
    const analysis = buildFinancingInsightAnalysis(store, { today: TODAY });
    expect(analysis.health.coverageAvailable).toBe(false);
    expect(analysis.health.coverage).toBeNull();
    // 年化利息 ≈ 22350 × 3.4837%
    expect(analysis.health.annualInterest).toBeCloseTo(778.6, 1);
    expect(analysis.health.weightedRate).toBeCloseTo(3.4837, 2);
    expect(analysis.health.lprY1).toBe(3);
    expect(analysis.health.spread).toBeCloseTo(0.4837, 2);
  });

  it('健康度：Store 含 EBIT 字段时计算利息保障倍数', () => {
    const store = createStore();
    const state = store.getState();
    // 给第一笔贷款行注入 EBIT 字段（模拟上传数据携带经营数据）
    const loan = state.ledgers.loans?.rows[0];
    if (loan) {
      (loan as Record<string, unknown>).ebit = 3000;
    }
    const analysis = buildFinancingInsightAnalysis(store, { today: TODAY });
    expect(analysis.health.coverageAvailable).toBe(true);
    // 3000 / 778.6 ≈ 3.85 倍
    expect(analysis.health.coverage).toBeCloseTo(3000 / 778.6, 1);
  });

  it('分散度：最大单一机构敞口占比由数据派生且 30% 阈值正确', () => {
    const store = createStore();
    const analysis = buildFinancingInsightAnalysis(store, { today: TODAY });
    // 授信：中行 20000 / 总 43000 = 46.5%
    expect(analysis.diversification.topBank).toBe('中国银行宁波分行');
    expect(analysis.diversification.concentration).toBeCloseTo(20000 / 43000, 4);
    expect(analysis.diversification.attention).toBe(true);
  });

  it('综合分析：汇总关注项并给出数据触发的可执行建议（续贷/备付/扩容）', () => {
    const store = createStore();
    const analysis = buildFinancingInsightAnalysis(store, { today: TODAY });
    const risks = analysis.concerns.filter(item => item.level === 'risk');
    expect(risks.length).toBeGreaterThanOrEqual(3);
    expect(analysis.suggestions.some(text => text.includes('续贷'))).toBe(true);
    expect(analysis.suggestions.some(text => text.includes('备付'))).toBe(true);
    expect(analysis.suggestions.some(text => text.includes('扩容'))).toBe(true);
  });

  it('render() 输出三卡文案与综合分析均由数据派生', () => {
    const store = createStore();
    const make = () => ref<HTMLElement | null>(document.createElement('span'));
    const termGrade = make();
    const termText = make();
    const healthGrade = make();
    const healthText = make();
    const diversificationGrade = make();
    const diversificationText = make();
    const riskAnalysisText = make();
    useFinancingInsights({
      store,
      today: TODAY,
      termGrade,
      termText,
      healthGrade,
      healthText,
      diversificationGrade,
      diversificationText,
      riskAnalysisText
    }).render();

    expect(termGrade.value?.textContent).toBe('关注 · 中');
    expect(termText.value?.textContent).toContain('77.1%');
    expect(termText.value?.textContent).toContain('2026-12 至 2027-01');
    expect(healthGrade.value?.textContent).toBe('数据不足');
    expect(healthText.value?.textContent).toContain('3.48%');
    expect(healthText.value?.textContent).toContain('LPR');
    expect(diversificationGrade.value?.textContent).toBe('关注 · 中');
    expect(diversificationText.value?.textContent).toContain('46.5%');
    expect(riskAnalysisText.value?.textContent).toContain('综合分析');
    expect(riskAnalysisText.value?.textContent).toContain('续贷');
  });
});
