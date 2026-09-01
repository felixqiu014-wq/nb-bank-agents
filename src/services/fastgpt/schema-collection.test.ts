// 统一 AI Schema 解码/归一 Helper 测试：页面（field_mapping_collection）与机器人
// （document_metadata_collection）共用同一套外壳查找、候选提取与归一化约定。
//
// 覆盖：
// - findFieldMappingCollection / findDocumentMetadataCollection：嵌套包装（result/schema/cybchsQC）、
//   字符串 JSON、单 Section 外壳解码；
// - normalizeFieldMappingSchema：columns/reviewFields 归一；
// - normalizeDocumentMetadataCollection：按单 Section sectionId 渐进归一，不做全局聚合；
// - findCollectionsFromText：流式累积文本多候选提取 + 去重。

import { describe, expect, it } from 'vitest';
import {
  findCollectionsFromText,
  findDocumentMetadataCollection,
  findFieldExtractionCollection,
  findFieldMappingCollection,
  normalizeDocumentMetadataCollection,
  normalizeFieldExtractionCollection,
  normalizeFieldMappingSchema
} from './schema-collection';

describe('schema-collection 统一解码', () => {
  it('findFieldMappingCollection 从 result/schema 嵌套包装解码', () => {
    const fromResult = findFieldMappingCollection({
      result: {
        templateType: 'field_mapping_collection',
        schemaVersion: '1.1',
        columns: [{ columnIndex: 0, tag: '贷款银行', confidence: 0.9 }]
      }
    });
    expect(fromResult?.templateType).toBe('field_mapping_collection');
    expect(fromResult?.columns).toHaveLength(1);

    const fromSchema = findFieldMappingCollection({
      schema: {
        templateType: 'field_mapping_collection',
        columns: [{ columnIndex: 1, tag: '利率' }],
        reviewFields: [{ columnIndex: 1, reason: '请确认' }]
      }
    });
    expect(fromSchema?.templateType).toBe('field_mapping_collection');
    expect(fromSchema?.reviewFields).toHaveLength(1);
  });

  it('findFieldMappingCollection 从 cybchsQC 双协议 wrapper 解码', () => {
    const found = findFieldMappingCollection({
      type: 'field_annotation',
      cybchsQC: {
        templateType: 'field_mapping_collection',
        columns: [{ columnIndex: 0, tag: '到期日' }]
      }
    });
    expect(found?.templateType).toBe('field_mapping_collection');
  });

  it('findFieldMappingCollection 从字符串 JSON 与 Markdown 代码块解码', () => {
    const raw = JSON.stringify({
      templateType: 'field_mapping_collection',
      columns: [{ columnIndex: 0, tag: '贷款银行' }]
    });
    expect(findFieldMappingCollection(raw)?.templateType).toBe('field_mapping_collection');
    expect(
      findFieldMappingCollection(`前置说明\\n\\n\`\`\`json\\n${raw}\\n\`\`\`\\n后续说明`)?.templateType
    ).toBe('field_mapping_collection');
  });

  it('findDocumentMetadataCollection 从单 Section 外壳解码并包装为 collection', () => {
    const found = findDocumentMetadataCollection({
      sectionId: 'basic-info',
      annotations: [{ tag: '借款主体', values: ['甲公司'] }]
    });
    expect(found?.templateType).toBe('document_metadata_collection');
    expect(found?.results).toEqual([{
      sectionId: 'basic-info',
      annotations: [{ tag: '借款主体', values: ['甲公司'] }]
    }]);
  });

  it('findDocumentMetadataCollection 从 result 包装与完整外壳解码', () => {
    const fromResult = findDocumentMetadataCollection({
      result: {
        templateType: 'document_metadata_collection',
        results: [{ sectionId: 's1', annotations: [] }]
      }
    });
    expect(fromResult?.results?.[0]?.sectionId).toBe('s1');

    const full = findDocumentMetadataCollection({
      templateType: 'document_metadata_collection',
      documentId: 'doc-1',
      results: [{ sectionId: 's2', annotations: [] }]
    });
    expect(full?.documentId).toBe('doc-1');
  });

  it('findCollectionsFromText 从累积文本提取多个外壳并按签名去重', () => {
    const first = JSON.stringify({
      templateType: 'document_metadata_collection',
      results: [{ sectionId: 'basic-info', annotations: [{ tag: '借款主体', values: ['甲公司'] }] }]
    });
    const second = JSON.stringify({
      templateType: 'document_metadata_collection',
      results: [{ sectionId: 'guarantee', annotations: [{ tag: '担保方式', values: ['信用担保'] }] }]
    });
    // 模拟真实 Workflow：同一 section 重复输出 + 下一 section 渐进输出。
    const collections = findCollectionsFromText(
      `前缀说明 ${first}${first}${second} 后缀说明`,
      'document_metadata_collection',
      { wrapSingleSection: true }
    );
    expect(collections).toHaveLength(2);
    const sectionIds = collections
      .map(collection => (collection.results as Array<{ sectionId: string }>)[0]?.sectionId)
      .sort();
    expect(sectionIds).toEqual(['basic-info', 'guarantee']);
  });
});

