// 融资预警分析 composable：按在线 v2 口径对齐「期限结构 / 健康度 / 分散度」，
// 全部指标由 Store 活数据派生（禁止写死 62%/4.2/38% 等营销文案）：
//  - 期限结构：未来一年内到期融资本金占存量融资余额（≥50% 关注）+ 未来半年集中兑付窗口检测
//  - 健康度：平均利息保障倍数（EBIT/经营性现金流 ÷ 年化利息；缺数据显示数据不足）+ 加权成本率与 LPR 利差
//  - 分散度：最大单一机构敞口占比（≥30% 关注）
//  - 综合分析：汇总关注项并给出数据触发的可执行建议（续贷/备付/扩容等）

import type { Ref } from 'vue';
import { dateKey, numberValue, text } from '../../utils/coerce';
import type { FinancingRow, FinancingStore } from '../../types/financing';

/** 预警分析派生结果（纯数据，供 UI 渲染与单测直接断言）。 */
export interface FinancingInsightAnalysis {
  /** 期限结构：一年内到期本金占比 + 集中兑付窗口 */
  term: {
    /** 未来一年内到期的融资本金合计（万元） */
    yearPrincipal: number;
    /** 一年内到期本金 / 存量融资余额；无融资数据为 null */
    ratio: number | null;
    /** 是否超过 50% 关注线 */
    attention: boolean;
    /** 集中兑付窗口（未来半年内连续两月到期本金最大的窗口） */
    window: { start: string; end: string; amount: number; ratio: number } | null;
    /** 窗口两月合计占未来半年到期本金 ≥ 40% → 触发集中兑付提示 */
    windowAttention: boolean;
  };
  /** 健康度：利息保障倍数 + 加权成本率 + LPR 利差 */
  health: {
    /** 年化利息支出估算（万元）= 存量余额 × 加权成本率 */
    annualInterest: number | null;
    /** 平均利息保障倍数（EBIT/经营性现金流 ÷ 年化利息）；缺字段为 null */
    coverage: number | null;
    /** 是否能从 Store 字段计算保障倍数 */
    coverageAvailable: boolean;
    /** 加权平均成本率（%） */
    weightedRate: number | null;
    /** 1 年期 LPR（%），未加载为 null */
    lprY1: number | null;
    /** LPR 生效日 */
    lprDate: string;
    /** 利差 = 加权成本率 − 1 年期 LPR（百分点）；LPR 未加载为 null */
    spread: number | null;
  };
  /** 分散度：最大单一机构敞口占比 */
  diversification: {
    /** 最大敞口机构名 */
    topBank: string | null;
    /** 最大单一机构敞口占比；无机构数据为 null */
    concentration: number | null;
    /** 是否超过 30% 关注线 */
    attention: boolean;
    /** 机构敞口合计（万元） */
    totalExposure: number;
  };
  /** 存量融资余额（万元） */
  totalOutstanding: number;
  /** 关注/提示事项（综合分析汇总） */
  concerns: Array<{ level: 'risk' | 'info'; text: string }>;
  /** 数据触发的可执行建议 */
  suggestions: string[];
}

const DAY_MS = 24 * 60 * 60 * 1000;
/** 期限结构关注线：一年内到期本金占比 */
const TERM_ATTENTION_RATIO = 0.5;
/** 集中兑付窗口关注线：连续两月到期本金占未来半年到期本金 */
const WINDOW_ATTENTION_RATIO = 0.4;
/** 分散度关注线：最大单一机构敞口占比 */
const CONCENTRATION_ATTENTION_RATIO = 0.3;

interface FinancingInsightsOptions {
  store: FinancingStore;
  termGrade: Ref<HTMLElement | null>;
  termText: Ref<HTMLElement | null>;
  healthGrade: Ref<HTMLElement | null>;
  healthText: Ref<HTMLElement | null>;
  diversificationGrade: Ref<HTMLElement | null>;
  diversificationText: Ref<HTMLElement | null>;
  riskAnalysisText: Ref<HTMLElement | null>;
  /** 业务基准日：默认今天；注入固定日期可避免时间敏感数据（fixture 到期日）随真实日期漂移。 */
  today?: Date | string;
}

