/**
 * 利息测算引擎（纯领域模块，不依赖 Vue / 存储）
 *
 * 依据《计算逻辑.xlsx》Sheet2 的分段计息规则实现：
 * - 四种模式：计息天数基准 360/365 × 天数计算 算头又算尾（+1）/ 算头不算尾（不加 1）
 * - 测算断点：业务起息日、还本日、利率调整日、结息日；同一日既还本又付息则两类都算
 * - 付息公式（按段拆分）：
 *   剩余本金 × 段首日生效年利率 × 段天数 / 天数基准
 * - 还本公式：本金替换为本次还本金额
 * - 区间内遇利率调整日则分段，调整日当天起按新利率计息
 *
 * 基准算例（计算逻辑.xlsx Sheet2）：1000 万、2020/11/1 起息、每月 5 日付息、
 * 每月 8 日调利率（3.85% → 3.8% → 3.75%）、还本 600(11/25)/300(12/18)/100(1/1)。
 * 四模式合计：3.65444444444444 / 3.75944444444444 / 3.60438356164384 / 3.70794520547945。
 */

/** 计息天数基准：ACT/360 或 ACT/365 */
export type InterestBasis = 360 | 365;

/** 天数计算方式：算头又算尾（含起止两端，+1）/ 算头不算尾（不含结束日，不加 1） */
export type InterestMethod = 'include-both-ends' | 'exclude-end';

/** 利率调整：某日起生效的新年化利率（小数，如 0.0385 表示 3.85%） */
export interface InterestRateAdjustment {
  date: string;
  rate: number;
}

/** 还本计划：某日归还本金（金额与借款金额同单位） */
export interface InterestPrincipalPayment {
  date: string;
  amount: number;
}

export interface InterestCalculationInput {
  /** 业务起息日，YYYY/MM/DD 或 YYYY-MM-DD */
  startDate: string;
  /** 借款金额（万元或元，与还本金额单位保持一致即可） */
  amount: number;
  /** 起息日生效的初始年化利率（小数） */
  initialRate: number;
  /** 利率调整（按日期升序，调整日当天起生效） */
  rateAdjustments: InterestRateAdjustment[];
  /** 结息日（付息日），如每月 5 日 → ['2020/11/5', '2020/12/5'] */
  interestDates: string[];
  /** 还本计划 */
  principalPayments: InterestPrincipalPayment[];
  /** 计息天数基准 360 / 365 */
  basis: InterestBasis;
  /** 算头又算尾 / 算头不算尾 */
  method: InterestMethod;
}

/** 单段计息明细 */
export interface InterestSegment {
  /** 段起始日（含） */
  start: string;
  /** 段结束日（算头不算尾时为开区间端点，不含该日；算头又算尾时为闭区间端点，含该日） */
  end: string;
  /** 计息天数 */
  days: number;
  /** 段适用年化利率（小数） */
  rate: number;
  /** 日利率（rate / basis） */
  dayRate: number;
  /** 计息本金（付息=剩余本金；还本=本次还本金额） */
  principal: number;
  /** 段利息 */
  interest: number;
}

/** 单个测算事件（一个结息日或还本日，可能拆分为多个计息段） */
export interface InterestEventResult {
  /** 事件日 */
  date: string;
  /** 付息 / 还本 */
  type: 'interest' | 'principal';
  /** 计息本金（付息=事件前剩余本金；还本=本次还本金额） */
  principal: number;
  /** 事件后剩余本金（还本事件生效后；付息事件保持原值） */
  remainingAfter: number;
  /** 分段明细 */
  segments: InterestSegment[];
  /** 事件利息合计 */
  interest: number;
}

export interface InterestCalculationResult {
  /** 按日期升序的测算事件 */
  events: InterestEventResult[];
  /** 全部事件利息合计 */
  totalInterest: number;
}

/* ---------- 日期工具（避免时区问题，全部按本地整数天计算） ---------- */

interface DayParts {
  year: number;
  month: number;
  day: number;
}

function parseDateParts(value: string): DayParts {
  const normalized = String(value ?? '').trim().replace(/[./]/g, '-');
  const matched = normalized.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (!matched) throw new Error(`无法解析日期：${value}`);
  return {
    year: Number(matched[1]),
    month: Number(matched[2]),
    day: Number(matched[3])
  };
}

/** 自 1970-01-01 起的整数天数（按公历逐日累加，与 Excel 序列号同构） */
function toDay(value: string): number {
  const { year, month, day } = parseDateParts(value);
  let days = 0;
  for (let y = 1970; y < year; y += 1) days += isLeap(y) ? 366 : 365;
  for (let m = 1; m < month; m += 1) days += daysInMonth(year, m);
  return days + day - 1;
}

function fromDay(day: number): string {
  let year = 1970;
  let remaining = day;
  while (true) {
    const yearDays = isLeap(year) ? 366 : 365;
    if (remaining < yearDays) break;
    remaining -= yearDays;
    year += 1;
  }
  let month = 1;
  while (true) {
    const monthDays = daysInMonth(year, month);
    if (remaining < monthDays) break;
    remaining -= monthDays;
    month += 1;
  }
  return `${year}/${String(month).padStart(2, '0')}/${String(remaining + 1).padStart(2, '0')}`;
}