describe('schema-collection 归一化', () => {
  it('解码并归一图片 Workflow 的 key/value 字段为前端 tag/values', () => {
    const found = findFieldExtractionCollection({
      result: {
        templateType: 'field_extraction_collection',
        source: { sourceKind: 'image', sourceId: 'img-1' },
        fields: [{ key: '开户银行', value: '某银行', confidence: 0.96 }]
      }
    });
    const normalized = normalizeFieldExtractionCollection(found);
    expect(normalized?.fields).toEqual([expect.objectContaining({
      tag: '开户银行',
      values: ['某银行'],
      confidence: 0.96,
      requiresReview: false
    })]);
    expect(normalized?.records?.records).toHaveLength(1);
    expect(normalized?.records?.records[0]).toMatchObject({
      recordId: 'image:img-1',
      recordType: 'image'
    });
    expect(normalized?.records?.records[0]?.fields[0]?.values).toEqual([
      expect.objectContaining({ value: '某银行', occurrence: 0 })
    ]);
  });

  it('图片字段按 imageId 分成多条记录，并保留同一 key 的多个值', () => {
    const normalized = normalizeFieldExtractionCollection({
      templateType: 'field_extraction_collection',
      source: { sourceKind: 'image', sourceId: 'doc-1', fileName: '发票合集.pdf' },
      fields: [
        { fieldId: 'f-1', key: '金额', value: '38.80', imageRef: { imageId: 'img-1', filename: '发票1.png' } },
        { fieldId: 'f-2', key: '金额', value: '47.90', imageRef: { imageId: 'img-2', filename: '发票2.png' } },
        { fieldId: 'f-3', key: '项目', values: ['餐饮', '配送'], imageRef: { imageId: 'img-1', filename: '发票1.png' } }
      ]
    });
    expect(normalized?.records?.records.map(record => record.recordId)).toEqual(['image:img-1', 'image:img-2']);
    expect(normalized?.records?.records[0]?.fields).toEqual(expect.arrayContaining([
      expect.objectContaining({
        key: '金额',
        values: [expect.objectContaining({ value: '38.80' })]
      }),
      expect.objectContaining({
        key: '项目',
        values: [
          expect.objectContaining({ value: '餐饮', occurrence: 0 }),
          expect.objectContaining({ value: '配送', occurrence: 1 })
        ]
      })
    ]));
  });

  it('normalizeFieldMappingSchema 归一 columns/reviewFields（columnIndex 数字化并过滤非法项）', () => {
    const normalized = normalizeFieldMappingSchema({
      templateType: 'field_mapping_collection',
      columns: [{ columnIndex: 0, tag: '贷款银行' }, 'not-a-column'],
      reviewFields: [
        { columnIndex: '1', reason: '低置信' },
        { columnIndex: 'x', reason: '非法索引' },
        { columnIndex: 2, reason: '待确认' }
      ]
    });
    expect(normalized?.columns).toHaveLength(1);
    expect(normalized?.reviewFields).toEqual([
      { columnIndex: 1, reason: '低置信' },
      { columnIndex: 2, reason: '待确认' }
    ]);
  });

  it('normalizeFieldMappingSchema 对非对象输入返回 null（fail-closed 前置）', () => {
    expect(normalizeFieldMappingSchema(null)).toBeNull();
    expect(normalizeFieldMappingSchema('not-an-object')).toBeNull();
  });

  it('normalizeDocumentMetadataCollection 按已知 sectionId 渐进归一，过滤未知 section', () => {
    const normalized = normalizeDocumentMetadataCollection(
      {
        templateType: 'document_metadata_collection',
        schemaVersion: '1.0',
        documentId: 'doc-1',
        results: [
          { sectionId: 'section-1', annotations: [{ tag: '借款主体', values: ['甲公司'], evidence: { quote: '甲公司' } }] },
          { sectionId: 'section-unknown', annotations: [{ tag: '未知', values: ['x'] }] }
        ]
      },
      new Set(['section-1'])
    );
    expect(normalized?.results).toHaveLength(1);
    expect(normalized?.results?.[0]).toMatchObject({
      sectionId: 'section-1',
      annotations: [{
        tag: '借款主体',
        values: ['甲公司'],
        confidence: null,
        requiresReview: false
      }]
    });
    expect(normalized?.records?.records).toHaveLength(1);
    expect(normalized?.records?.records[0]).toMatchObject({
      recordId: 'section:section-1',
      recordType: 'document',
      source: { documentId: 'doc-1', sectionId: 'section-1' }
    });
  });

  it('normalizeDocumentMetadataCollection 兼容单值 value 字段与空值过滤', () => {
    const normalized = normalizeDocumentMetadataCollection({
      templateType: 'document_metadata_collection',
      results: [{
        sectionId: 's1',
        annotations: [
          { tag: '贷款银行', value: '测试银行' },
          { tag: '空值', values: [] },
          { tag: '', values: ['无标签'] }
        ]
      }]
    });
    expect(normalized?.results?.[0]?.annotations).toEqual([
      { tag: '贷款银行', values: ['测试银行'], confidence: null, reason: '', requiresReview: false, evidence: null }
    ]);
  });
});
