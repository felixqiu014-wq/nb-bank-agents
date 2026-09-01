// 资金预测派生计算：日流水装配、条件叠加、周期聚合、KPI/预警派生与沙盘领域规则。
// 全部为纯函数（无响应式、无 window 依赖），供 ForecastView 与 AI 上下文复用。
// 金额口径：模型与日流水均为「元」；对外展示统一折成「万元」。

import type { ForecastEvent } from '../../domain/agent-data';
import type {
  ForecastCondition,
  ForecastConditionType,
  ForecastDaily,
  ForecastGranularity,
  ForecastHistoryEntry,
  ForecastModel,
  ForecastPeriod
} from './forecast-types';
import { TYPE_META } from './forecast-types';

/* ---------- 展示工具 ---------- */

/** 数字千分位（整数）。 */
export function fmt(value: number): string {
  return Math.round(Number(value)).toLocaleString('zh-CN');
}

/** 把「元」折成「万元」的展示字符串。 */
export function fmtWan(yuan: number): string {
  return fmt(Number(yuan) / 1e4);
}

/** 日期 → 「M/D」展示文本。 */
export function dstr(date: Date): string {
  return `${date.getMonth() + 1}/${date.getDate()}`;
}

/** 日期（Date 或可解析值）→ ISO yyyy-mm-dd；非法值返回空串。 */
export function diso(value: Date | string | number): string {
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? '' : date.toISOString().slice(0, 10);
}

/** 日期加 n 天，返回新 Date。 */
export function addDays(date: Date | string | number, days: number): Date {
  const result = new Date(date);
  result.setDate(result.getDate() + days);
  return result;
}

/** 占比展示：null / 非有限值返回「--」，否则百分数一位小数。 */
export function formatRatio(value: number | null | undefined): string {
  return value == null || !Number.isFinite(value) ? '--' : `${(value * 100).toFixed(1)}%`;
}

/** 条件类型展示标签（如 op_in → 经营流入）。 */
export function typeLabel(type: ForecastConditionType): string {
  return TYPE_META[type].label;
}

/* ---------- 日流水装配 ---------- */

/** 从预测模型事件生成指定日期区间的日流水（未命中区间的事件忽略）。 */
export function genUploadedOriginal(
  startDate: Date,
  days: number,
  events: ForecastEvent[]
): ForecastDaily[] {
  const daily: ForecastDaily[] = Array.from({ length: days }, (_, index) => ({
    date: addDays(startDate, index),
    opIn: 0,
    opOut: 0,
    ivIn: 0,
    ivOut: 0,
    fnIn: 0,
    fnOut: 0,
    details: []
  }));
  events.forEach(event => {
    const eventDate = new Date(event.date);
    const index = Math.round((eventDate.getTime() - startDate.getTime()) / 86400000);
    if (Number.isNaN(index) || index < 0 || index >= daily.length) return;
    const incoming = Number(event.amount) >= 0;
    const field = event.category === 'investing'
      ? (incoming ? 'ivIn' : 'ivOut')
      : event.category === 'financing'
        ? (incoming ? 'fnIn' : 'fnOut')
        : (incoming ? 'opIn' : 'opOut');
    daily[index][field] += Math.abs(Number(event.amount) || 0);
    daily[index].details.push([event.type, event.name, Number(event.amount) || 0, event.source]);
    // 来源穿透：同步记录 sourceTable 和 adjustable
    if (!daily[index].sourceTables) daily[index].sourceTables = [];
    if (!daily[index].adjustableFlags) daily[index].adjustableFlags = [];
    daily[index].sourceTables!.push(event.sourceTable || event.source);
    daily[index].adjustableFlags!.push(event.adjustable ?? false);
  });
  return daily;
}

/** 会话初始日流水；无模型时返回空数组。 */
export function buildOriginal(startDate: Date, days: number, model: ForecastModel | null): ForecastDaily[] {
  return model ? genUploadedOriginal(startDate, days, model.events) : [];
}

/* ---------- 条件叠加（沙盘） ---------- */

/** 把历史覆盖条件叠加到日流水（浅拷贝，不修改入参）。 */
export function applyConds(
  daily: ForecastDaily[],
  condList: ForecastCondition[],
  start: Date
): ForecastDaily[] {
  const out = daily.map(f => ({ ...f }));
  condList.forEach(condition => {
    const idx = Math.round((new Date(condition.date).getTime() - start.getTime()) / 86400000);
    if (idx < 0 || idx >= out.length) return;
    const meta = TYPE_META[condition.type];
    out[idx][meta.field] += condition.amount;
    out[idx].details = [...(out[idx].details || []), [meta.label, condition.item, meta.sign * condition.amount, '人工调整 · 沙盘']];
  });
  return out;
}

/** 从修改历史提取全部已覆盖条件。 */
export function historyConds(history: ForecastHistoryEntry[]): ForecastCondition[] {
  return history.flatMap(entry => entry.conds);
}

/* ---------- 周期聚合 ---------- */

