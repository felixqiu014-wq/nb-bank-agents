// 融资管理应用层：把上传确认数据装配成看板可消费的会话输入。
// 当前存储仍由审阅数据 Store 提供；Repository 抽象在第一条闭环验收后再接入。

import { agentData } from '../../domain/agent-data';
import { readFinancingAuxiliary } from './financing-upload';
import { localFinancingRepository } from './local-financing-repository';
import type { FinancingRepository } from './financing-repository';
import type { FinancingDomainModel, FinancingLprState } from '../../types/financing';

export const EMPTY_LPR: FinancingLprState = {
  current: { date: '', y1: '', y5: '' },
  history: []
};

export type FinancingDataSource = 'uploaded' | 'empty';

export interface FinancingSessionInputs {
  snapshotId: string;
  dataset: Record<string, unknown> | null;
  model: FinancingDomainModel | null;
  lpr: FinancingLprState;
  source: FinancingDataSource;
  sourceType: 'review-dataset' | 'empty';
}

function normalizeUploadDate(value: unknown): string {
  const raw = String(value ?? '').trim();
  if (!raw) return '';
  if (/^\d{4}[-/.]\d{1,2}[-/.]\d{1,2}$/.test(raw)) {
    const parts = raw.split(/[-/.]/).map(Number);
    return `${parts[0]}-${String(parts[1]).padStart(2, '0')}-${String(parts[2]).padStart(2, '0')}`;
  }
  const matched = raw.match(/(\d{4})年(\d{1,2})月(\d{1,2})日?/);
  if (matched) return `${matched[1]}-${String(Number(matched[2])).padStart(2, '0')}-${String(Number(matched[3])).padStart(2, '0')}`;
  return agentData.dateKey(raw) || raw.slice(0, 10);
}

function parseRate(value: unknown): number | null {
  const text = String(value ?? '').replace(/[^\d.+-]/g, '');
  if (!text) return null;
  const parsed = Number(text);
  return Number.isFinite(parsed) ? parsed : null;
}

function formatRate(value: number | null): string {
  return value == null ? '' : `${value.toFixed(2)}%`;
}

/** 从已确认的 LPR 辅助资料生成当前值和历史值；未上传时保持空态。 */
export function buildUploadedLprState(base: FinancingLprState = EMPTY_LPR): FinancingLprState {
  const rows = readFinancingAuxiliary('lpr')?.rows || [];
  if (!rows.length) return structuredClone(base);

  const grouped = new Map<string, { date: string; y1: number | null; y5: number | null }>();
  rows.forEach(row => {
    const date = normalizeUploadDate(row.effectiveDate);
    if (!date) return;
    if (!grouped.has(date)) grouped.set(date, { date, y1: null, y5: null });
    const item = grouped.get(date);
    if (!item) return;
    const value = Number.isFinite(Number(row.value))
      ? Number(row.value)
      : parseRate(row.valueText);
    if (value == null) return;
    const term = String(row.term || '').replace(/\s/g, '').toLowerCase();
    if (/1年|一年|1y/.test(term)) item.y1 = value;
    else if (/5年|五年|5y/.test(term)) item.y5 = value;
    else if (item.y1 == null) item.y1 = value;
    else if (item.y5 == null) item.y5 = value;
  });

  const imported = [...grouped.values()].sort((left, right) => right.date.localeCompare(left.date));
  if (!imported.length) return structuredClone(base);
  const latest = imported[0];
  const baseY1 = parseRate(base.current.y1);
  const baseY5 = parseRate(base.current.y5);
  const y1 = latest.y1 ?? baseY1;
  const y5 = latest.y5 ?? baseY5;
  const importedDates = new Set(imported.map(item => item.date));
  const history = imported.map(item => [
    item.date,
    formatRate(item.y1 ?? y1),
    formatRate(item.y5 ?? y5),
    '已确认上传 LPR 文件'
  ]).concat((base.history || []).filter(item => !importedDates.has(item[0])));

  return {
    current: { date: latest.date, y1: formatRate(y1), y5: formatRate(y5) },
    history
  };
}

/** 读取当前确认快照；历史演示快照只作为无数据处理，不进入业务模型。 */
export function loadFinancingSession(
  repository: FinancingRepository = localFinancingRepository
): FinancingSessionInputs {
  const snapshot = repository.loadCurrentSnapshot();
  const persistedDataset = snapshot?.data || null;
  const dataset = agentData.isSyntheticDataset(persistedDataset) ? null : persistedDataset;
  const model = agentData.buildFinancingModel(dataset) as FinancingDomainModel | null;
  const source: FinancingDataSource = model ? 'uploaded' : 'empty';
  return {
    snapshotId: snapshot?.snapshotId || '',
    dataset,
    model,
    lpr: buildUploadedLprState(),
    source,
    sourceType: source === 'uploaded' ? 'review-dataset' : 'empty'
  };
}
