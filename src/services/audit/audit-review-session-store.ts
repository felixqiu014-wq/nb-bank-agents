// 申请辅助审核本地会话：仅保存用户明确确认过的审核快照，不保存原始 File 或文档正文。

import type { AuditConclusion } from './audit-data';
import type { AuditReviewConfirmation } from './audit-review-session';

export const AUDIT_REVIEW_SESSION_STORAGE_KEY = 'bon_audit_review_confirmation_v1';

export interface AuditReviewSessionStore {
  load(scene: string): AuditReviewConfirmation | null;
  save(value: AuditReviewConfirmation): void;
  clear(scene?: string): void;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function text(value: unknown): string {
  return String(value ?? '').trim();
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
  function read(): AuditReviewConfirmation[] {
    try {
      const raw = storage.getItem(AUDIT_REVIEW_SESSION_STORAGE_KEY);
      const value: unknown = raw ? JSON.parse(raw) : [];
      return Array.isArray(value)
        ? value.map(normalizeConfirmation).filter((item): item is AuditReviewConfirmation => Boolean(item))
        : [];
    } catch {
      return [];
    }
  }

  function write(values: AuditReviewConfirmation[]): void {
    try {
      storage.setItem(AUDIT_REVIEW_SESSION_STORAGE_KEY, JSON.stringify(values));
    } catch {
      // 存储不可用时保留内存流程，不阻断当前审核。
    }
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
      try { storage.removeItem(AUDIT_REVIEW_SESSION_STORAGE_KEY); } catch { /* 忽略不可用存储 */ }
      return;
    }
    write(read().filter(item => item.scene !== text(scene)));
  }

  return { load, save, clear };
}

export const auditReviewSessionStore = createAuditReviewSessionStore();
