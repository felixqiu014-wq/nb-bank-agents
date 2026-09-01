import { describe, expect, it, vi } from 'vitest';
import type { ReimburseClaim, ReimburseReview } from './reimburse-types';
import type { ReimburseReviewMaterial } from './reimburse-review-workbench';

const mocks = vi.hoisted(() => ({ chatWithFastGPT: vi.fn(), loadFastGPTConfig: vi.fn() }));
vi.mock('../fastgpt/chat.service', () => ({ chatWithFastGPT: mocks.chatWithFastGPT }));
vi.mock('../fastgpt/config-loader', () => ({ loadFastGPTConfig: mocks.loadFastGPTConfig }));

import {
  buildReimburseInvoiceReviewPrompt,
  streamReimburseInvoiceReview
} from './reimburse-invoice-review';

const claim: ReimburseClaim = {
  __id: 'claim-1', claimId: 'EXP-001', person: '张三', dept: '财务部', item: '出差餐费',
  amount: 100, category: 'meal', invoices: [],
  payment: { no: 'PAY-1', date: '2026-07-01', payee: '商户', amount: 100 }
};
const material = {
  materialId: 'invoice-1', claimId: 'EXP-001', linkStatus: 'linked', kind: 'invoice', fileIndex: 0,
  fileName: '发票.pdf', uploadId: 'up-1', sourceKey: '', previewUrl: '/invoice.pdf', documentId: 'doc-1',
  imageId: '', imageUrl: '', sectionId: '', sheetName: '', rowIndex: null, cellRef: '', source: 'file',
  metadata: [{ tag: '价税合计', key: 'amount', label: '价税合计', value: '100.00', normalizedValue: '100.00', evidence: [], confidence: 0.99, status: 'auto' }]
} satisfies ReimburseReviewMaterial;
const precheck: ReimburseReview = {
  status: 'warn', matchOk: true, matchText: '金额一致', checks: [],
  validations: [{ key: 'consistency', label: '一致性校验', level: 'warn', text: '金额待核验', ref: 'R-01' }],
  action: { type: 'adjust', text: '人工确认' }, opinion: ''
};

describe('发票报销普通提示词审阅', () => {
  it('提示词包含报销人、支付、票据 Metadata 和制度预审，不包含 Section 协议', () => {
    const prompt = buildReimburseInvoiceReviewPrompt(claim, [material], precheck);
    expect(prompt).toContain('报销人：张三');
    expect(prompt).toContain('支付流水号：PAY-1');
    expect(prompt).toContain('价税合计：100.00');
    expect(prompt).toContain('[warn] 一致性校验');
    expect(prompt).not.toContain('sectionId');
    expect(prompt).not.toContain('document_metadata_collection');
  });

  it('使用 ai审阅配置流式发送普通文本', async () => {
    mocks.loadFastGPTConfig.mockReturnValue({
      baseUrl: '/api', apiKey: 'proxy', appId: '6a8b15de75358b65b86d3f7e', path: '/chat'
    });
    mocks.chatWithFastGPT.mockResolvedValue({ answer: '待核验', raw: null });
    await expect(streamReimburseInvoiceReview(claim, [material], precheck)).resolves.toBe('待核验');
    expect(mocks.chatWithFastGPT).toHaveBeenCalledWith(expect.objectContaining({
      text: expect.stringContaining('你是一个企业发票报销审核助手'),
      stream: true,
      detail: false,
      config: expect.objectContaining({ appId: '6a8b15de75358b65b86d3f7e' })
    }));
  });
});
