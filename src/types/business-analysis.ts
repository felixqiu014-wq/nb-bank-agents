// 经营分析智能体类型定义：对齐 PRD「四大模块 + 指标卡 + 异动穿透 + 底部结论」结构。

export type AnalysisModuleKey = 'finance' | 'revenue' | 'cost' | 'cashflow';
export type AnalysisCompleteness = 'ok' | 'approx' | 'missing';
export type AnalysisTrend = 'up' | 'down' | 'flat' | 'up-bad' | 'none';

export interface AnalysisMetric {
  key: string;
  label: string;
  unit: string;
  /** 缺数据指标为 null，卡片置灰并支持手动补录计算。 */
  current: number | null;
  previous: number | null;
  changeText: string;
  trend: AnalysisTrend;
  reading: string;
  formula: string;
  substitution: string;
  dataSource: string;
  completeness: AnalysisCompleteness;
  /** 缺失数据说明（completeness = missing 时展示）。 */
  missingData?: string;
  /** 手动补录配置：目前仅支持 actualOverBudget（实际 ÷ 预算 × 100%）。 */
  manualInput?: { label: string; compute: 'actualOverBudget' };
  /** 关联的重点异动。 */
  anomalyKey?: string;
}

export interface AnalysisMetricGroup {
  key: string;
  label: string;
  metrics: AnalysisMetric[];
}

export interface AnalysisModule {
  key: AnalysisModuleKey;
  label: string;
  groups: AnalysisMetricGroup[];
}

export interface AnalysisChartSeries {
  name: string;
  values: number[];
}

export interface AnalysisChart {
  key: string;
  type: 'radar' | 'bar' | 'hbar' | 'line' | 'stackBar' | 'barLine';
  title: string;
  sub: string;
  categories?: string[];
  indicators?: string[];
  series?: AnalysisChartSeries[];
  bar?: AnalysisChartSeries;
  line?: AnalysisChartSeries;
  extra?: Record<string, string[]>;
  /** 图表级关联异动（点击图表元素时优先穿透，L5）。 */
  anomalyKey?: string;
  /** 系列名 → 异动 key：点击图表元素时按 seriesName 尽量匹配对应异动（L5/K4）。 */
  drilldownSeries?: Record<string, string>;
  /** 图表分析卡文案（AI 分析结论融入图表下方）。 */
  insight: string;
}

export interface AnalysisAnomaly {
  key: string;
  module: AnalysisModuleKey;
  title: string;
  layers: {
    fact: string;
    cause: string[];
    evidence: string[];
    pending: string[];
    action: string[];
  };
  /** 贡献穿透：集团 → 子公司/业务 → 说明。 */
  contributions: string[][];
}

export interface AnalysisConclusions {
  overall: string[];
  suggestions: Array<{ priority: number; text: string }>;
  risks: Array<{ level: string; title: string; fact: string; action: string }>;
}

export interface AnalysisDataFile {
  name: string;
  category: string;
  period: string;
  status: string;
  completeness: string;
}

export interface AnalysisDataCenter {
  current: AnalysisDataFile[];
  previous: AnalysisDataFile[];
  history: AnalysisDataFile[];
}

export interface AnalysisIndicatorModel {
  periods: {
    current: { key: string; label: string };
    previous: { key: string; label: string };
    relation: string;
    history: string[];
  };
  entities: Array<{ id: string; name: string }>;
  completeness: { level: string; notes: string[] };
  modules: AnalysisModule[];
  charts: Record<AnalysisModuleKey, AnalysisChart[]>;
  anomalies: AnalysisAnomaly[];
  conclusions: AnalysisConclusions;
  dataCenter: AnalysisDataCenter;
}

export interface AnalysisStoreState {
  model: AnalysisIndicatorModel | null;
  /** 口径：group = 集团合并；其余为子公司 id。 */
  scope: string;
  activeModule: AnalysisModuleKey;
  /** 手动补录的指标值（key = metric.key）。 */
  manualMetrics: Record<string, { value: number; inputValue: number; note: string }>;
}

export interface AnalysisStoreEvent {
  type: 'scope-change' | 'module-change' | 'manual-metric' | 'refresh';
}

export interface AnalysisStore {
  getState(): AnalysisStoreState;
  subscribe(listener: (state: AnalysisStoreState, event: AnalysisStoreEvent) => void): () => void;
  setScope(scope: string): void;
  setActiveModule(module: AnalysisModuleKey): void;
  /** 手动补录缺失指标：返回计算后的指标值。 */
  applyManualMetric(metricKey: string, inputValue: number): { ok: boolean; message: string; value?: number };
  getModule(key: AnalysisModuleKey): AnalysisModule | undefined;
  getCharts(key: AnalysisModuleKey): AnalysisChart[];
  getAnomalies(moduleKey?: AnalysisModuleKey): AnalysisAnomaly[];
  getAnomaly(key: string): AnalysisAnomaly | undefined;
  /** 上传审阅确认后原地回流（无刷新重建看板）。 */
  refresh(model: AnalysisIndicatorModel | null): void;
}
