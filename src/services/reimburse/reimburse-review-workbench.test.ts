import { describe, expect, it } from 'vitest';
import type { ReimburseClaim } from './reimburse-types';
import {
  buildReimburseAuditSection,
  buildReimburseAuditSections,
  rankReimburseInvoiceCandidates
} from './reimburse-review-workbench';
import type { ReimburseReviewMaterial } from './reimburse-review-workbench';

const claim: ReimburseClaim = {
  __id: 'claim-1', claimId: 'EXP-001', person: '张三', dept: '平台部', item: '差旅餐补', amount: 138.7,
  category: 'meal', invoices: [], payment: { no: '', date: '2026-07-06', payee: '', amount: 138.7 }
};

function material(overrides: Partial<ReimburseReviewMaterial> = {}): ReimburseReviewMaterial {
  return {
    materialId: 'm-1', claimId: '', linkStatus: 'unlinked', kind: 'invoice', fileIndex: 0,
    fileName: 'invoice.pdf', uploadId: 'u-1', sourceKey: '', previewUrl: '', documentId: '', imageId: '',
    imageUrl: 'https://example.test/invoice.pdf', sectionId: '', sheetName: '', rowIndex: null, cellRef: '', source: 'file',
    metadata: [], ...overrides
  };
}

describe('报销审查工作区逻辑', () => {
  it('按明确关联、金额、日期和关键词动态排序候选发票', () => {
    const result = rankReimburseInvoiceCandidates(claim, [
      material({ materialId: 'weak', fileName: '其他.pdf' }),
      material({ materialId: 'strong', claimId: 'EXP-001', linkStatus: 'linked', fileName: '差旅餐补发票.pdf', metadata: [
        { tag: '价税合计', key: 'invoiceTotal', label: '价税合计', value: '138.70', normalizedValue: '138.70', evidence: [], confidence: 1, status: 'auto' }
      ] })
    ]);

    expect(result[0].material.materialId).toBe('strong');
    expect(result[0].reasons).toEqual(expect.arrayContaining(['报销单号明确匹配', '金额匹配']));
    expect(result[1].material.materialId).toBe('weak');
  });

  it('Section 保留用户选择的材料元数据和证据来源', () => {
    const section = buildReimburseAuditSection(claim, [material({ metadata: [
      { tag: '发票号码', key: 'invoiceNo', label: '发票号码', value: 'NO-1', normalizedValue: 'NO-1', evidence: [{ fileName: 'invoice.pdf' }], confidence: null, status: 'auto' }
    ] })]);
    expect(section.sectionId).toBe('reimburse:EXP-001');
    expect(section.text).toContain('发票号码');
    expect(section.text).toContain('NO-1');
    expect(section.text).toContain('invoice.pdf');
  });

  it('审核 Payload 展开所有已解析文字 Section，并保留文件与原始 Section 来源', () => {
    const sections = buildReimburseAuditSections(claim, [material({
      materialId: 'invoice-text-1',
      fileName: 'tims52.pdf',
      textSections: [
        { sectionId: 'page-1', title: '发票信息', text: '价税合计 52.00' },
        { sectionId: 'page-2', text: '销售方：Tims' }
      ]
    })]);
    expect(sections).toHaveLength(3);
    expect(sections[1]).toMatchObject({ sectionId: 'material:invoice-text-1:page-1' });
    expect(sections[1].text).toContain('来源材料：tims52.pdf');
    expect(sections[1].text).toContain('价税合计 52.00');
    expect(sections[2].sectionId).toBe('material:invoice-text-1:page-2');
  });
});
