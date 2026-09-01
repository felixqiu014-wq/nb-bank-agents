// 资金预测领域类型：模型、日流水、聚合周期、沙盘条件、会话输入与 AI 上下文。
// 对齐 reimburse-types 的场景内类型归置；ForecastEvent 复用 agent-data 的标准事件定义。

import type { ForecastEvent } from '../../domain/agent-data';

/** 沙盘变动条件类型（6 类：经营/投资/筹资 × 流入/流出）。 */
export type ForecastConditionType =
  | 'op_in'
  | 'op_out'
  | 'iv_in'
  | 'iv_out'
  | 'fn_in'
  | 'fn_out';

/** 图表粒度。 */
export type ForecastGranularity = 'day' | 'week' | 'month';

/** 数据来源（上传确认 / 空态）。 */
export type ForecastDataSource = 'uploaded' | 'empty';

/** 沙盘变动条件（手工调整或 AI 球意图确认后写入条件区）。 */
export interface ForecastCondition {
  id: number;
  type: ForecastConditionType;
  /** 细项名称；未填写时规范化为「人工增补」（意见#7）。 */
  item: string;
  /** 变动金额（元，正数）。 */
  amount: number;
  /** 生效日期（ISO yyyy-mm-dd）。 */
  date: string;
  /** 兼容旧模板的方向符号；历史行为不写入（恒 undefined，展示恒为「-」），保留字段仅供类型对齐。 */
  sign?: 1 | -1;
}

/** 修改历史条目：覆盖为新基线时写入，删除即重算基线。 */
export interface ForecastHistoryEntry {
  id: number;
  time: Date;
  timeText: string;
  conds: ForecastCondition[];
}

/** 日粒度流水行（金额单位：元）。 */
export interface ForecastDaily {
  date: Date;
  opIn: number;
  opOut: number;
  ivIn: number;
  ivOut: number;
  fnIn: number;
  fnOut: number;
  /** 底表依据明细：[类型, 事项, 金额(元), 依据]。 */
  details: Array<[string, string, number, string]>;
  /** 来源穿透（来源表名），与 details 同长度对应。 */
  sourceTables?: string[];
  /** 是否可调整标记，与 details 同长度对应。 */
  adjustableFlags?: boolean[];
}

/** 聚合周期（日/周/月粒度下的柱子与水位）。 */
export interface ForecastPeriod {
  label: string;
  firstDate: Date;
  inflow: number;
  outflow: number;
  opIn: number;
  opOut: number;
  ivIn: number;
  ivOut: number;
  fnIn: number;
  fnOut: number;
  details: Array<[string, string, number, string]>;
  /** 来源穿透（来源表名），与 details 同长度对应。 */
  sourceTables?: string[];
  /** 是否可调整标记，与 details 同长度对应。 */
  adjustableFlags?: boolean[];
  dayIdx: number[];
  ending: number;
  /** 综合水位 = ending + 可用授信 + 可贴现票据（固定值）。 */
  totalLiquidity: number;
}

/** 资金预测业务模型（agent-data.buildForecastModel 的返回结构）。 */
export interface ForecastModel {
  source: 'review-dataset';
  dataset: unknown;
  /** 科目余额最新日期。 */
  balanceDate: string;
  /** 当前银行余额（元）。 */
  bankBalance: number;
  /** 已批未提授信（元）。 */
  availableCredit: number;
  /** 当月累计应收账款（元）。 */
  monthlyReceivable: number;
  /** 票据资产存量（元）。 */
  billAssets: number;
  /** 可动用头寸合计 = 银行余额 + 授信 + 票据。 */
  totalLiquidity: number;
  /** 银行余额占可动用头寸比（0~1，null 表示无可动用头寸）。 */
  bankBalanceShare: number | null;
  /** 可用授信占可动用头寸比。 */
  creditShare: number | null;
  /** 资金安全线（元）。 */
  safeLine: number;
  /** 配置指定的预测周期天数（0 表示使用默认值）。 */
  cycleDays: number;
  events: ForecastEvent[];
  counts: {
    bankAccounts: number;
    receivables: number;
    payables: number;
    bills: number;
    credits: number;
    events: number;
  };
}

/** 会话装配输入（loadForecastSession 的返回）。 */
export interface ForecastSessionInputs {
  snapshotId: string;
  dataset: Record<string, unknown> | null;
  model: ForecastModel | null;
  source: ForecastDataSource;
}

/** 类型 → 展示标签 / 方向符号 / 日流水字段 的领域映射。 */
export const TYPE_META: Record<ForecastConditionType, {
  label: string;
  sign: 1 | -1;
  field: 'opIn' | 'opOut' | 'ivIn' | 'ivOut' | 'fnIn' | 'fnOut';
}> = {
  op_in: { label: '经营流入', sign: 1, field: 'opIn' },
  op_out: { label: '经营流出', sign: -1, field: 'opOut' },
  iv_in: { label: '投资流入', sign: 1, field: 'ivIn' },
  iv_out: { label: '投资流出', sign: -1, field: 'ivOut' },
  fn_in: { label: '筹资流入', sign: 1, field: 'fnIn' },
  fn_out: { label: '筹资流出', sign: -1, field: 'fnOut' }
};