export interface FinancingInsightsController {
  render: () => void;
}

function fmt(value: number | null): string {
  return Number(value || 0).toLocaleString('zh-CN');
}

function pct(value: number | null): string {
  return value == null ? '--' : `${(value * 100).toFixed(1)}%`;
}

/** 融资行余额：balance 优先，缺省退回 amount（债券/表外敞口行）。 */
function rowBalance(row: FinancingRow): number {
  return numberValue(row.balance != null ? row.balance : row.amount);
}

/** 未来 days 天内是否包含 value 日期（含今天当天，与派生层 withinDays 口径一致）。 */
function within(value: unknown, days: number, today: Date): boolean {
  const key = dateKey(value);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(key)) return false;
  const date = new Date(`${key}T00:00:00`);
  if (Number.isNaN(date.getTime())) return false;
  return date >= today && date <= new Date(today.getTime() + days * DAY_MS);
}

/** 从 Store 各台账扫描 EBIT/经营性现金流等字段（上传数据可能携带，fixture 无 → 数据不足）。 */
function findCoverageNumerator(store: FinancingStore): number | null {
  const pattern = /ebit|ocf|operating.?cash|经营现金流|净利|息税前|net.?profit|净利润/i;
  let total = 0;
  let found = false;
  Object.values(store.getState().ledgers).forEach(ledger => {
    (ledger.rows || []).forEach(row => {
      Object.keys(row).forEach(key => {
        if (!pattern.test(key)) return;
        const value = numberValue(row[key]);
        if (value > 0) {
          total += value;
          found = true;
        }
      });
    });
  });
  return found ? total : null;
}

