// 申请辅助审核领域会话：区分 AI 草案、人工修订和最终确认，避免未确认结果直接进入导出。

import type { AuditConclusion } from './audit-data';

export interface AuditReviewDraftInput {
  scene: string;
  documentId: string;
  fileName: string;
  documentReady: boolean;
  conclusions: AuditConclusion[];
  overall: string;
  /** 由已确认数据生成的安全报告 HTML，用于刷新后导出；不保存原始 File。 */
  reportHtml?: string;
}

export interface AuditReviewConfirmation {
  scene: string;
  documentId: string;
  fileName: string;
  conclusions: AuditConclusion[];
  overall: string;
  reportHtml?: string;
  confirmedAt: string;
}

export interface AuditReviewValidation {
  ok: boolean;
  message: string;
}

export function validateAuditReviewDraft(input: AuditReviewDraftInput): AuditReviewValidation {
  if (!input.documentReady) return { ok: false, message: '请先完成材料解析，确认文档 Section 已就绪' };
  if (!input.conclusions.length) return { ok: false, message: '请先完成 AI 审批或添加人工批注，再确认审核结论' };
  const overall = String(input.overall || '').trim();
  if (!overall || overall === '待上传材料并完成 AI 审批后生成总体意见。') {
    return { ok: false, message: '总体审批意见不能为空' };
  }
  return { ok: true, message: '审核结论可以确认' };
}

/** 生成不可被后续 AI 流式回调修改的确认快照。 */
export function confirmAuditReview(
  input: AuditReviewDraftInput,
  confirmedAt = new Date().toISOString()
): AuditReviewConfirmation {
  const validation = validateAuditReviewDraft(input);
  if (!validation.ok) throw new Error(validation.message);
  // Vue 页面传入的 conclusions 可能是 Proxy，先展开为普通对象再做快照，避免 structuredClone 直接克隆 Proxy 失败。
  const conclusions = input.conclusions.map(conclusion => ({ ...conclusion }));
  return structuredClone({
    scene: input.scene,
    documentId: input.documentId,
    fileName: input.fileName,
    conclusions,
    overall: String(input.overall).trim(),
    reportHtml: typeof input.reportHtml === 'string' ? input.reportHtml : '',
    confirmedAt
  });
}