function isLeap(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

function daysInMonth(year: number, month: number): number {
  return [31, isLeap(year) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1];
}

/* ---------- 测算主逻辑 ---------- */

/**
 * 分段计息测算：
 * 1. 事件（结息日/还本日）按日期升序处理，同一日既还本又付息则两类都算（付息先按还本前剩余本金计，再扣减本金）。
 * 2. 每事件的计息起始日 = 上次结息日 + 1 天（无上次结息日则取业务起息日）。
 * 3. 计息结束（开区间端点）：
 *    - 付息：结息日 + 1（把结息日当天计入）
 *    - 还本：算头不算尾 → 还本日（还本当天不计息）；算头又算尾 → 还本日 + 1（还本当天计息）
 * 4. 区间内遇利率调整日则分段：调整日当天起按新利率，之前按旧利率（段首日生效利率）。
 */
export function calculateInterest(input: InterestCalculationInput): InterestCalculationResult {
  const {
    startDate,
    amount,
    initialRate,
    rateAdjustments,
    interestDates,
    principalPayments,
    basis,
    method
  } = input;

  const startDay = toDay(startDate);

  // 事件合并：结息日（付息）+ 还本日（还本），按日期升序；同日付息在前、还本在后。
  interface PendingEvent {
    day: number;
    kind: 'interest' | 'principal';
    amount: number;
  }
  const eventsByDay = new Map<number, PendingEvent[]>();
  const pushEvent = (day: number, kind: 'interest' | 'principal', eventAmount: number): void => {
    const list = eventsByDay.get(day) || [];
    list.push({ day, kind, amount: eventAmount });
    eventsByDay.set(day, list);
  };
  interestDates.forEach(date => pushEvent(toDay(date), 'interest', 0));
  principalPayments.forEach(payment => pushEvent(toDay(payment.date), 'principal', payment.amount));

  const sortedDays = [...eventsByDay.keys()].sort((a, b) => a - b);
  // 利率调整日按天排序
  const adjustmentDays = rateAdjustments
    .map(item => ({ day: toDay(item.date), rate: item.rate }))
    .sort((a, b) => a.day - b.day);

  /** 某天生效的年化利率：取日期 <= 该天的最后一个调整日，无则初始利率。 */
  const rateAt = (day: number): number => {
    let rate = initialRate;
    adjustmentDays.forEach(adjustment => {
      if (adjustment.day <= day) rate = adjustment.rate;
    });
    return rate;
  };

  const events: InterestEventResult[] = [];
  let remaining = amount;
  let lastSettleDay = 0; // 0 = 尚无结息日

  sortedDays.forEach(day => {
    const dayEvents = eventsByDay.get(day) || [];
    // 事件起始日：上次结息日后一日；无结息日则为业务起息日
    const segmentStart = lastSettleDay ? lastSettleDay + 1 : startDay;

    dayEvents.forEach(event => {
      const isInterest = event.kind === 'interest';
      const principal = isInterest ? remaining : event.amount;
      // 本金已全部归还后，后续结息日不再产生付息事件
      if (isInterest && principal <= 0) return;
      // 开区间端点：付息固定 +1；还本仅在算头又算尾时 +1
      const endExclusive = day + (isInterest ? 1 : method === 'include-both-ends' ? 1 : 0);
      if (endExclusive <= segmentStart) {
        // 区间为空（理论上不会发生，防御性跳过）
        events.push({
          date: fromDay(day),
          type: event.kind,
          principal,
          remainingAfter: remaining,
          segments: [],
          interest: 0
        });
        return;
      }

      // 区间内利率调整日分段：[start, r1) [r1, r2) ... [rn, end)
      const inRange = adjustmentDays.filter(adjustment => (
        adjustment.day >= segmentStart && adjustment.day < endExclusive
      ));
      const segments: InterestSegment[] = [];
      let segStart = segmentStart;
      inRange.forEach(adjustment => {
        const rate = rateAt(segStart);
        const days = adjustment.day - segStart;
        segments.push({
          start: fromDay(segStart),
          end: fromDay(adjustment.day),
          days,
          rate,
          dayRate: rate / basis,
          principal,
          interest: principal * (rate / basis) * days
        });
        segStart = adjustment.day;
      });
      const tailRate = rateAt(segStart);
      const tailDays = endExclusive - segStart;
      segments.push({
        start: fromDay(segStart),
        end: fromDay(endExclusive),
        days: tailDays,
        rate: tailRate,
        dayRate: tailRate / basis,
        principal,
        interest: principal * (tailRate / basis) * tailDays
      });

      const interest = segments.reduce((sum, segment) => sum + segment.interest, 0);
      if (!isInterest) remaining = Math.max(0, remaining - event.amount);
      events.push({
        date: fromDay(day),
        type: event.kind,
        principal,
        remainingAfter: remaining,
        segments,
        interest
      });
    });

    // 结息日记录（用于下个事件的起始日）；同日含结息事件时更新
    if (dayEvents.some(event => event.kind === 'interest')) lastSettleDay = day;
  });

  // 全程使用浮点完整精度（与算例表格连续计算一致），不做中间舍入，避免累计误差。
  const totalInterest = events.reduce((sum, event) => sum + event.interest, 0);
  return { events, totalInterest };
}
