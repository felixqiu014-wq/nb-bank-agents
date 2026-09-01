// 统一图表校验层（ChartGuard）：诊断 ECharts 图表「数据 / 元数据」是否可渲染，
// 空态由公共组件 ChartEmptyState 呈现，避免空白画布误导用户。

export type ChartDiagnosis =
  | { ok: true }
  | { ok: false; kind: 'no-data'; message: string }      // 无数据（series/bar/line/indicators 全空）
  | { ok: false; kind: 'missing-meta'; message: string } // 缺元数据（缺 title / 系列名 / 分类轴）
  | { ok: false; kind: 'all-zero'; message: string };    // 有结构但数值全 0

/** 单个系列的最小形状（兼容 analysis/financing/bill 各场景 series 项）。 */
export interface ChartGuardSeries {
  name?: unknown;
  values?: unknown[];
  data?: unknown[];
}

export interface ChartGuardInput {
  title?: string;
  /** 分类轴数据（xAxis/yAxis 类别名）；pie 图可传分片名称；radar 无分类轴则不传。 */
  categories?: unknown[];
  series?: ChartGuardSeries[];
  bar?: ChartGuardSeries;
  line?: ChartGuardSeries;
  /** radar 图指标名（仅参与「无数据」判断，不参与数值判断）。 */
  indicators?: unknown[];
  /** 附加数据（如 hbar 的回款率），不参与数值判断。 */
  extra?: Record<string, unknown[]>;
}

/** 空数据提示文案（验收标准 B）。 */
export const NO_DATA_MESSAGE = '该图表暂无数据';
/** 全零提示文案（验收标准 4）。 */
export const ALL_ZERO_MESSAGE = '该图表数据全为 0';

function seriesValues(entry: ChartGuardSeries | undefined): unknown[] {
  const values = entry?.values ?? entry?.data;
  return Array.isArray(values) ? values : [];
}

/** 收集所有系列条目（series[] + bar + line）。 */
function collectEntries(input: ChartGuardInput): ChartGuardSeries[] {
  const entries: ChartGuardSeries[] = [...(input.series || [])];
  if (input.bar) entries.push(input.bar);
  if (input.line) entries.push(input.line);
  return entries;
}

/**
 * 图表可渲染性诊断：
 * - 无数据：series/bar/line 均无数值点，且 indicators 为空 → no-data
 * - 全零：有数值点但全部为 0（或不可数值化）→ all-zero
 * - 缺元数据：有数据但缺 title / 系列名 / categories → missing-meta
 * - 正常 → ok
 */
export function diagnoseChart(input: ChartGuardInput): ChartDiagnosis {
  const entries = collectEntries(input);
  const hasSeriesData = entries.some(entry => seriesValues(entry).length > 0);
  const hasIndicators = (input.indicators?.length ?? 0) > 0;

  // 1. 无数据：无任何系列结构（或仅剩空系列），且无 radar 指标名。
  if (!hasSeriesData && !hasIndicators) {
    return { ok: false, kind: 'no-data', message: NO_DATA_MESSAGE };
  }

  // 2. 数值点：只统计系列数值（indicators 是轴名称字符串，不参与数值判断）。
  const dataPoints: unknown[] = [];
  entries.forEach(entry => dataPoints.push(...seriesValues(entry)));
  if (!dataPoints.length) {
    // 有结构（如 indicators 有名字）但所有系列 values 为空数组 → 无数据。
    return { ok: false, kind: 'no-data', message: NO_DATA_MESSAGE };
  }

  // 3. 全零：有数值点但全部为 0 / 空串 / 不可数值化。
  const hasNonZero = dataPoints.some(point => {
    const num = Number(point);
    return Number.isFinite(num) && num !== 0;
  });
  if (!hasNonZero) {
    return { ok: false, kind: 'all-zero', message: ALL_ZERO_MESSAGE };
  }

  // 4. 缺元数据：有数据但缺 title / 系列名 / 分类轴。
  const missing: string[] = [];
  if (!input.title) missing.push('标题');
  const hasUnnamedSeries = entries.some(entry => {
    const name = entry.name;
    return name === undefined || name === null || String(name).trim() === '';
  });
  if (entries.length > 0 && hasUnnamedSeries) missing.push('系列名');
  if (input.categories !== undefined && !(input.categories as unknown[]).length) missing.push('分类轴');

  if (missing.length) {
    return { ok: false, kind: 'missing-meta', message: `缺少${missing.join('、')}元数据` };
  }

  return { ok: true };
}
