// 上传审阅确认数据 Store：统一 localStorage key 和数据协议。

import { readJson, removeItem, writeJson } from '../../utils/storage';
import {
  readTaskStore,
  registerTaskInstance,
  saveTaskStore,
  TARGET_TO_AGENT
} from '../tasks/task-store';
import type {
  ReviewDataset,
  ReviewDatasetCounts,
  ReviewDocument,
  ReviewExtraction,
  ReviewTable,
  ReviewTarget
} from '../../types/review-dataset';

export const REVIEW_CONFIRMED_DATA_KEY = 'bon_review_confirmed_dataset_v1';
export const REVIEW_CONFIRMED_DATA_KEY_PREFIX = 'bon_review_confirmed_dataset_v2_';

export function reviewDatasetKey(target: ReviewTarget): string {
  return `${REVIEW_CONFIRMED_DATA_KEY_PREFIX}${target}`;
}

export function loadReviewDataset(target = ''): ReviewDataset | null {
  if (!target) return readStoredDataset(REVIEW_CONFIRMED_DATA_KEY);

  const scoped = readStoredDataset(reviewDatasetKey(target));
  if (scoped?.target === target) return scoped;

  const legacy = readStoredDataset(REVIEW_CONFIRMED_DATA_KEY);
  if (legacy?.target !== target) return null;
  writeJson(reviewDatasetKey(target), legacy);
  return legacy;
}

export function saveReviewDataset(data: unknown): ReviewDataset {
  const normalized = normalizeReviewDataset(data);
  writeJson(reviewDatasetKey(normalized.target), normalized);
  // 兼容旧页面：该键只代表最近一次确认，不再用于跨 Agent 路由判断。
  writeJson(REVIEW_CONFIRMED_DATA_KEY, normalized);
  // 确认数据落库即注册任务实例（与 v2 缓存层行为一致）：upload → review。
  const agentKey = TARGET_TO_AGENT[normalized.target];
  if (agentKey) {
    saveTaskStore(registerTaskInstance(readTaskStore(), agentKey, normalized.confirmedAt));
  }
  return normalized;
}

export function clearReviewDataset(target = ''): void {
  if (!target) {
    removeItem(REVIEW_CONFIRMED_DATA_KEY);
    return;
  }

  removeItem(reviewDatasetKey(target));
  const legacy = readStoredDataset(REVIEW_CONFIRMED_DATA_KEY);
  if (legacy?.target === target) removeItem(REVIEW_CONFIRMED_DATA_KEY);
}

export function hasReviewDatasetFor(target: ReviewTarget): boolean {
  return Boolean(loadReviewDataset(target));
}

export function normalizeReviewDataset(data: unknown = {}): ReviewDataset {
  const source = asRecord(data);
  const tables = Array.isArray(source.tables) ? source.tables.map(normalizeReviewTable) : [];
  const documents = Array.isArray(source.documents) ? source.documents.map(normalizeReviewDocument) : [];
  const extractions = normalizeReviewExtractions(source.extractions);

  return {
    ...source,
    version: typeof source.version === 'number' ? source.version : 1,
    metadataVersion: typeof source.metadataVersion === 'string' ? source.metadataVersion : 'legacy',
    target: typeof source.target === 'string' && source.target ? source.target : 'forecast',
    confirmedAt: typeof source.confirmedAt === 'string' && source.confirmedAt
      ? source.confirmedAt
      : new Date().toISOString(),
    files: Array.isArray(source.files) ? source.files : [],
    tables,
    documents,
    extractions
  };
}

export function countReviewDatasetRecords(
  data: ReviewDataset | null = loadReviewDataset()
): ReviewDatasetCounts {
  if (!data) return { tableCount: 0, recordCount: 0, documentCount: 0, extractionCount: 0 };

  const tableCount = data.tables.length;
  const recordCount = data.tables.reduce((sum, table) => sum + table.records.length, 0);
  const documentCount = data.documents.length;
  const extractionCount = data.extractions.fields.length;
  return { tableCount, recordCount, documentCount, extractionCount };
}

function readStoredDataset(key: string): ReviewDataset | null {
  const raw: unknown = readJson<unknown>(key, null);
  if (!isRecord(raw)) return null;
  return normalizeReviewDataset(raw);
}

function normalizeReviewTable(value: unknown): ReviewTable {
  const source = asRecord(value);
  const records = Array.isArray(source.records)
    ? source.records.filter(isRecord)
    : [];
  return { ...source, records };
}

function normalizeReviewDocument(value: unknown): ReviewDocument {
  const source = asRecord(value);
  return {
    ...source,
    documentId: typeof source.documentId === 'string' ? source.documentId : '',
    fileName: typeof source.fileName === 'string' ? source.fileName : ''
  };
}

function normalizeReviewExtractions(value: unknown): ReviewExtraction {
  const source = asRecord(value);
  return {
    ...source,
    schemaVersion: typeof source.schemaVersion === 'string'
      ? source.schemaVersion
      : 'document_metadata_v1',
    fields: Array.isArray(source.fields) ? source.fields : [],
    errors: Array.isArray(source.errors) ? source.errors : []
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function asRecord(value: unknown): Record<string, unknown> {
  return isRecord(value) ? value : {};
}
