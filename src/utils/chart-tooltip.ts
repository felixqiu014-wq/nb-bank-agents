import { escapeHtml } from './text';

export interface ChartTooltipParam {
  axisValue?: unknown;
  axisValueLabel?: unknown;
  name?: unknown;
  seriesName?: unknown;
  value?: unknown;
  marker?: string;
  percent?: unknown;
}

interface TooltipSize {
  contentSize: [number, number];
  viewSize: [number, number];
}

interface ChartTooltipFormatOptions {
  maxRows?: number;
  valueLabel?: string;
  valueSuffix?: string;
  stripSeriesSuffix?: string;
  extraRows?: (item: ChartTooltipParam) => Array<{ label: string; value: string }>;
}

export function formatChartValue(value: unknown): string {
  if (Array.isArray(value)) return value.map(item => formatChartValue(item)).join(' / ');
  if (typeof value === 'number') return value.toLocaleString('zh-CN');
  return String(value ?? '');
}

export function formatCompactChartTooltip(
  params: unknown,
  options: ChartTooltipFormatOptions = {}
): string {
  const items = (Array.isArray(params) ? params : [params]) as ChartTooltipParam[];
  const first = items[0] || {};
  const rawTitle = first.axisValueLabel ?? first.axisValue ?? first.name ?? '';
  const title = shortenTooltipText(rawTitle);
  const maxRows = options.maxRows ?? 3;
  const rows = items.slice(0, maxRows).map(item => {
    const seriesName = String(item.seriesName ?? item.name ?? '').replace(options.stripSeriesSuffix || '', '');
    const label = options.valueLabel || seriesName;
    const value = `${formatChartValue(item.value)}${options.valueSuffix || ''}`;
    const extraRows = options.extraRows?.(item) || [];
    return `<div class="bon-chart-tooltip__row"><span>${escapeHtml(label)}</span><strong>${escapeHtml(value)}</strong></div>${extraRows.map(row => `<div class="bon-chart-tooltip__row"><span>${escapeHtml(row.label)}</span><strong>${escapeHtml(row.value)}</strong></div>`).join('')}`;
  }).join('');
  return `<div class="bon-chart-tooltip__title">${escapeHtml(title)}</div>${rows}`;
}

export function formatRadarChartTooltip(params: unknown, indicators: string[]): string {
  const item = (Array.isArray(params) ? params[0] : params) as ChartTooltipParam;
  const values = item.value as unknown[];
  const rows = indicators.map((indicator, index) => `<div class="bon-chart-tooltip__row"><span>${escapeHtml(indicator)}</span><strong>${escapeHtml(formatChartValue(values[index]))}</strong></div>`).join('');
  return `<div class="bon-chart-tooltip__title">${escapeHtml(shortenTooltipText(item.name))}</div>${rows}`;
}

export function createChartTooltip(
  trigger: 'axis' | 'item',
  formatter: (params: unknown) => string,
  chartEl: HTMLElement | null,
  axisPointer: Record<string, unknown> = {}
): Record<string, unknown> {
  return {
    trigger,
    axisPointer,
    formatter,
    position: (point: [number, number], _params: unknown, _dom: HTMLElement, _rect: unknown, size: TooltipSize) => {
      const gap = 12;
      const [viewWidth, viewHeight] = size.viewSize;
      const [contentWidth, contentHeight] = size.contentSize;
      const chartRect = chartEl?.getBoundingClientRect();
      const chartLeft = chartRect?.left || 0;
      const chartRight = chartRect?.right || viewWidth;
      const roomRight = chartRight - point[0] - gap;
      const roomLeft = point[0] - chartLeft - gap;
      const placeRight = roomRight >= contentWidth && roomRight >= roomLeft;
      let left = placeRight ? point[0] + gap : point[0] - contentWidth - gap;
      let top = point[1] - contentHeight - gap;
      left = Math.max(gap, Math.min(left, viewWidth - contentWidth - gap));
      if (top < gap) top = point[1] + gap;
      top = Math.max(gap, Math.min(top, viewHeight - contentHeight - gap));
      return [left, top];
    },
    appendToBody: true,
    confine: false,
    className: 'bon-chart-tooltip',
    extraCssText: 'z-index: 3200; max-width: 220px; pointer-events: none;'
  };
}

function shortenTooltipText(value: unknown): string {
  const text = String(value ?? '');
  return text.length > 18 ? `${text.slice(0, 18)}…` : text;
}