/**
 * 按粒度聚合日流水并推算期末水位。
 * - day=1 / week=7 / month=30 天一组；
 * - 期末余额 = 期初头寸（opening）+ 累计流入 − 累计流出。
 */
export function aggregate(
  daily: ForecastDaily[],
  gran: ForecastGranularity,
  opening: number,
  /** 已批未用授信（元），用于计算综合水位。 */
  availableCredit: number = 0,
  /** 可贴现票据余额（元）。 */
  billAssets: number = 0
): ForecastPeriod[] {
  const size = gran === 'day' ? 1 : gran === 'week' ? 7 : 30;
  const periods: ForecastPeriod[] = [];
  for (let i = 0; i < daily.length; i += size) {
    const chunk = daily.slice(i, i + size);
    const sum = (key: 'opIn' | 'opOut' | 'ivIn' | 'ivOut' | 'fnIn' | 'fnOut'): number => chunk.reduce((total, day) => total + day[key], 0);
    const chunkDetails = chunk.flatMap(day => day.details || []);
    const chunkSourceTables = chunk.flatMap(day => day.sourceTables || []);
    const chunkAdjustableFlags = chunk.flatMap(day => day.adjustableFlags || []);
    periods.push({
      label: gran === 'day' ? dstr(chunk[0].date) : `${dstr(chunk[0].date)}~${dstr(chunk[chunk.length - 1].date)}`,
      firstDate: chunk[0].date,
      inflow: sum('opIn') + sum('ivIn') + sum('fnIn'),
      outflow: sum('opOut') + sum('ivOut') + sum('fnOut'),
      opIn: sum('opIn'), opOut: sum('opOut'),
      ivIn: sum('ivIn'), ivOut: sum('ivOut'),
      fnIn: sum('fnIn'), fnOut: sum('fnOut'),
      details: chunkDetails,
      sourceTables: chunkSourceTables.length ? chunkSourceTables : undefined,
      adjustableFlags: chunkAdjustableFlags.length ? chunkAdjustableFlags : undefined,
      dayIdx: chunk.map((_, j) => i + j),
      ending: 0,
      totalLiquidity: 0
    });
  }
  let prev = opening;
  periods.forEach(period => {
    period.ending = prev + period.inflow - period.outflow;
    period.totalLiquidity = period.ending + availableCredit + billAssets;
    prev = period.ending;
  });
  return periods;
}

/* ---------- 风险要素与预警 ---------- */

/** 风险五要素派生结果（文本已格式化，供 View 直接填充）。 */
export interface ForecastRiskMetrics {
  /** 最低水位金额（元）。 */
  lowestEnding: number;
  /** 最低水位出现日期。 */
  lowestDate: Date;
  /** 低于安全线 60% 的期数。 */
  lowDaysCount: number;
  /** 预测期现金流事项总数。 */
  eventCount: number;
  /** 「最低水位」单元格文本（含单位「万」）。 */
  lowestText: string;
  /** 「缺口日」单元格文本（M/D）。 */
  gapDayText: string;
  /** 「低位持续」单元格文本（含单位「期」）。 */
  lowDaysText: string;
  /** 完整预警分析文本。 */
  analysisText: string;
  /** 综合水位最低值（元）。 */
  lowestTotalLiquidity: number;
  /** 综合水位最低值出现日期。 */
  lowestTotalLiquidityDate: Date;
  /** 综合水位最低值文本。 */
  lowestTotalLiquidityText: string;
  /** 低于安全线的期数（综合水位口径）。 */
  belowSafeCount: number;
  /** 刚性支出占比（金额占比）。 */
  rigidRatio: number;
  /** 可调支出总额（元）。 */
  adjustableTotal: number;
}

