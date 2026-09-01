// 融资管理应用层：把上传确认数据装配成看板可消费的会话输入。
// 严格单链路：底表（BI 数据源）只从 review-dataset-store 读取（缓存 → localStorage → IDB 权威
// 链路），旧快照 key（bon_financing_snapshot_v3）、人工修订（revision/overrides）与报告草稿等
// 非底表状态一律不作为本装配的业务数据来源。

import { agentData } from '../../domain/agent-data';
import { text } from '../../utils/coerce';
import { loadReviewDataset } from '../storage/review-dataset-store';
import { readFinancingAuxiliary } from './financing-upload';
import { financingSnapshotId } from './local-financing-repository';
import type { FinancingDomainModel, FinancingLprState } from '../../types/financing';

export const EMPTY_LPR: FinancingLprState = {
  current: { date: '', y1: '', y5: '' },
  history: [],
  libor: {
    current: { date: '', on1m: '', on3m: '', on6m: '', on12m: '' },
    history: []
  }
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
  return agentData.dateKeyStrict(raw) || raw.slice(0, 10);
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

/** 从确认数据集的 lprHistory 表提取 LPR 记录（demo 重灌后 auxiliary 为空时的兜底）。 */
function tableRecordsForLpr(dataset: unknown): Array<Record<string, unknown>> {
  if (!dataset || typeof dataset !== 'object') return [];
  const record = dataset as Record<string, unknown>;
  const tables = Array.isArray(record.tables) ? record.tables : [];
  const lprTable = tables.find((t: unknown) => {
    const table = t as Record<string, unknown>;
    return table?.tableId === 'lprHistory' || table?.businessTableId === 'lprHistory';
  });
  const rows = (lprTable as Record<string, unknown> | undefined)?.records;
  return Array.isArray(rows) ? rows.filter((r): r is Record<string, unknown> => Boolean(r) && typeof r === 'object') : [];
}

/** 从已确认的 LPR 辅助资料生成当前值和历史值；未上传时回退从确认数据集 lprHistory 表读取。 */
export function buildUploadedLprState(
  base: FinancingLprState = EMPTY_LPR,
  dataset?: unknown
): FinancingLprState {
  const rows = readFinancingAuxiliary('lpr')?.rows || [];
  // 兜底：标准数据集重灌后 auxiliary 为空，从 lprHistory 表提取。
  const fallbackRows = !rows.length && dataset
    ? (tableRecordsForLpr(dataset) || [])
    : [];
  const sourceRows = rows.length ? rows : fallbackRows;
  if (!sourceRows.length) return structuredClone(base);

  const grouped = new Map<string, { date: string; y1: number | null; y5: number | null }>();
  sourceRows.forEach((rawRow: Record<string, unknown>) => {
    // auxiliary 与数据集字段归一化：effectiveDate / lprTerm+lprValue / term+value
    const date = normalizeUploadDate(rawRow.effectiveDate ?? rawRow.date);
    if (!date) return;
    if (!grouped.has(date)) grouped.set(date, { date, y1: null, y5: null });
    const item = grouped.get(date);
    if (!item) return;
    const value = Number.isFinite(Number(rawRow.value))
      ? Number(rawRow.value)
      : parseRate(String(rawRow.lprValue ?? rawRow.valueText ?? ''));
    if (value == null) return;
    const term = String(rawRow.term ?? rawRow.lprTerm ?? '').replace(/\s/g, '').toLowerCase();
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
    history,
    libor: base.libor ?? EMPTY_LPR.libor
  };
}

/**
 * 读取当前融资底表（BI 数据源唯一）并装配会话：
 * 只从 review-dataset-store 读取（缓存 → localStorage → IDB 权威链路），
 * 非合成数据即进入业务模型（含外币 forex 台账）；无有效业务数据 → 空态。
 * 旧快照 key 与人工修订（revision/overrides）属于页面编辑态/历史版本，绝不进入本装配。
 */
export function loadFinancingSession(): FinancingSessionInputs {
  const unified = loadReviewDataset('financing') as Record<string, unknown> | null;
  const dataset = unified && !agentData.isSyntheticDataset(unified) ? unified : null;
  const model = agentData.buildFinancingModel(dataset) as FinancingDomainModel | null;
  if (!model) {
    return {
      snapshotId: '',
      dataset: null,
      model: null,
      lpr: structuredClone(EMPTY_LPR),
      source: 'empty',
      sourceType: 'empty'
    };
  }
  return {
    snapshotId: financingSnapshotId(text(dataset?.confirmedAt)),
    dataset,
    model,
    lpr: buildUploadedLprState(EMPTY_LPR, dataset),
    source: 'uploaded',
    sourceType: 'review-dataset'
  };
}
