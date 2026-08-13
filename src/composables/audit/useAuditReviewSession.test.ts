import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ref } from 'vue';
import { useAuditReviewSession } from './useAuditReviewSession';

describe('useAuditReviewSession', () => {
  beforeEach(() => localStorage.clear());

  function createDraft() {
    return {
      documentId: 'doc-1',
      fileName: '申请材料.docx',
      documentReady: true,
      conclusions: [{
        id: 'cc-1',
        type: '材料完整性',
        desc: '材料已提交',
        status: 'pass' as const,
        ref: '制度第五条',
        quote: '材料',
        manual: false
      }],
      overall: '建议批准',
      reportHtml: '<h1>报告</h1>'
    };
  }

  it('确认结果写入会话存储，并且人工失效后可以按文档匹配恢复', () => {
    const toast = vi.fn();
    const controller = useAuditReviewSession({ scene: ref<'open'>('open'), toast });
    const saved = controller.confirm(createDraft());
    expect(saved.documentId).toBe('doc-1');
    expect(controller.confirmed.value).toBe(true);

    controller.invalidate();
    expect(controller.confirmed.value).toBe(false);
    expect(controller.restore('doc-1', '申请材料.docx', true)).toBe(true);
    expect(controller.confirmed.value).toBe(true);
    expect(toast).toHaveBeenCalledWith(expect.stringContaining('已恢复'));
  });

  it('文档不匹配时不会恢复旧确认结果', () => {
    const controller = useAuditReviewSession({ scene: ref<'open'>('open'), toast: vi.fn() });
    controller.confirm(createDraft());
    controller.invalidate();
    expect(controller.restore('other-doc', '申请材料.docx')).toBe(false);
    expect(controller.confirmed.value).toBe(false);
  });
});
