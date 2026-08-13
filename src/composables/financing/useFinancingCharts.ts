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
  interestEl
}: FinancingChartsOptions): FinancingChartsController {
  const activeInterestPeriod = ref<FinancingInterestPeriod>('month');
  let exposureChart: FinancingChartInstance | null = null;
  let companyChart: FinancingChartInstance | null = null;
  let interestChart: FinancingChartInstance | null = null;

  const getExposureRows = () => store.getBankExposure().slice(0, 8);
  const getEntityRows = () => store.getEntityDistribution().slice(0, 8);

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
      className: 'financing-chart-tooltip',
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

  function renderExposureChart(): void {
    exposureChart = createChart(exposureEl.value, {
      tooltip: compactAxisTooltip({ type: 'shadow' }),
      legend: {
        bottom: 8, left: 'center', width: '88%', type: 'plain',
        itemGap: 18, itemWidth: 12, itemHeight: 8,
        textStyle: { ...baseText, fontSize: 10 }
      },
      grid: { left: 48, right: 20, top: 24, bottom: 68, containLabel: true },
      xAxis: {
        type: 'value',
        axisLabel: { ...baseText, margin: 14, hideOverlap: true },
        splitLine: { lineStyle: { color: 'rgba(34,39,53,.08)' } }
      },
      yAxis: { type: 'category', data: getExposureRows().map(row => row.bank), axisLabel: { ...baseText, fontSize: 11, color: INK } },
      series: [
        { name: '已用额度', type: 'bar', stack: 't', data: getExposureRows().map(row => row.used), itemStyle: { color: INK }, barWidth: 16 },
        { name: '剩余敞口', type: 'bar', stack: 't', data: getExposureRows().map(row => row.remain), itemStyle: { color: GOLD_SOFT } }
      ]
    });
  }

  function renderCompanyChart(): void {
    companyChart = createChart(companyEl.value, {
      tooltip: {
        trigger: 'item',
        confine: true,
        appendToBody: true,
        className: 'financing-chart-tooltip',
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
          <span>融资余额</span><strong style="color:#222735;font-family:monospace;">${value.toLocaleString('zh-CN')} 万元</strong>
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
        data: getEntityRows().map((row, index) => ({
          name: row.entity,
          value: row.amount,
          itemStyle: { color: PIE_COLORS[index % PIE_COLORS.length] }
        }))
      }]
    });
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
    const series: unknown[] = [{
      name: '总利息（柱）', type: 'bar', data: data.total, barWidth: 26,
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
    if (!interestChart) {
      interestChart = createChart(interestEl.value, {
        tooltip: {
          trigger: 'axis',
          confine: true,
          appendToBody: true,
          className: 'financing-chart-tooltip',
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
      });
    } else {
      interestChart.setOption({ xAxis: { data: data.x }, series });
    }
  }

  function refresh(): void {
    if (!exposureChart || !companyChart || !interestChart) return;
    const exposure = getExposureRows();
    exposureChart.setOption({
      yAxis: { data: exposure.map(row => row.bank) },
      series: [
        { data: exposure.map(row => row.used) },
        { data: exposure.map(row => row.remain) }
      ]
    });
    const entities = getEntityRows();
    companyChart.setOption({
      series: [{
        data: entities.map((row, index) => ({
          name: row.entity,
          value: row.amount,
          itemStyle: { color: PIE_COLORS[index % PIE_COLORS.length] }
        }))
      }]
    });
    renderInterest(activeInterestPeriod.value);
  }

  async function init(): Promise<boolean> {
    await ensureEcharts();
    if (!window.echarts) return false;
    dispose();
    renderExposureChart();
    renderCompanyChart();
    renderInterest(activeInterestPeriod.value);
    return Boolean(exposureChart && companyChart && interestChart);
  }

  function setInterestPeriod(period: FinancingInterestPeriod): void {
    renderInterest(period);
  }

  function resize(): void {
    [exposureChart, companyChart, interestChart].forEach(chart => chart?.resize());
  }

  function dispose(): void {
    [exposureChart, companyChart, interestChart].forEach(chart => chart?.dispose());
    exposureChart = null;
    companyChart = null;
    interestChart = null;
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
