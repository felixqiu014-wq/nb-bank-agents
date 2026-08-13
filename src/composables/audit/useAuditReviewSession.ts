// 申请辅助审核会话：集中管理材料、结论、确认门禁和恢复快照。

import { ref, type Ref } from 'vue';
import {
  confirmAuditReview,
  type AuditReviewConfirmation,
  type AuditReviewDraftInput
} from '../../services/audit/audit-review-session';
import { auditReviewSessionStore } from '../../services/audit/audit-review-session-store';
import type { AuditConclusion, AuditSceneKey } from '../../services/audit/audit-data';

export interface AuditReviewSessionOptions {
  scene: Ref<AuditSceneKey>;
  toast: (message: string) => void;
}

export interface AuditReviewSessionController {
  confirmed: Ref<boolean>;
  confirmation: Ref<AuditReviewConfirmation | null>;
  invalidate: () => void;
  confirm: (input: Omit<AuditReviewDraftInput, 'scene'>) => AuditReviewConfirmation;
  restore: (documentId: string, fileName: string, showToast?: boolean) => boolean;
  clear: () => void;
}

export function useAuditReviewSession({
  scene,
  toast
}: AuditReviewSessionOptions): AuditReviewSessionController {
  const confirmed = ref(false);
  const confirmation = ref<AuditReviewConfirmation | null>(null);

  function invalidate(): void {
    confirmed.value = false;
    confirmation.value = null;
  }

  function confirm(input: Omit<AuditReviewDraftInput, 'scene'>): AuditReviewConfirmation {
    const next = confirmAuditReview({ ...input, scene: scene.value });
    auditReviewSessionStore.save(next);
    confirmation.value = next;
    confirmed.value = true;
    return next;
  }

  function restore(documentId: string, fileName: string, showToast = false): boolean {
    const saved = auditReviewSessionStore.load(scene.value);
    if (!saved || !saved.reportHtml) return false;
    if (saved.documentId !== documentId || saved.fileName !== fileName) return false;
    // 存储层已经完成 unknown → domain normalize；恢复时显式组装普通对象，
    // 不让潜在的 Vue Proxy 进入 structuredClone。
    confirmation.value = {
      scene: saved.scene,
      documentId: saved.documentId,
      fileName: saved.fileName,
      conclusions: saved.conclusions.map(conclusion => ({ ...conclusion })),
      overall: saved.overall,
      reportHtml: saved.reportHtml || '',
      confirmedAt: saved.confirmedAt
    };
    confirmed.value = true;
    if (showToast) toast('已恢复当前场景上次确认的审核结果；如需查看原文，请重新上传材料');
    return true;
  }

  function clear(): void {
    auditReviewSessionStore.clear(scene.value);
    invalidate();
  }

  return {
    confirmed,
    confirmation,
    invalidate,
    confirm,
    restore,
    clear
  };
}

export function cloneAuditConclusions(conclusions: AuditConclusion[]): AuditConclusion[] {
  return conclusions.map(conclusion => ({ ...conclusion }));
}
