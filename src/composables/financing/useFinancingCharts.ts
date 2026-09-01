// 融资看板图表 composable：集中管理 ECharts 初始化、刷新、切换和销毁。

import { ref, type Ref } from 'vue';
import { ensureEcharts } from '../../utils/vendor-loader';
import { escapeHtml } from '../../utils/text';
import type { FinancingStore } from '../../types/financing';

export type FinancingInterestPeriod = 'month' | 'quarter' | 'half' | 'year';

interface FinancingChartInstance {
  setOption(option: unknown, opts?: unknown): void;
  resize(): void;
  dispose(): void;
}

interface FinancingChartsOptions {
  store: FinancingStore;
  exposureEl: Ref<HTMLElement | null>;
  companyEl: Ref<HTMLElement | null>;
  interestEl: Ref<HTMLElement | null>;
  maturityLocalEl: Ref<HTMLElement | null>;
  maturityForeignEl: Ref<HTMLElement | null>;
}

export interface FinancingChartsController {
  activeInterestPeriod: Ref<FinancingInterestPeriod>;
  init: () => Promise<boolean>;
  refresh: () => void;
  setInterestPeriod: (period: FinancingInterestPeriod) => void;
  resize: () => void;
  dispose: () => void;
}

const INK = '#222735';
const GOLD = '#FF8503';
const GOLD_SOFT = 'rgba(255,133,3,.35)';
const UP = '#16B33C';
const MUTE = '#707684';
const PIE_COLORS = ['#4F84F5', UP, GOLD, '#8A63D2', '#12B5B0', '#F2719A', '#7A8199', '#C0A062'];
const baseText = {
  color: MUTE,
  fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, "Noto Sans", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif',
  fontSize: 10
};

