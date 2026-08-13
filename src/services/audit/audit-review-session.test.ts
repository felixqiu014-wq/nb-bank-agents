import { describe, expect, it } from 'vitest';
import {
  confirmAuditReview,
  validateAuditReviewDraft
} from './audit-review-session';

const conclusion = {
  id: 'cc-1',
  type: '主体识别',
  desc: '借款主体需要人工确认',
  status: 'warn' as const,
  ref: '审核说明',
  quote: '甲公司',
  manual: false as const
};

describe('申请辅助审核确认会话', () => {
  it('没有文档、结论或总体意见时禁止进入导出', () => {
    expect(validateAuditReviewDraft({
      scene: 'open', documentId: '', fileName: '', documentReady: false, conclusions: [], overall: ''
    })).toEqual({ ok: false, message: '请先完成材料解析，确认文档 Section 已就绪' });
    expect(validateAuditReviewDraft({
      scene: 'open', documentId: 'doc-1', fileName: '申请.docx', documentReady: true, conclusions: [], overall: '总体意见'
    })).toEqual({ ok: false, message: '请先完成 AI 审批或添加人工批注，再确认审核结论' });
    expect(validateAuditReviewDraft({
      scene: 'open', documentId: 'doc-1', fileName: '申请.docx', documentReady: true, conclusions: [conclusion], overall: ''
    })).toEqual({ ok: false, message: '总体审批意见不能为空' });
  });

  it('确认会生成独立快照，后续草稿修改不会反向修改已确认结果', () => {
    const input = {
      scene: 'open',
      documentId: 'doc-1',
      fileName: '申请.docx',
      documentReady: true,
      conclusions: [conclusion],
      overall: '请补充盖章材料'
    };
    const confirmed = confirmAuditReview(input, '2026-08-10T00:00:00.000Z');
    input.conclusions[0].desc = '后续草稿修改';
    input.overall = '后续草稿意见';

    expect(confirmed).toMatchObject({
      scene: 'open',
      documentId: 'doc-1',
      fileName: '申请.docx',
      overall: '请补充盖章材料',
      confirmedAt: '2026-08-10T00:00:00.000Z'
    });
    expect(confirmed.conclusions[0].desc).toBe('借款主体需要人工确认');
  });
});
