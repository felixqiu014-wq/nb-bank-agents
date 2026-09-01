// 资金预测 AI 上下文：向机器人/模型提供当前预测快照的可解释摘要（不含原始文件与内部对象）。
// 同时承载沙盘推演意图识别（来自 AI 球自然语言 → 沙盘条件），对齐 v2「资金预测.html」桥接行为。

import type { ForecastEvent } from '../../domain/agent-data';
import type {
  ForecastCondition,
  ForecastConditionType,
  ForecastDataSource,
  ForecastGranularity,
  ForecastModel
} from './forecast-types';
import { TYPE_META } from './forecast-types';
import { addDays, diso } from './forecast-calc';

export interface ForecastAiContextInput {
  model: ForecastModel | null;
  source: ForecastDataSource;
  snapshotId: string;
  gran: ForecastGranularity;
  conds: ForecastCondition[];
  start: Date;
  days: number;
  opening: number;
  safeLine: number;
}

export interface ForecastAiContext {
  source: 'forecast-dashboard';
  dataSource: ForecastDataSource;
  snapshotId: string;
  /** 当前图表粒度（兼容旧 variables 字段）。 */
  gran: ForecastGranularity;
  /** 沙盘条件数量（兼容旧 variables 字段）。 */
  conds: number;
  /** 沙盘条件明细（类型 / 标签 / 细项 / 金额 / 日期）。 */
  condItems: Array<{ type: ForecastConditionType; label: string; item: string; amount: number; date: string }>;
  /** 预测区间（ISO 起止）。 */
  range: { start: string; end: string };
  kpis: {
    bankBalance: number;
    availableCredit: number;
    monthlyReceivable: number;
    billAssets: number;
    totalLiquidity: number;
    bankBalanceShare: number | null;
    creditShare: number | null;
  };
  safeLine: number;
  opening: number;
  /** 预测期现金流事件（已裁剪的标量行，不含来源对象）。 */
  events: Array<Pick<ForecastEvent, 'date' | 'category' | 'type' | 'name' | 'amount' | 'source'>>;
}

/** 构造发送给机器人的资金预测上下文；刻意不暴露 dataset / 原始记录对象。 */
export function buildForecastAiContext(input: ForecastAiContextInput): ForecastAiContext {
  const model = input.model;
  const events = (model?.events || []).map(event => ({
    date: event.date,
    category: event.category,
    type: event.type,
    name: event.name,
    amount: event.amount,
    source: event.source
  }));
  return {
    source: 'forecast-dashboard',
    dataSource: input.source,
    snapshotId: input.snapshotId,
    gran: input.gran,
    conds: input.conds.length,
    condItems: input.conds.map(condition => ({
      type: condition.type,
      label: TYPE_META[condition.type].label,
      item: condition.item,
      amount: condition.amount,
      date: condition.date
    })),
    range: {
      start: diso(input.start),
      end: diso(addDays(input.start, input.days))
    },
    kpis: {
      bankBalance: model?.bankBalance || 0,
      availableCredit: model?.availableCredit || 0,
      monthlyReceivable: model?.monthlyReceivable || 0,
      billAssets: model?.billAssets || 0,
      totalLiquidity: model?.totalLiquidity || 0,
      bankBalanceShare: model?.bankBalanceShare ?? null,
      creditShare: model?.creditShare ?? null
    },
    safeLine: input.safeLine,
    opening: input.opening,
    events
  };
}

/** 沙盘推演意图（AI 球自然语言识别结果）。 */
export type ForecastIntent =
  | { kind: 'wealth'; amount: number }
  | { kind: 'sandbox'; type: ForecastConditionType; item?: string; amount: number; delay: number }
  | null;

/**
 * 从用户自然语言识别沙盘意图：
 * - 买理财 / 理财影响 → wealth（理财占用，暂不入条件区）；
 * - 金额 + （推迟 | 付款/支付/支出 | 回款/收入/融资）→ sandbox 条件。
 * 识别不了返回 null，交给 FastGPT 常规问答。
 */
export function detectForecastIntent(text: string): ForecastIntent {
  const amount = (text.match(/(\d+(?:\.\d+)?)\s*万/) || [])[1];
  const days = (text.match(/(\d+)\s*天/) || [])[1];
  const isOut = /付款|支付|支出|租金|缴纳|还/.test(text);
  const isDelay = /推迟|延期|延后/.test(text);
  const isIncome = /回款|收款|收入|融资|借款|理财赎回/.test(text);
  if (/买.*理财|理财.*影响/.test(text) && amount) return { kind: 'wealth', amount: Number(amount) };
  if (amount && (isDelay || isOut || isIncome)) {
    const supplier = text.match(/供应商\s*([A-Za-z一-龥])/);
    return {
      kind: 'sandbox',
      type: isDelay || isOut ? 'op_out' : 'op_in',
      item: supplier ? `供应商${supplier[1]}货款` : undefined,
      amount: Number(amount),
      delay: days ? Number(days) : 0
    };
  }
  return null;
}