/** 由 Store 活数据派生全部预警分析指标（today 可注入，测试用固定业务日保证确定性）。 */
export function buildFinancingInsightAnalysis(
  store: FinancingStore,
  options: { today?: Date | string } = {}
): FinancingInsightAnalysis {
  const today = new Date(options.today || new Date());
  today.setHours(0, 0, 0, 0);
  const kpis = store.getKpis();
  const totalOutstanding = kpis.totalOutstanding;

  /* ---------- 期限结构：一年内到期本金占比 + 集中兑付窗口 ---------- */
  const financeRows = [
    ...store.getLedger('loans', 'all').rows,
    ...store.getLedger('forex', 'all').rows,
    ...store.getLedger('advance', 'all').rows,
    ...store.getLedger('bonds', 'all').rows,
    ...store.getLedger('bills', 'all').rows,
    ...store.getLedger('lc', 'all').rows
  ];
  // 到期参考日：下次还本日期优先，缺失退回实际到期日；任一落在一年内 → 计入一年内到期本金。
  const monthMap = new Map<string, number>();
  let yearPrincipal = 0;
  financeRows.forEach(row => {
    const next = dateKey(row.nextPrincipalDate);
    const due = dateKey(row.dueDate);
    const refs = [next, due].filter(key => key && key !== '--' && within(key, 365, today));
    if (!refs.length) return;
    const amount = rowBalance(row);
    if (amount <= 0) return;
    yearPrincipal += amount;
    const sixMonthRef = refs.find(key => within(key, 180, today));
    if (sixMonthRef) {
      const month = sixMonthRef.slice(0, 7);
      monthMap.set(month, (monthMap.get(month) || 0) + amount);
    }
  });
  const ratio = totalOutstanding > 0 ? yearPrincipal / totalOutstanding : null;
  const attention = ratio != null && ratio >= TERM_ATTENTION_RATIO;

  // 未来半年按月聚合 → 连续两月合计最大的窗口
  const months = [...monthMap.keys()].sort();
  let bestWindow: { start: string; end: string; amount: number } | null = null;
  for (let index = 0; index < months.length - 1; index += 1) {
    const current = months[index];
    const next = months[index + 1];
    const [cy, cm] = current.split('-').map(Number);
    const [ny, nm] = next.split('-').map(Number);
    if (ny * 12 + nm - (cy * 12 + cm) !== 1) continue;
    const amount = (monthMap.get(current) || 0) + (monthMap.get(next) || 0);
    if (!bestWindow || amount > bestWindow.amount) {
      bestWindow = { start: current, end: next, amount };
    }
  }
  const sixMonthTotal = [...monthMap.values()].reduce((sum, value) => sum + value, 0);
  const window = bestWindow && sixMonthTotal > 0
    ? { ...bestWindow, ratio: bestWindow.amount / sixMonthTotal }
    : null;
  const windowAttention = window != null && window.ratio >= WINDOW_ATTENTION_RATIO;

  /* ---------- 健康度：利息保障倍数 + 成本率 + LPR 利差 ---------- */
  const weightedRate = totalOutstanding > 0 ? kpis.weightedCostRate : 0;
  const annualInterest = weightedRate > 0
    ? (totalOutstanding * weightedRate) / 100
    : null;
  const coverageNumerator = findCoverageNumerator(store);
  const coverageAvailable = coverageNumerator != null && annualInterest != null && annualInterest > 0;
  const coverage = coverageAvailable ? coverageNumerator! / annualInterest! : null;
  const lprCurrent = store.getLpr().current;
  const lprY1 = parseFloat(text(lprCurrent.y1)) || null;
  const spread = lprY1 != null && weightedRate > 0 ? weightedRate - lprY1 : null;

  /* ---------- 分散度：最大单一机构敞口占比 ---------- */
  const exposure = store.getBankExposure();
  const top = exposure[0] || null;
  const totalExposure = exposure.reduce((sum, row) => sum + row.used + row.remain, 0);
  const concentration = totalExposure > 0 && top
    ? (top.used + top.remain) / totalExposure
    : null;
  const concentrationAttention = concentration != null && concentration >= CONCENTRATION_ATTENTION_RATIO;

  /* ---------- 关注项汇总 + 可执行建议（数据触发，禁止写死文案数字） ---------- */
  const concerns: FinancingInsightAnalysis['concerns'] = [];
  const suggestions: string[] = [];
  if (attention) {
    concerns.push({
      level: 'risk',
      text: `未来一年到期融资占比 ${pct(ratio)}，高于 50% 关注线`
    });
    suggestions.push('提前安排续贷或置换为中长期贷款，平滑短期兑付压力');
  }
  if (windowAttention && window) {
    concerns.push({
      level: 'risk',
      text: `${window.start} 至 ${window.end} 存在集中兑付窗口（两月合计 ${fmt(window.amount)} 万元，占未来半年到期的 ${pct(window.ratio)}）`
    });
    suggestions.push(`在 ${window.start} 前完成续贷批复与备付资金安排`);
  }
  if (concentrationAttention && top) {
    concerns.push({
      level: 'risk',
      text: `最大单一机构 ${text(top.bank)} 敞口占比 ${pct(concentration)}，高于 30% 关注线`
    });
    suggestions.push('启动与第二、三梯队银行授信扩容谈判，将单一机构占比压降至 30% 以内');
  }
  if (!coverageAvailable) {
    concerns.push({ level: 'info', text: '缺少 EBIT/经营性现金流字段，无法评估利息保障倍数' });
    suggestions.push('补充 EBIT 或经营性现金流数据，以评估利息保障能力');
  }
  if (lprY1 == null) {
    concerns.push({ level: 'info', text: 'LPR 辅助资料未加载，暂不计算融资成本与基准利差' });
    suggestions.push('上传 LPR 辅助资料，复核融资成本与基准利差');
  }

  return {
    term: { yearPrincipal, ratio, attention, window, windowAttention },
    health: {
      annualInterest,
      coverage,
      coverageAvailable,
      weightedRate: weightedRate > 0 ? weightedRate : null,
      lprY1,
      lprDate: text(lprCurrent.date),
      spread
    },
    diversification: {
      topBank: top ? text(top.bank) : null,
      concentration,
      attention: concentrationAttention,
      totalExposure
    },
    totalOutstanding,
    concerns,
    suggestions
  };
}

