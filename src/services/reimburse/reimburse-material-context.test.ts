import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ReimburseReviewMaterial } from './reimburse-review-workbench';

const mocks = vi.hoisted(() => ({
  parseUploadedDocuments: vi.fn(),
  resolveDocumentParseConfig: vi.fn(),
  extractDocumentMetadata: vi.fn(),
  uploadChatFile: vi.fn()
}));

vi.mock('../fastgpt/document-parse.service', () => ({
  parseUploadedDocuments: mocks.parseUploadedDocuments,
  resolveDocumentParseConfig: mocks.resolveDocumentParseConfig
}));
vi.mock('../fastgpt/document-metadata.service', () => ({
  extractDocumentMetadata: mocks.extractDocumentMetadata
}));
vi.mock('../fastgpt/file-upload', () => ({ uploadChatFile: mocks.uploadChatFile }));

import {
  ensureReimburseMaterialContexts,
  materialHasAuditContext
} from './reimburse-material-context';

function material(id: string, overrides: Partial<ReimburseReviewMaterial> = {}): ReimburseReviewMaterial {
  return {
    materialId: id,
    claimId: 'EXP-001',
    linkStatus: 'linked',
    kind: 'invoice',
    fileIndex: 0,
    fileName: `${id}.pdf`,
    uploadId: id,
    sourceKey: '',
    previewUrl: `/files/${id}.pdf`,
    documentId: '',
    imageId: '',
    imageUrl: '',
    sectionId: '',
    sheetName: '',
    rowIndex: null,
    cellRef: '',
    source: 'file',
    metadata: [],
    textSections: [],
    ...overrides
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.resolveDocumentParseConfig.mockReturnValue({
    baseUrl: 'https://fastgpt.test', apiKey: 'proxy', appId: 'parse-app', chatId: 'chat-1'
  });
  mocks.uploadChatFile.mockResolvedValue({
    type: 'file_url', name: 'missing.pdf', url: 'https://fastgpt.test/missing.pdf', key: 'key-1', size: 10
  });
  mocks.extractDocumentMetadata.mockImplementation(async (options: { sections?: Array<{ sectionId: string }> }) => ({
    templateType: 'document_metadata_collection',
    schemaVersion: '1.0',
    documentId: 'metadata-1',
    results: (options.sections || []).map(section => ({
      sectionId: section.sectionId,
      annotations: [{
        tag: '价税合计', values: ['38.80'], confidence: 0.98, reason: '', requiresReview: false,
        evidence: { quote: '价税合计 38.80 元' }
      }]
    }))
  }));
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(new Blob(['pdf'], { type: 'application/pdf' }), { status: 200 })));
});

describe('报销审核材料上下文', () => {
  it('已有上传页 metadata 时直接复用，不重跑文档解析', async () => {
    const source = material('with-metadata', {
      metadata: [{
        tag: '金额', key: 'amount', label: '价税合计', value: '38.80', normalizedValue: '38.80',
        evidence: [], confidence: 0.99, status: 'confirmed'
      }]
    });
    expect(materialHasAuditContext(source)).toBe(true);
    await expect(ensureReimburseMaterialContexts([source])).resolves.toEqual([source]);
    expect(mocks.uploadChatFile).not.toHaveBeenCalled();
    expect(mocks.parseUploadedDocuments).not.toHaveBeenCalled();
    expect(mocks.extractDocumentMetadata).not.toHaveBeenCalled();
  });

  it('已有原文 Section 但 Metadata 缺失时只补做 Metadata 提取', async () => {
    const source = material('with-sections', {
      textSections: [{ sectionId: 'invoice-section-1', text: '价税合计 47.90 元' }]
    });
    const result = await ensureReimburseMaterialContexts([source]);
    expect(mocks.uploadChatFile).not.toHaveBeenCalled();
    expect(mocks.parseUploadedDocuments).not.toHaveBeenCalled();
    expect(mocks.extractDocumentMetadata).toHaveBeenCalledTimes(1);
    expect(result[0].metadata?.[0]?.value).toBe('38.80');
  });

  it('Metadata 和原文都缺失时上传文件、批量解析并恢复中间态', async () => {
    const source = material('missing');
    mocks.parseUploadedDocuments.mockResolvedValue({
      answer: '',
      sections: [{ uploadId: 'missing', fileName: 'missing.pdf', markdown: '# 发票信息\n\n价税合计 38.80 元' }]
    });
    const result = await ensureReimburseMaterialContexts([source]);
    expect(mocks.uploadChatFile).toHaveBeenCalledTimes(1);
    expect(mocks.parseUploadedDocuments).toHaveBeenCalledTimes(1);
    expect(result[0].textSections?.length).toBeGreaterThan(0);
    expect(result[0].textSections?.map(section => section.text).join('\n')).toContain('38.80');
    expect(result[0].metadata?.[0]?.value).toBe('38.80');
    expect(mocks.extractDocumentMetadata).toHaveBeenCalledTimes(1);
    expect(materialHasAuditContext(result[0])).toBe(true);
  });

  it('解析后仍没有可用 Section 时 fail-closed，不继续生成辅助意见', async () => {
    const source = material('unresolved');
    mocks.parseUploadedDocuments.mockResolvedValue({ answer: '', sections: [] });
    await expect(ensureReimburseMaterialContexts([source])).rejects.toThrow('未返回可用原文');
  });
});