/** 由聚合周期推导风险五要素与预警分析（纯函数）。 */
export function computeRiskMetrics(
  periods: ForecastPeriod[],
  safeLine: number,
  original: ForecastDaily[]
): ForecastRiskMetrics {
  const lowest = periods.reduce((min, period) => (period.ending < min.ending ? period : min), periods[0]);
  const lowestTotal = periods.reduce((min, period) => (period.totalLiquidity < min.totalLiquidity ? period : min), periods[0]);
  const lowDaysCount = periods.filter(period => period.ending < safeLine * 0.6).length;
  const belowSafeCount = periods.filter(period => period.totalLiquidity < safeLine).length;
  const eventSummary = periods.flatMap(period => period.details || []).slice(0, 3)
    .map(detail => `${detail[1]} ${fmtWan(Math.abs(Number(detail[2]) || 0))}万`).join('、');
  const eventCount = original.reduce((sum, day) => sum + (day.details || []).length, 0);
  // 刚性/可调支出计算
  let rigidTotal = 0;
  let adjustableTotal = 0;
  original.forEach(day => {
    (day.details || []).forEach((detail, idx) => {
      const amount = Math.abs(Number(detail[2]) || 0);
      const adj = day.adjustableFlags?.[idx];
      if (adj === true) adjustableTotal += amount;
      else if (adj === false) rigidTotal += amount;
    });
  });
  const totalChecked = rigidTotal + adjustableTotal;
  const rigidRatio = totalChecked > 0 ? rigidTotal / totalChecked : 0;
  return {
    lowestEnding: lowest.ending,
    lowestDate: lowest.firstDate,
    lowDaysCount,
    eventCount,
    lowestText: fmtWan(lowest.ending) + '万',
    gapDayText: dstr(lowest.firstDate),
    lowDaysText: `${lowDaysCount} 期`,
    analysisText:
      `预警分析：预测期最低水位出现在 ${dstr(lowestTotal.firstDate)}，综合水位为 ${fmtWan(lowestTotal.totalLiquidity)} 万元` +
      `（银行余额 ${fmtWan(lowest.ending)} 万），安全线为 ${fmtWan(safeLine)} 万元。` +
      `预测期共识别 ${eventCount} 个现金流事项` +
      `${eventSummary ? `，代表事项包括${eventSummary}` : ''}。` +
      `${rigidRatio > 0 ? `刚性支出占比 ${(rigidRatio * 100).toFixed(0)}%，可调支出 ${fmtWan(adjustableTotal)} 万。` : ''}` +
      `请结合底表依据安排资金备付。`,
    lowestTotalLiquidity: lowestTotal.totalLiquidity,
    lowestTotalLiquidityDate: lowestTotal.firstDate,
    lowestTotalLiquidityText: fmtWan(lowestTotal.totalLiquidity) + '万',
    belowSafeCount,
    rigidRatio,
    adjustableTotal
  };
}

/** 预警事项列表项：tone 由 View 映射为颜色（展示层），text 已格式化。 */
export interface ForecastRiskListItem {
  tone: 'danger' | 'warn' | 'ok' | 'info';
  text: string;
}

/** 侧栏预警事项列表（最低水位 / 事项识别 / 缓冲区可用 / 安全线口径），纯函数。 */
export function buildRiskListItems(options: {
  model: ForecastModel | null;
  original: ForecastDaily[];
  history: ForecastHistoryEntry[];
  safeLine: number;
  start: Date;
  opening: number;
}): ForecastRiskListItem[] {
  const baseDaily = applyConds(options.original, historyConds(options.history), options.start);
  const model = options.model;
  const availCredit = model?.availableCredit || 0;
  const billAssets = model?.billAssets || 0;
  const periods = aggregate(baseDaily, 'day', options.opening, availCredit, billAssets);
  const lowest = periods.reduce((min, item) => (item.ending < min.ending ? item : min), periods[0]);
  const lowestTotal = periods.reduce((min, item) => (item.totalLiquidity < min.totalLiquidity ? item : min), periods[0]);
  const eventCount = options.original.reduce((sum, day) => sum + (day.details || []).length, 0);
  return [
    {
      tone: lowestTotal.totalLiquidity < options.safeLine ? 'danger' : 'warn',
      text: `综合水位最低：${dstr(lowestTotal.firstDate)} 预计 ${fmtWan(lowestTotal.totalLiquidity)} 万元，安全线 ${fmtWan(options.safeLine)} 万元（现金+授信+票据）`
    },
    {
      tone: lowest.ending < 0 ? 'danger' : 'info',
      text: `银行余额最低：${dstr(lowest.firstDate)} 预计 ${fmtWan(lowest.ending)} 万元${lowest.ending < 0 ? '，已透支' : ''}`
    },
    {
      tone: 'info',
      text: `预测期共识别 ${eventCount} 个现金流事项，时间变化会直接影响综合水位`
    },
    {
      tone: 'ok',
      text: `缓冲区可用：已批未提授信 ${fmtWan(availCredit)} 万 + 可贴现票据 ${fmtWan(billAssets)} 万`
    },
    {
      tone: options.safeLine > 0 ? 'info' : 'ok',
      text: `安全线口径：现金 + 授信 + 可贴现票据 = ${fmtWan(options.safeLine)} 万`
    }
  ];
}

/* ---------- 沙盘推演 / 人工调整领域规则 ---------- */

/** 手工调整条件规范化：细项缺省补「人工增补」（意见#7）。 */
export function normalizeCondition(
  raw: { type: ForecastConditionType; item: string; amount: number; date: string },
  id: number
): ForecastCondition {
  return {
    id,
    type: raw.type,
    item: raw.item.trim() || '人工增补',
    amount: raw.amount,
    date: raw.date
  };
}

/** 手工调整条件校验：金额与时间必填。返回错误提示，null 表示通过。 */
export function validateSandboxCondition(amount: number, date: string): string | null {
  if (!amount || !date) return '请填写金额与时间';
  return null;
}

/** 一键覆盖可用性：已开启模拟盘且存在变动条件。 */
export function canOverwriteConditions(simulatedOn: boolean, conds: ForecastCondition[]): boolean {
  return simulatedOn && conds.length > 0;
}

/** 手工调整弹窗默认日期：起始日 +7 天。 */
export function defaultConditionDate(start: Date): string {
  return diso(addDays(start, 7));
}