export function useFinancingInsights({
  store,
  termGrade,
  termText,
  healthGrade,
  healthText,
  diversificationGrade,
  diversificationText,
  riskAnalysisText,
  today
}: FinancingInsightsOptions): FinancingInsightsController {
  function render(): void {
    const analysis = buildFinancingInsightAnalysis(store, { today });
    const { term, health, diversification } = analysis;

    /* ---------- 期限结构 ---------- */
    const termAttention = term.attention || term.windowAttention;
    if (termGrade.value) {
      termGrade.value.textContent = term.ratio == null && !term.yearPrincipal
        ? '数据不足'
        : termAttention ? '关注 · 中' : '正常';
      termGrade.value.className = `ic-grade ${term.ratio == null && !term.yearPrincipal ? '' : termAttention ? 'is-mid' : 'is-good'}`;
    }
    if (termText.value) {
      if (term.ratio == null && !term.yearPrincipal) {
        termText.value.textContent = '缺少可识别的融资到期或存量余额，暂不计算期限结构。';
      } else {
        const windowText = term.window
          ? `；${term.window.start} 至 ${term.window.end} 存在集中兑付窗口（两月合计 ${fmt(term.window.amount)} 万元，占未来半年到期的 ${pct(term.window.ratio)}）`
          : '';
        termText.value.textContent = `未来一年到期融资合计 ${fmt(term.yearPrincipal)} 万元，占存量融资 ${pct(term.ratio)}；${term.attention ? '高于 50% 关注线，建议提前安排续贷或置换为中长期贷款。' : '暂未超过 50% 关注线。'}${windowText}`;
      }
    }

    /* ---------- 健康度 ---------- */
    const lprText = health.lprY1 != null && health.spread != null
      ? `较 1 年期 LPR ${health.lprY1.toFixed(2)}% 利差 ${health.spread >= 0 ? '+' : ''}${health.spread.toFixed(2)} 个百分点${health.lprDate ? `（生效日 ${health.lprDate}）` : ''}`
      : '尚未上传 LPR 辅助资料，暂不计算利差';
    if (healthGrade.value) {
      healthGrade.value.textContent = !health.coverageAvailable
        ? '数据不足'
        : health.coverage! >= 2 ? '良好' : health.coverage! >= 1 ? '关注 · 中' : '关注 · 高';
      healthGrade.value.className = `ic-grade ${!health.coverageAvailable ? '' : health.coverage! >= 2 ? 'is-good' : 'is-mid'}`;
    }
    if (healthText.value) {
      healthText.value.textContent = health.coverageAvailable
        ? `平均利息保障倍数 ${health.coverage!.toFixed(1)} 倍，经营现金流/利润对利息支出覆盖${health.coverage! >= 2 ? '充足' : '偏弱'}；加权平均成本率 ${health.weightedRate?.toFixed(2) ?? '--'}%；${lprText}。`
        : `缺少 EBIT/经营性现金流字段，暂不计算利息保障倍数；年化利息支出估算 ${fmt(health.annualInterest)} 万元，加权平均成本率 ${health.weightedRate?.toFixed(2) ?? '--'}%；${lprText}。`;
    }

    /* ---------- 分散度 ---------- */
    if (diversificationGrade.value) {
      diversificationGrade.value.textContent = diversification.concentration == null
        ? '数据不足'
        : diversification.attention ? '关注 · 中' : '正常';
      diversificationGrade.value.className = `ic-grade ${diversification.concentration == null ? '' : diversification.attention ? 'is-mid' : 'is-good'}`;
    }
    if (diversificationText.value) {
      diversificationText.value.textContent = diversification.concentration == null
        ? '暂无按机构归集的授信或融资敞口数据。'
        : `最大单一机构 ${text(diversification.topBank)} 占机构敞口 ${pct(diversification.concentration)}；${diversification.attention ? '集中度偏高，建议适度提升第二、三梯队机构融资份额，降低单一机构依赖。' : '机构敞口暂未超过 30% 集中度关注线。'}`;
    }

    /* ---------- 综合分析 ---------- */
    if (riskAnalysisText.value) {
      riskAnalysisText.value.textContent = analysis.concerns.length
        ? `综合分析：当前存量融资 ${fmt(analysis.totalOutstanding)} 万元，主要关注项为${analysis.concerns.map(item => item.text).join('、')}。建议：${analysis.suggestions.join('；')}。`
        : `综合分析：当前存量融资 ${fmt(analysis.totalOutstanding)} 万元，已加载数据暂未触发期限或机构集中度关注项。建议持续更新还款计划与 LPR 资料。`;
    }
  }

  return { render };
}
