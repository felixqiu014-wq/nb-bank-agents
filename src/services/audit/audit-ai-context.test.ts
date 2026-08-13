import { describe, expect, it } from 'vitest';
import { buildAuditAiContext } from './audit-ai-context';

describe('申请辅助审核 AI 上下文', () => {
  it('只生成可传给模型的审核摘要，不包含原始 File 或页面对象', () => {
    const context = buildAuditAiContext({
      scene: 'open',
      step: 1,
      fileNames: ['申请材料.docx'],
      documentReady: true,
      conclusions: [{
        type: '主体识别',
        status: 'warn',
        desc: '借款主体需要人工确认',
        manual: false
      }]
    });

    expect(context).toEqual({
      source: 'audit-dashboard',
      scene: 'open',
      step: 1,
      documentReady: true,
      confirmed: false,
      materialCount: 1,
      fileNames: ['申请材料.docx'],
      conclusionCount: 1,
      conclusions: [{
        type: '主体识别',
        status: 'warn',
        desc: '借款主体需要人工确认',
        manual: false
      }]
    });
    expect(context).not.toHaveProperty('files');
    expect(JSON.stringify(context)).not.toContain('File');
  });

  it('没有材料时明确传递空态，不能生成假审核结论', () => {
    const context = buildAuditAiContext({ scene: 'account', step: 0 });

    expect(context).toMatchObject({
      scene: 'account',
      documentReady: false,
      materialCount: 0,
      conclusionCount: 0,
      fileNames: [],
      conclusions: []
    });
  });
});
