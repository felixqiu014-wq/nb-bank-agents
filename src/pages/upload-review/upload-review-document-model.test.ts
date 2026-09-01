import { describe, expect, it } from 'vitest';
import {
  createDocumentModel,
  extractDocumentImageUrls,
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

  it('documentId 身份稳定：fileId 优先于易变的 previewUrl（blob 地址）', () => {
    const first = createDocumentModel({
      fileId: 'fp-abc-0',
      fileName: '发票.pdf',
      rawMarkdown: '# 发票',
      previewUrl: 'blob:第一次会话'
    });
    const second = createDocumentModel({
      fileId: 'fp-abc-0',
      fileName: '发票.pdf',
      rawMarkdown: '# 发票',
      previewUrl: 'blob:第二次会话'
    });
    // 同一文件二次进入（指纹 fileId 相同、blob 地址不同）→ documentId 必须一致，
    // 否则上传页 Metadata 草稿恢复（依赖 documentIds 交集）会静默失败。
    expect(second.documentId).toBe(first.documentId);

    // 不同指纹 → 不同 documentId，不因同名文件合并。
    const other = createDocumentModel({
      fileId: 'fp-other-0',
      fileName: '发票.pdf',
      rawMarkdown: '# 发票'
    });
    expect(other.documentId).not.toBe(first.documentId);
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

  it('保存一张视图中的全部 MinIO 图片 URL，并在序列化后保留', () => {
    const markdown = [
      '# 付款凭证',
      '![付款单](https://minio.example.com/payment-01.png)',
      '![回单](https://minio.example.com/payment-02.png)',
      '![重复](https://minio.example.com/payment-01.png)'
    ].join('\\n\\n');
    expect(extractDocumentImageUrls(markdown)).toEqual([
      'https://minio.example.com/payment-01.png',
      'https://minio.example.com/payment-02.png'
    ]);
    const document = createDocumentModel({ fileName: '付款材料.docx', rawMarkdown: markdown });
    expect(document.imageUrls).toEqual([
      'https://minio.example.com/payment-01.png',
      'https://minio.example.com/payment-02.png'
    ]);
    expect(document.imageMarkers).toHaveLength(2);
    expect(document.imageMarkers.map(marker => marker.filename)).toEqual(['付款单', '回单']);
    expect(serializeDocumentForStorage(document).imageUrls).toEqual(document.imageUrls);
    expect(serializeDocumentForStorage(document).imageMarkers).toEqual(document.imageMarkers);
  });

  it('元数据证据必须命中归一化文档块，否则进入待确认状态', () => {
    const document = createDocumentModel({
      fileName: '申请材料.md',
      sourceKey: 'upload-2',
      rawMarkdown: '借款主体：甲公司。'
    });
    const blockId = document.blocks[0]?.blockId || '';

    const valid = normalizeMetadataExtractions({
      records: {
        version: 'metadata_records_v1',
        owner: { documentId: document.documentId },
        records: []
      },
      fields: [{
        key: 'borrower',
        label: '借款主体',
        value: '甲公司',
        evidence: [{ blockId, quote: '甲公司' }]
      }]
    }, [document], { fields: [{ key: 'borrower', label: '借款主体' }] });
    expect(valid.records).toMatchObject({ version: 'metadata_records_v1', records: [] });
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
