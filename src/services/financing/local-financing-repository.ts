// localStorage 融资 Repository：当前 POC 的可替换基础设施实现。

import { readJson, removeItem, writeJson } from '../../utils/storage';
import type {
  FinancingRepository,
  FinancingRevision,
  FinancingRevisionState,
  FinancingSnapshot
} from './financing-repository';

export const FINANCING_SNAPSHOT_STORAGE_KEY = 'bon_financing_snapshot_v1';
export const FINANCING_REVISION_STORAGE_KEY = 'bon_financing_revision_v1';
export const LEGACY_FINANCING_OVERRIDE_STORAGE_KEY = 'bon_financing_overrides_v1';
export const FINANCING_DATA_STORAGE_KEY = 'bon_review_confirmed_dataset_v2_financing';
export const LEGACY_FINANCING_DATA_STORAGE_KEY = 'bon_review_confirmed_dataset_v1';

interface LegacyOverride {
  sourceConfirmedAt?: string;
  ledgers?: Record<string, unknown>;
  lpr?: Record<string, unknown>;
}

function text(value: unknown): string {
  return String(value ?? '').trim();
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function clone<T>(value: T): T {
  return structuredClone(value);
}

function normalizeData(value: unknown): Record<string, unknown> | null {
  return isRecord(value) ? clone(value) : null;
}

export function financingSnapshotId(confirmedAt = '', fallback = 'current'): string {
  return `financing-${encodeURIComponent(text(confirmedAt) || fallback)}`;
}

function snapshotIdFor(confirmedAt: string, createdAt: string): string {
  return financingSnapshotId(confirmedAt, createdAt);
}

function normalizeSnapshot(value: unknown): FinancingSnapshot | null {
  if (!isRecord(value) || value.target !== 'financing') return null;
  const data = normalizeData(value.data);
  if (!data) return null;
  const confirmedAt = text(value.confirmedAt) || text(data.confirmedAt);
  const createdAt = text(value.createdAt) || confirmedAt;
  return {
    snapshotId: text(value.snapshotId) || snapshotIdFor(confirmedAt, createdAt),
    target: 'financing',
    revision: typeof value.revision === 'number' && value.revision > 0 ? value.revision : 1,
    confirmedAt,
    createdAt,
    data
  };
}

function snapshotFromDataset(value: unknown): FinancingSnapshot | null {
  const data = normalizeData(value);
  if (!data || data.target !== 'financing') return null;
  const confirmedAt = text(data.confirmedAt);
  const createdAt = confirmedAt || new Date().toISOString();
  return {
    // 旧快照没有 confirmedAt 时使用稳定兼容 ID，避免每次读取都生成不同 revision 关联键。
    snapshotId: financingSnapshotId(confirmedAt, 'legacy-current'),
    target: 'financing',
    revision: 1,
    confirmedAt,
    createdAt,
    data
  };
}

function normalizeRevision(value: unknown): FinancingRevision | null {
  if (!isRecord(value)) return null;
  const state = isRecord(value.state) ? value.state : null;
  if (!state || !isRecord(state.ledgers)) return null;
  const snapshotId = text(value.snapshotId);
  if (!snapshotId) return null;
  const revision: FinancingRevision = {
    revisionId: text(value.revisionId) || `revision-${snapshotId}`,
    snapshotId,
    baseRevision: typeof value.baseRevision === 'number' ? value.baseRevision : 1,
    sourceConfirmedAt: text(value.sourceConfirmedAt),
    changedAt: text(value.changedAt),
    changedBy: text(value.changedBy) || 'local-user',
    reason: text(value.reason) || '页面人工编辑',
    state: {
      ledgers: clone(state.ledgers),
      lpr: clone(state.lpr),
      reportDraft: typeof state.reportDraft === 'string' ? state.reportDraft : ''
    }
  };
  return revision;
}

function revisionFromLegacy(value: unknown, snapshot: FinancingSnapshot): FinancingRevision | null {
  if (!isRecord(value)) return null;
  const legacy = value as LegacyOverride;
  if (!isRecord(legacy.ledgers) || !isRecord(legacy.lpr)) return null;
  const sourceConfirmedAt = text(legacy.sourceConfirmedAt);
  if (sourceConfirmedAt && snapshot.confirmedAt && sourceConfirmedAt !== snapshot.confirmedAt) return null;
  const state: FinancingRevisionState = {
    ledgers: clone(legacy.ledgers),
    lpr: clone(legacy.lpr)
  };
  return {
    revisionId: `legacy-${snapshot.snapshotId}`,
    snapshotId: snapshot.snapshotId,
    baseRevision: 1,
    sourceConfirmedAt: sourceConfirmedAt || snapshot.confirmedAt,
    changedAt: '',
    changedBy: 'legacy-local-user',
    reason: '兼容历史人工覆盖',
    state
  };
}

export function createLocalFinancingRepository(
  storage: Storage = window.localStorage
): FinancingRepository {
  function loadCurrentSnapshot(): FinancingSnapshot | null {
    const scoped = normalizeSnapshot(readJson<unknown>(FINANCING_SNAPSHOT_STORAGE_KEY, null, storage));
    if (scoped) return scoped;

    const dataset = readJson<unknown>(FINANCING_DATA_STORAGE_KEY, null, storage);
    const snapshot = snapshotFromDataset(dataset) || snapshotFromDataset(
      readJson<unknown>(LEGACY_FINANCING_DATA_STORAGE_KEY, null, storage)
    );
    return snapshot;
  }

  function saveSnapshot(data: Record<string, unknown>): FinancingSnapshot {
    const now = new Date().toISOString();
    const confirmedAt = text(data.confirmedAt) || now;
    const normalizedData = { ...clone(data), target: 'financing', confirmedAt };
    const current = loadCurrentSnapshot();
    const snapshot: FinancingSnapshot = {
      snapshotId: snapshotIdFor(confirmedAt, now),
      target: 'financing',
      revision: current?.revision ? current.revision + 1 : 1,
      confirmedAt,
      createdAt: now,
      data: normalizedData
    };
    writeJson(FINANCING_SNAPSHOT_STORAGE_KEY, snapshot, storage);
    writeJson(FINANCING_DATA_STORAGE_KEY, normalizedData, storage);
    writeJson(LEGACY_FINANCING_DATA_STORAGE_KEY, normalizedData, storage);
    return clone(snapshot);
  }

  function loadRevision(snapshotId: string): FinancingRevision | null {
    if (!snapshotId) return null;
    const revision = normalizeRevision(readJson<unknown>(FINANCING_REVISION_STORAGE_KEY, null, storage));
    if (revision && revision.snapshotId === snapshotId) return revision;
    const current = loadCurrentSnapshot();
    const legacy = readJson<unknown>(LEGACY_FINANCING_OVERRIDE_STORAGE_KEY, null, storage);
    if (current && current.snapshotId !== snapshotId) return null;
    return revisionFromLegacy(legacy, current || {
      snapshotId,
      target: 'financing',
      revision: 1,
      confirmedAt: isRecord(legacy) ? text(legacy.sourceConfirmedAt) : '',
      createdAt: '',
      data: {}
    });
  }

  function saveRevision(revision: FinancingRevision): FinancingRevision {
    writeJson(FINANCING_REVISION_STORAGE_KEY, revision, storage);
    // 保留旧键，便于已有 POC 浏览器缓存平滑升级和旧页面读取。
    writeJson(LEGACY_FINANCING_OVERRIDE_STORAGE_KEY, {
      version: 1,
      sourceConfirmedAt: revision.sourceConfirmedAt,
      ledgers: revision.state.ledgers,
      lpr: revision.state.lpr
    }, storage);
    return clone(revision);
  }

  function clearRevision(snapshotId: string): void {
    const current = loadRevision(snapshotId);
    if (current?.snapshotId === snapshotId) removeItem(FINANCING_REVISION_STORAGE_KEY, storage);
    removeItem(LEGACY_FINANCING_OVERRIDE_STORAGE_KEY, storage);
  }

  return {
    loadCurrentSnapshot,
    saveSnapshot,
    loadRevision,
    saveRevision,
    clearRevision
  };
}

export const localFinancingRepository = createLocalFinancingRepository();
