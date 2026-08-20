// 经营分析统一数据 Store：口径 / 模块 / 手动补录状态与派生视图。

import type {
  AnalysisAnomaly,
  AnalysisIndicatorModel,
  AnalysisMetric,
  AnalysisModuleKey,
  AnalysisStore,
  AnalysisStoreEvent,
  AnalysisStoreState
} from '../../types/business-analysis';

export interface CreateAnalysisStoreOptions {
  model: AnalysisIndicatorModel | null;
}

/** 手动补录计算：actualOverBudget = 实际值 ÷ 输入的预算值 × 100%。 */
function computeManualValue(metric: AnalysisMetric, inputValue: number): number | null {
  if (!metric.manualInput) return null;
  if (metric.manualInput.compute === 'actualOverBudget') {
    // 从代入过程文本中取实际值（"12,500 万 ÷ ？"）；取不到时用 current 兜底。
    const matched = metric.substitution.match(/([\d,]+(?:\.\d+)?)\s*万/);
    const actual = matched ? Number(matched[1].replace(/,/g, '')) : metric.current;
    if (!actual || !inputValue) return null;
    return Math.round((actual / inputValue) * 1000) / 10;
  }
  return null;
}

export function createAnalysisStore(options: CreateAnalysisStoreOptions): AnalysisStore {
  const state: AnalysisStoreState = {
    model: options.model,
    scope: 'group',
    activeModule: 'finance',
    manualMetrics: {}
  };
  const listeners = new Set<(state: AnalysisStoreState, event: AnalysisStoreEvent) => void>();

  function emit(event: AnalysisStoreEvent): void {
    listeners.forEach(listener => listener(state, event));
  }

  function findMetric(metricKey: string): AnalysisMetric | undefined {
    for (const module of state.model?.modules || []) {
      for (const group of module.groups) {
        const found = group.metrics.find(item => item.key === metricKey);
        if (found) return found;
      }
    }
    return undefined;
  }

  return {
    getState: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    setScope(scope) {
      if (state.scope === scope) return;
      state.scope = scope;
      emit({ type: 'scope-change' });
    },
    setActiveModule(module) {
      if (state.activeModule === module) return;
      state.activeModule = module;
      emit({ type: 'module-change' });
    },
    applyManualMetric(metricKey, inputValue) {
      const metric = findMetric(metricKey);
      if (!metric) return { ok: false, message: '未找到指标定义' };
      if (!Number.isFinite(inputValue) || inputValue <= 0) return { ok: false, message: '请输入有效的正数' };
      const value = computeManualValue(metric, inputValue);
      if (value == null) return { ok: false, message: '该指标暂不支持手动补录计算' };
      state.manualMetrics[metricKey] = {
        value,
        inputValue,
        note: `手动补录：${metric.manualInput?.label || '缺失数据'} = ${inputValue.toLocaleString('zh-CN')}，即时计算结果`
      };
      metric.current = value;
      metric.changeText = '手动补录';
      metric.reading = '基于手动补录数据计算，仅供单指标参考';
      metric.completeness = 'approx';
      emit({ type: 'manual-metric' });
      return { ok: true, message: `已按补录数据计算：${metric.label} = ${value}${metric.unit}`, value };
    },
    getModule(key) {
      return state.model?.modules.find(item => item.key === key);
    },
    getCharts(key) {
      return state.model?.charts[key] || [];
    },
    getAnomalies(moduleKey?: AnalysisModuleKey) {
      const all = state.model?.anomalies || [];
      return moduleKey ? all.filter(item => item.module === moduleKey) : all;
    },
    getAnomaly(key: string): AnalysisAnomaly | undefined {
      return state.model?.anomalies.find(item => item.key === key);
    },
    refresh(model) {
      state.model = model;
      state.scope = 'group';
      state.activeModule = 'finance';
      state.manualMetrics = {};
      emit({ type: 'refresh' });
    }
  };
}