export function useFinancingCharts({
  store,
  exposureEl,
  companyEl,
  interestEl,
  maturityLocalEl,
  maturityForeignEl
}: FinancingChartsOptions): FinancingChartsController {
  const activeInterestPeriod = ref<FinancingInterestPeriod>('month');
  let exposureChart: FinancingChartInstance | null = null;
  let companyChart: FinancingChartInstance | null = null;
  let interestChart: FinancingChartInstance | null = null;
  let maturityLocalChart: FinancingChartInstance | null = null;
  let maturityForeignChart: FinancingChartInstance | null = null;

  const getBankBalanceRows = () => store.getBankBalanceDistribution().slice(0, 10);

  function formatCompactAxisTooltip(params: unknown[] = []): string {
    const items = Array.isArray(params) ? params : [params];
    const title = getChartValue(items[0], 'axisValueLabel') || getChartValue(items[0], 'name');
    const rows = items.map(item => {
      const value = Number(getChartValue(item, 'value') ?? 0);
      const marker = getChartValue(item, 'marker');
      const seriesName = getChartValue(item, 'seriesName');
      return `
      <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;margin-top:4px;">
        <span style="display:inline-flex;align-items:center;gap:5px;min-width:0;color:#5f6675;">${marker}<b style="font-weight:500;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escapeHtml(seriesName)}</b></span>
        <strong style="flex:0 0 auto;color:#222735;font-family:monospace;">${Number.isFinite(value) ? value.toLocaleString('zh-CN') : escapeHtml(getChartValue(item, 'value'))}</strong>
      </div>
    `;
    }).join('');
    return `<div style="min-width:150px;max-width:220px;padding:2px 0;"><div style="margin-bottom:5px;color:#222735;font-weight:700;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escapeHtml(title)}</div>${rows}</div>`;
  }

  function compactAxisTooltip(axisPointer: unknown = {}): Record<string, unknown> {
    return {
      trigger: 'axis',
      axisPointer,
      confine: true,
      appendToBody: true,
      className: 'ec-tooltip',
      backgroundColor: 'rgba(255,255,255,.98)',
      borderColor: 'rgba(34,39,53,.14)',
      borderWidth: 1,
      padding: [8, 10],
      extraCssText: 'max-width:240px;white-space:normal;box-shadow:0 14px 34px -22px rgba(34,39,53,.45);border-radius:4px;',
      formatter: formatCompactAxisTooltip
    };
  }

  function createChart(element: HTMLElement | null, option: unknown): FinancingChartInstance | null {
    if (!element || !window.echarts) return null;
    const chart = window.echarts.init(element);
    chart.setOption(option);
    return chart;
  }

  /** 空数据占位：无数据时渲染居中文案（不保留空轴/空图例误导）。 */
  function renderEmpty(chart: FinancingChartInstance | null, element: HTMLElement | null, message: string): FinancingChartInstance | null {
    const option = {
      graphic: {
        type: 'text',
        left: 'center',
        top: 'middle',
        style: { text: message, fill: '#9aa0ab', fontSize: 12, fontWeight: 400 }
      }
    };
    if (chart) {
      chart.setOption(option, true);
      return chart;
    }
    return createChart(element, option);
  }

  function renderExposureChart(): void {
    // F-09 融资余额分布（按银行）：横向柱状图，展示各银行融资余额（欠多少钱）
    const banks = getBankBalanceRows();
    if (!banks.length) {
      exposureChart = renderEmpty(exposureChart, exposureEl.value, '暂无融资余额分布数据');
      return;
    }
    const option = {
      tooltip: compactAxisTooltip({ type: 'shadow' }),
      grid: { left: 48, right: 24, top: 24, bottom: 32, containLabel: true },
      xAxis: {
        type: 'value',
        axisLabel: { ...baseText, margin: 14, hideOverlap: true },
        splitLine: { lineStyle: { color: 'rgba(34,39,53,.08)' } }
      },
      yAxis: { type: 'category', data: banks.map(row => row.bank), axisLabel: { ...baseText, fontSize: 11, color: INK } },
      series: [{
        name: '融资余额', type: 'bar', data: banks.map(row => row.balance),
        itemStyle: { color: GOLD_SOFT, borderRadius: [0, 3, 3, 0] }, barWidth: 16,
        label: { show: true, position: 'right', color: INK, fontSize: 10, fontFamily: 'monospace' }
      }]
    };
    if (exposureChart) exposureChart.setOption(option, true);
    else exposureChart = createChart(exposureEl.value, option);
  }

  function renderCompanyChart(): void {
    // 授信分布圆环图（8.2 口径）：按借款主体聚合授信额度，而非融资余额。
    const creditRows = store.getCreditDistribution().slice(0, 8);
    if (!creditRows.length) {
      companyChart = renderEmpty(companyChart, companyEl.value, '暂无授信分布数据');
      return;
    }
    const option = {
      tooltip: {
        trigger: 'item',
        confine: true,
        appendToBody: true,
        className: 'ec-tooltip',
        backgroundColor: 'rgba(255,255,255,.98)',
        borderColor: 'rgba(34,39,53,.14)',
        borderWidth: 1,
        padding: [8, 10],
        extraCssText: 'max-width:240px;white-space:normal;box-shadow:0 14px 34px -22px rgba(34,39,53,.45);border-radius:4px;',
        formatter: (params: unknown) => {
          const name = getChartValue(params, 'name');
          const value = Number(getChartValue(params, 'value') ?? 0);
          const percent = getChartValue(params, 'percent');
          const marker = getChartValue(params, 'marker');
          return `<div style="min-width:140px;padding:2px 0;">
        <div style="margin-bottom:4px;color:#222735;font-weight:700;">${marker} ${escapeHtml(name)}</div>
        <div style="display:flex;justify-content:space-between;gap:14px;color:#5f6675;">
          <span>授信额度</span><strong style="color:#222735;font-family:monospace;">${value.toLocaleString('zh-CN')} 万元</strong>
        </div>
        <div style="display:flex;justify-content:space-between;gap:14px;color:#5f6675;">
          <span>占比</span><strong style="color:#222735;font-family:monospace;">${escapeHtml(percent)}%</strong>
        </div>
      </div>`;
        }
      },
      legend: { bottom: 0, textStyle: baseText, itemWidth: 12, itemHeight: 8 },
      series: [{
        name: '授信企业分布', type: 'pie',
        radius: ['44%', '68%'], center: ['50%', '44%'],
        avoidLabelOverlap: true,
        itemStyle: { borderColor: '#fff', borderWidth: 2 },
        label: { color: INK, fontSize: 10, formatter: '{b}\n{d}%' },
        labelLine: { length: 10, length2: 8, lineStyle: { color: 'rgba(34,39,53,.35)' } },
        emphasis: { scaleSize: 6, label: { fontWeight: 600 } },
        data: creditRows.map((row, index) => ({
          name: row.entity,
          value: row.amount,
          itemStyle: { color: PIE_COLORS[index % PIE_COLORS.length] }
        }))
      }]
    };
    if (companyChart) companyChart.setOption(option, true);
    else companyChart = createChart(companyEl.value, option);
  }

  function formatInterestTooltip(params: unknown[] = []): string {
    const items = Array.isArray(params) ? params : [params];
    const title = getChartValue(items[0], 'axisValueLabel') || getChartValue(items[0], 'name');
    const rows = items.map(item => {
      const value = Number(getChartValue(item, 'value') ?? 0);
      const label = getChartValue(item, 'seriesName').replace('（柱）', '');
      return `
      <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;margin-top:4px;">
        <span style="display:inline-flex;align-items:center;gap:5px;min-width:0;color:#5f6675;">${getChartValue(item, 'marker')}<b style="font-weight:500;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escapeHtml(label)}</b></span>
        <strong style="flex:0 0 auto;color:#222735;font-family:monospace;">${Number.isFinite(value) ? value.toLocaleString('zh-CN') : escapeHtml(getChartValue(item, 'value'))}</strong>
      </div>
    `;
    }).join('');
    return `<div style="min-width:170px;max-width:230px;padding:2px 0;"><div style="margin-bottom:5px;color:#222735;font-weight:700;">${escapeHtml(title)}</div>${rows}</div>`;
  }

  function renderInterest(period: FinancingInterestPeriod): void {
    activeInterestPeriod.value = period;
    const data = store.getInterest(period);
    const hasData = (data.total || []).some(value => value > 0);
    if (!hasData) {
      interestChart = renderEmpty(interestChart, interestEl.value, '暂无利息成本数据');
      return;
    }
    const series: unknown[] = [{
      name: '总利息（柱）', type: 'bar', data: data.total, barWidth: 26,
      // F-08 利息加总数在柱状图上直接显示
      label: {
        show: true, position: 'top', color: INK, fontSize: 10, fontFamily: 'monospace',
        formatter: (params: unknown) => Number(getChartValue(params, 'value') ?? 0).toLocaleString('zh-CN')
      },
      itemStyle: { color: 'rgba(34,39,53,.14)', borderColor: INK, borderWidth: 1, borderType: 'dashed' }
    }];
    const colors = ['#4F84F5', UP, GOLD];
    Object.keys(data.banks).forEach((bank, index) => {
      series.push({
        name: bank, type: 'line', smooth: true, data: data.banks[bank],
        lineStyle: { color: colors[index], width: 2 },
        itemStyle: { color: colors[index] }, symbolSize: 6
      });
    });
    const option = {
      tooltip: {
        trigger: 'axis',
        confine: true,
        appendToBody: true,
        className: 'ec-tooltip',
        backgroundColor: 'rgba(255,255,255,.98)',
        borderColor: 'rgba(34,39,53,.14)',
        borderWidth: 1,
        padding: [8, 10],
        extraCssText: 'max-width:240px;white-space:normal;box-shadow:0 14px 34px -22px rgba(34,39,53,.45);border-radius:4px;',
        formatter: formatInterestTooltip
      },
      legend: {
        bottom: 8, left: 'center', width: '88%', type: 'scroll',
        itemGap: 14, itemWidth: 12, itemHeight: 8,
        textStyle: { ...baseText, fontSize: 10 }
      },
      grid: { left: 48, right: 20, top: 24, bottom: 72, containLabel: true },
      xAxis: {
        type: 'category', data: data.x, axisTick: { alignWithLabel: true },
        axisLabel: { ...baseText, margin: 14, hideOverlap: true }
      },
      yAxis: { type: 'value', name: '万元', nameTextStyle: baseText, axisLabel: baseText, splitLine: { lineStyle: { color: 'rgba(34,39,53,.08)' } } },
      series
    };
    if (interestChart) interestChart.setOption(option, true);
    else interestChart = createChart(interestEl.value, option);
  }

  /* ---------- F-07 未来半年融资到期分布（本币/外币堆叠柱状图） ---------- */
  function maturityStackSeries(types: string[], byType: Record<string, number>[]): unknown[] {
    const colors = ['#4F84F5', UP, GOLD, '#8A63D2', '#12B5B0', '#F2719A', '#7A8199', '#C0A062'];
    return types.map((type, index) => ({
      name: type,
      type: 'bar',
      stack: 'maturity',
      data: byType.map(point => point[type] || 0),
      itemStyle: { color: colors[index % colors.length] },
      barMaxWidth: 28
    }));
  }

  function renderMaturityChart(ccy: 'local' | 'foreign'): void {
    const element = ccy === 'local' ? maturityLocalEl.value : maturityForeignEl.value;
    if (!element) return;
    const distribution = store.getMaturityDistribution();
    const points = distribution.points;
    const types = ccy === 'local' ? distribution.localTypes : distribution.foreignTypes;
    const byType = points.map(point => ccy === 'local' ? point.localByType : point.foreignByType);
    const totals = points.map(point => ccy === 'local' ? point.local : point.foreign);
    // 该币种无任何到期数据：渲染「暂无数据」占位，避免全 0 空图（外币与产品台账 foreign.visible 行为一致）。
    if (!totals.some(value => value > 0)) {
      const chart = ccy === 'local' ? maturityLocalChart : maturityForeignChart;
      const next = renderEmpty(chart, element, ccy === 'local' ? '暂无本币融资到期数据' : '暂无外币融资到期数据');
      if (ccy === 'local') maturityLocalChart = next;
      else maturityForeignChart = next;
      return;
    }
    const series = [
      ...maturityStackSeries(types, byType),
      // 总到期金额折线：直观看到每月到期规模与走势
      {
        name: '到期合计', type: 'line', smooth: true, data: totals,
        lineStyle: { color: INK, width: 2 }, itemStyle: { color: INK }, symbolSize: 6,
        label: { show: true, position: 'top', color: INK, fontSize: 10, fontFamily: 'monospace' }
      }
    ];
    const option = {
      tooltip: compactAxisTooltip({ type: 'shadow' }),
      legend: {
        bottom: 8, left: 'center', width: '90%', type: 'scroll',
        itemGap: 14, itemWidth: 12, itemHeight: 8,
        textStyle: { ...baseText, fontSize: 10 }
      },
      grid: { left: 48, right: 24, top: 28, bottom: 72, containLabel: true },
      xAxis: {
        type: 'category', data: points.map(point => point.label),
        axisTick: { alignWithLabel: true }, axisLabel: { ...baseText, margin: 14 }
      },
      yAxis: {
        type: 'value', name: ccy === 'local' ? '万元' : '原币金额',
        nameTextStyle: baseText, axisLabel: baseText,
        splitLine: { lineStyle: { color: 'rgba(34,39,53,.08)' } }
      },
      series
    };
    // 已有实例则 setOption 增量更新（refresh 场景），否则首次 init（避免重复 init 报错）。
    // 元素上可能已有 ECharts 实例（如异常后残留），用 getInstanceByDom 兜底复用。
    let current = ccy === 'local' ? maturityLocalChart : maturityForeignChart;
    if (!current && window.echarts) current = window.echarts.getInstanceByDom(element) || null;
    if (current) {
      // notMerge 全量替换：筛选后类型/银行变化时移除旧 series，避免图例残留。
      current.setOption(option, true);
      if (ccy === 'local') maturityLocalChart = current;
      else maturityForeignChart = current;
      return;
    }
    const chart = createChart(element, option);
    if (ccy === 'local') maturityLocalChart = chart;
    else maturityForeignChart = chart;
  }

  function renderMaturityCharts(): void {
    renderMaturityChart('local');
    renderMaturityChart('foreign');
  }

  function refresh(): void {
    // 各 render 函数内部处理「有实例 setOption(notMerge) / 无实例 init」，
    // 全部使用完整 option 重建，保证筛选/数据变化后 series 集合正确收敛。
    renderExposureChart();
    renderCompanyChart();
    renderInterest(activeInterestPeriod.value);
    renderMaturityChart('local');
    renderMaturityChart('foreign');
  }

  async function init(): Promise<boolean> {
    await ensureEcharts();
    if (!window.echarts) return false;
    dispose();
    renderExposureChart();
    renderCompanyChart();
    renderInterest(activeInterestPeriod.value);
    renderMaturityCharts();
    return Boolean(exposureChart && companyChart && interestChart);
  }

  function setInterestPeriod(period: FinancingInterestPeriod): void {
    renderInterest(period);
  }

  function resize(): void {
    [exposureChart, companyChart, interestChart, maturityLocalChart, maturityForeignChart]
      .forEach(chart => chart?.resize());
  }

  function dispose(): void {
    [exposureChart, companyChart, interestChart, maturityLocalChart, maturityForeignChart]
      .forEach(chart => chart?.dispose());
    exposureChart = null;
    companyChart = null;
    interestChart = null;
    maturityLocalChart = null;
    maturityForeignChart = null;
  }

  return {
    activeInterestPeriod,
    init,
    refresh,
    setInterestPeriod,
    resize,
    dispose
  };
}

function getChartValue(value: unknown, key: string): string {
  if (!value || typeof value !== 'object') return '';
  const record = value as Record<string, unknown>;
  return String(record[key] ?? '');
}
