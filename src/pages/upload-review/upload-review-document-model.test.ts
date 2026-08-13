import { describe, expect, it } from 'vitest';
import {
  createDocumentModel,
  extractWorkflowDocumentPayloads,
  normalizeMetadataExtractions,
  rebuildDocumentModel,
  serializeDocumentForStorage
} from './upload-review-document-model';

describe('upload-review-document-model', () => {
  it('在 unknown Workflow 结果中提取结构化文档正文，并去重', () => {
    const circular: Record<string, unknown> = {
      data: JSON.stringify({
        fileName: '申请材料.docx',
        sourceKey: 'upload-1',
        markdown: '# 基本信息\\n借款主体：甲公司。'
      })
    };
    circular.self = circular;

    const payloads = extractWorkflowDocumentPayloads(circular);

    expect(payloads).toEqual([{
      fileName: '申请材料.docx',
      previewUrl: '',
      sourceKey: 'upload-1',
      markdown: '# 基本信息\n借款主体：甲公司。'
    }]);
    expect(extractWorkflowDocumentPayloads(null)).toEqual([]);
    expect(extractWorkflowDocumentPayloads(42)).toEqual([]);
  });

  it('文档模型使用稳定 block/section/chunk 标识，并支持人工编辑后重建', () => {
    const document = createDocumentModel({
      fileName: '申请材料.md',
      sourceKey: 'upload-1',
      rawMarkdown: '# 基本信息\n借款主体：甲公司。\n\n| 字段 | 值 |\n| --- | --- |\n| 金额 | 1000 万元 |'
    });
    const paragraph = document.blocks.find(block => block.type === 'paragraph');

    expect(document.documentId).toMatch(/^doc-/);
    expect(document.blocks.every(block => block.blockId && block.sectionId)).toBe(true);
    expect(document.sections.length).toBeGreaterThan(1);
    expect(document.chunks.length).toBeGreaterThan(0);
    expect(paragraph?.text).toContain('甲公司');

    const rebuilt = rebuildDocumentModel(document, document.blocks.map(block => (
      block.type === 'paragraph' ? { ...block, text: '借款主体：乙公司。' } : block
    )));
    expect(rebuilt.rawMarkdown).toContain('乙公司');
    expect(serializeDocumentForStorage(rebuilt).rawMarkdown).toContain('乙公司');
  });

  it('元数据证据必须命中归一化文档块，否则进入待确认状态', () => {
    const document = createDocumentModel({
      fileName: '申请材料.md',
      sourceKey: 'upload-2',
      rawMarkdown: '借款主体：甲公司。'
    });
    const blockId = document.blocks[0]?.blockId || '';

    const valid = normalizeMetadataExtractions({
      fields: [{
        key: 'borrower',
        label: '借款主体',
        value: '甲公司',
        evidence: [{ blockId, quote: '甲公司' }]
      }]
    }, [document], { fields: [{ key: 'borrower', label: '借款主体' }] });
    expect(valid.fields[0]?.status).toBe('auto');
    expect(valid.fields[0]?.evidence[0]?.valid).toBe(true);
    expect(valid.errors).toEqual([]);

    const invalid = normalizeMetadataExtractions({
      fields: [{
        key: 'borrower',
        value: '乙公司',
        evidence: [{ blockId, quote: '不存在的原文' }]
      }]
    }, [document], { fields: [{ key: 'borrower', label: '借款主体' }] });
    expect(invalid.fields[0]?.status).toBe('needs_review');
    expect(invalid.fields[0]?.evidence[0]?.valid).toBe(false);
    expect(invalid.errors).toContain('borrower缺少有效原文证据');
  });
});
