// 申请辅助审核本地会话：仅保存用户明确确认过的审核快照，不保存原始 File 或文档正文。

import type { AuditConclusion } from './audit-data';
import type { AuditReviewConfirmation } from './audit-review-session';
import { clearReviewDataset, loadReviewDataset, saveReviewDataset } from '../storage/review-dataset-store';
import { isRecord, text } from '../../utils/coerce';

/** 审核确认结果作为 audit 确认数据集的扩展字段保存，禁止另起业务存储 key。 */
const AUDIT_CONFIRMATIONS_FIELD = 'auditConfirmations';

export interface AuditReviewSessionStore {
  load(scene: string): AuditReviewConfirmation | null;
  save(value: AuditReviewConfirmation): void;
  clear(scene?: string): void;
}

function explanationText(value: unknown): string {
  return text(value).replace(/^审核说明\s*[：:]\s*/, '').trim();
}

function normalizeConclusion(value: unknown): AuditConclusion | null {
  if (!isRecord(value)) return null;
  const status = value.status === 'pass' || value.status === 'warn' || value.status === 'fail'
    ? value.status
    : null;
  if (!status || !text(value.id) || !text(value.type)) return null;
  const legacyRef = text(value.ref);
  const legacyExplanation = /^审核说明\s*[：:]/.test(legacyRef) ? explanationText(legacyRef) : '';
  return {
    id: text(value.id),
    type: text(value.type),
    desc: text(value.desc),
    explanation: explanationText(value.explanation) || legacyExplanation,
    status,
    ref: legacyRef,
    quote: text(value.quote),
    manual: Boolean(value.manual)
  };
}

function normalizeConfirmation(value: unknown): AuditReviewConfirmation | null {
  if (!isRecord(value)) return null;
  const conclusions = Array.isArray(value.conclusions)
    ? value.conclusions.map(normalizeConclusion).filter((item): item is AuditConclusion => Boolean(item))
    : [];
  if (!text(value.scene) || !text(value.documentId) || !text(value.fileName)
    || !text(value.overall) || !text(value.confirmedAt) || !conclusions.length) return null;
  return {
    scene: text(value.scene),
    documentId: text(value.documentId),
    fileName: text(value.fileName),
    conclusions,
    overall: text(value.overall),
    reportHtml: typeof value.reportHtml === 'string' ? value.reportHtml : '',
    confirmedAt: text(value.confirmedAt)
  };
}

export function createAuditReviewSessionStore(
  storage: Storage = window.localStorage
): AuditReviewSessionStore {
  // 保留 storage 参数兼容旧调用方；业务数据实际统一由 review-dataset-store 管理。
  void storage;

  function read(): AuditReviewConfirmation[] {
    const dataset = loadReviewDataset('audit');
    const value = dataset?.[AUDIT_CONFIRMATIONS_FIELD];
    return Array.isArray(value)
      ? value.map(normalizeConfirmation).filter((item): item is AuditReviewConfirmation => Boolean(item))
      : [];
  }

  function write(values: AuditReviewConfirmation[]): void {
    const current = loadReviewDataset('audit') || {
      version: 3,
      metadataVersion: 'audit-review-v1',
      target: 'audit',
      confirmedAt: new Date().toISOString(),
      files: [],
      tables: [],
      documents: [],
      extractions: { schemaVersion: 'document_metadata_v1', fields: [], errors: [] }
    };
    saveReviewDataset({
      ...current,
      target: 'audit',
      auditConfirmations: values
    });
  }

  function load(scene: string): AuditReviewConfirmation | null {
    return read().find(item => item.scene === text(scene)) || null;
  }

  function save(value: AuditReviewConfirmation): void {
    const next = read().filter(item => item.scene !== value.scene);
    next.push(structuredClone(value));
    write(next);
  }

  function clear(scene?: string): void {
    if (!scene) {
      clearReviewDataset('audit');
      return;
    }
    write(read().filter(item => item.scene !== text(scene)));
  }

  return { load, save, clear };
}

export const auditReviewSessionStore = createAuditReviewSessionStore();
