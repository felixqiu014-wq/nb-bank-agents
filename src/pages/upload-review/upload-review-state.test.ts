import { describe, expect, it } from 'vitest';
import type { MetadataEvidenceReference, MetadataExtractionField } from '../../types/upload-review';
import {
  buildMergedSheet,
  clampIndex,
  decodeDocumentExtractionsBySection,
  decodeFieldAnnotationCollection,
  defaultFieldTagResolver,
  MERGED_SHEET_NAME,
  normalizeDocumentMetadataState,
  normalizeDocumentRemarks,
  normalizeMappingDraft,
  normalizeReviewFiles,
  normalizeTextSelectionPayload,
  replaceArrayContents
} from './upload-review-state';

describe('upload-review-state', () => {
  it('索引限制函数限制范围并容忍非数字输入', () => {
    expect(clampIndex(-1, 3)).toBe(0);
    expect(clampIndex(10, 3)).toBe(2);
    expect(clampIndex(Number.NaN, 0)).toBe(0);
  });

  it('归一化文件、Sheet 和表格块，丢弃没有文件名或非法表格的输入', () => {
    const files = normalizeReviewFiles([
      {
        name: '融资台账.xlsx',
        uploadId: 42,
        localSheets: [
          {
            sheetName: '贷款明细',
            block: {
              columns: ['银行', 100],
              rows: [['甲银行', 200]],
              ignored: true
            }
          },
          { sheetName: '损坏 Sheet', block: null }
        ]
      },
      { markdown: '没有文件名' },
      null
    ]);

    expect(files).toHaveLength(1);
    expect(files[0]?.fileName).toBe('融资台账.xlsx');
    expect(files[0]?.uploadId).toBe('42');
    expect(files[0]?.sheets).toHaveLength(1);
    expect(files[0]?.sheets[0]?.block.columns).toEqual(['银行', '100']);
    expect(files[0]?.sheets[0]?.block.rows).toEqual([['甲银行', '200']]);
    expect(files[0]?.sheets[0]?.block.text).toContain('甲银行');
  });

  it('localStorage 映射草稿只保留可用映射并归一化索引', () => {
    expect(normalizeMappingDraft({
      tableId: 10,
      sheetName: '贷款明细',
      savedAt: 'not-a-number',
      mappings: [
        { columnIndex: '2', key: 'loanAmount', label: '贷款金额' },
        { columnIndex: null, key: '', label: '自定义字段' },
        { columnIndex: 9, key: '', label: '' }
      ]
    })).toEqual({
      tableId: '10',
      sheetName: '贷款明细',
      savedAt: 0,
      mappings: [
        { columnIndex: 2, key: 'loanAmount', label: '贷款金额' },
        { columnIndex: 1, key: '', label: '自定义字段' }
      ]
    });
    expect(normalizeMappingDraft({ mappings: [] })).toBeNull();
    expect(normalizeMappingDraft('bad')).toBeNull();
  });

  it('元数据快照按字段、证据和业务状态重新计算统计值', () => {
    const metadata = normalizeDocumentMetadataState({
      target: 'audit',
      documentIds: ['doc-1', 'doc-1', 2],
      fields: [
        {
          key: 'borrower',
          value: '甲公司',
          evidence: { blockId: 'block-1', valid: true }
        },
        {
          fieldKey: 'amount',
          normalizedValue: '',
          status: 'needs_review',
          evidence: [{ blockId: 'block-2', valid: false }]
        }
      ],
      errors: [1, '需要人工复核']
    }, 'financing');

    expect(metadata.target).toBe('audit');
    expect(metadata.documentIds).toEqual(['doc-1', '2']);
    expect(metadata.filledFieldCount).toBe(1);
    expect(metadata.pendingFieldCount).toBe(1);
    expect(metadata.validFieldCount).toBe(1);
    expect(metadata.invalidFieldCount).toBe(1);
    expect(metadata.fields[0]?.key).toBe('borrower');
    expect(metadata.fields[0]?.evidence[0]?.valid).toBe(true);
    expect(metadata.errors).toEqual(['1', '需要人工复核']);
  });

  it('归一化批注和拖拽文本，拒绝没有正文的 payload', () => {
    const remarks = normalizeDocumentRemarks([{
      id: 100,
      value: '甲公司',
      note: '需要补充材料',
      reference: { documentId: 1, blockId: 'b-1' },
      createdAt: ''
    }]);
    expect(remarks[0]).toMatchObject({
      id: '100',
      value: '甲公司',
      note: '需要补充材料',
      reference: { documentId: '1', blockId: 'b-1' }
    });

    expect(normalizeTextSelectionPayload({
      value: '借款主体：甲公司',
      reference: { documentId: 'doc-1' }
    })).toMatchObject({
      schemaVersion: 'manual_text_selection_v1',
      value: '借款主体：甲公司',
      reference: { documentId: 'doc-1', source: 'manual_selection', selectedText: '借款主体：甲公司' }
    });
    expect(normalizeTextSelectionPayload({ value: '  ' })).toBeNull();
  });

  it('替换数组内容而不改变状态容器引用', () => {
    const target = ['old'];
    const reference = target;
    replaceArrayContents(target, ['new']);
    expect(target).toEqual(['new']);
    expect(target).toBe(reference);
  });

  it('多 Sheet 纵向合并：表头并集、跨表同名列合并、数据追加', () => {
    const merged = buildMergedSheet([
      {
        sheetName: '一月',
        block: {
          type: 'table',
          columns: ['姓名', '基本工资'],
          rows: [['甲', '8000'], ['乙', '9000']],
          text: ''
        }
      },
      {
        sheetName: '二月',
        block: {
          type: 'table',
          columns: ['姓名', '绩效工资'],
          rows: [['丙', '1500']],
          text: ''
        }
      }
    ]);

    expect(merged).not.toBeNull();
    expect(merged!.sheetName).toBe(MERGED_SHEET_NAME);
    // 表头并集（首现顺序）：姓名 / 基本工资 / 绩效工资
    expect(merged!.block.columns).toEqual(['姓名', '基本工资', '绩效工资']);
    // 数据追加；缺失列补空
    expect(merged!.block.rows).toEqual([
      ['甲', '8000', ''],
      ['乙', '9000', ''],
      ['丙', '', '1500']
    ]);
    expect(merged!.block.text).toContain('丙');
  });

  it('多表多 Sheet 合并：过滤空数据行，后续表格紧接上一张表上移', () => {
    const merged = buildMergedSheet([
      {
        sheetName: '表一',
        block: { type: 'table', columns: ['名称', '金额'], rows: [['甲', '100'], ['', ''], ['  ', '  ']], text: '' }
      },
      {
        sheetName: '表二',
        block: { type: 'table', columns: ['名称', '金额'], rows: [['乙', '200']], text: '' }
      }
    ]);

    expect(merged!.block.rows).toEqual([
      ['甲', '100'],
      ['乙', '200']
    ]);
  });

  it('多 Sheet 合并：同名列跨表合并到同一列，重复表头去重', () => {
    const merged = buildMergedSheet([
      {
        sheetName: 'S1',
        block: { type: 'table', columns: ['科目', '余额'], rows: [['现金', '100']], text: '' }
      },
      {
        sheetName: 'S2',
        block: { type: 'table', columns: ['科目', '余额', '方向'], rows: [['存款', '200', '借']], text: '' }
      },
      {
        sheetName: 'S3',
        block: { type: 'table', columns: ['科目', '余额'], rows: [['应收', '300']], text: '' }
      }
    ]);

    expect(merged!.block.columns).toEqual(['科目', '余额', '方向']);
    expect(merged!.block.rows).toEqual([
      ['现金', '100', ''],
      ['存款', '200', '借'],
      ['应收', '300', '']
    ]);
  });

  it('多 Sheet 合并：无有效 Sheet / 空输入返回 null（调用方回退当前 Sheet）', () => {
    expect(buildMergedSheet([])).toBeNull();
    expect(buildMergedSheet([null, { sheetName: 'x', block: null }] as never)).toBeNull();
    expect(buildMergedSheet([{ sheetName: 'S', block: { type: 'table', columns: [], rows: [] } }] as never)).toBeNull();
  });

  it('单 Sheet 重复列完整保留（不按全局列名去重）', () => {
    const merged = buildMergedSheet([
      {
        sheetName: 'S1',
        block: { type: 'table', columns: ['姓名', '姓名', '金额'], rows: [['甲', '乙', '100']], text: '' }
      }
    ]);

    // 同一 Sheet 内重复列名各占一个槽位，数据行按各自列写入。
    expect(merged!.block.columns).toEqual(['姓名', '姓名', '金额']);
    expect(merged!.block.rows).toEqual([['甲', '乙', '100']]);
  });

  it('跨 Sheet 同名列复用首次槽位；首个 Sheet 内重复列独立保留', () => {
    const merged = buildMergedSheet([
      {
        sheetName: 'S1',
        block: { type: 'table', columns: ['科目', '金额', '金额'], rows: [['现金', '100', '200']], text: '' }
      },
      {
        sheetName: 'S2',
        block: { type: 'table', columns: ['科目', '金额'], rows: [['存款', '300']], text: '' }
      }
    ]);

    // S1 内「金额」重复保留为两列（槽位 1/2）；S2 的「科目」「金额」复用首次槽位（0/1）。
    expect(merged!.block.columns).toEqual(['科目', '金额', '金额']);
    expect(merged!.block.rows).toEqual([
      ['现金', '100', '200'],
      ['存款', '300', '']
    ]);
  });

  it('跨 Sheet 同名列在后续 Sheet 内重复时：首次出现复用锚点，重复出现保留为新列', () => {
    const merged = buildMergedSheet([
      {
        sheetName: 'S1',
        block: { type: 'table', columns: ['A', 'A'], rows: [['a1', 'a2']], text: '' }
      },
      {
        sheetName: 'S2',
        block: { type: 'table', columns: ['A', 'A'], rows: [['b1', 'b2']], text: '' }
      }
    ]);

    // S1：A → 槽位 0（锚点）、A 重复 → 槽位 1；S2：首个 A 复用槽位 0，重复 A 新建槽位 2。
    expect(merged!.block.columns).toEqual(['A', 'A', 'A']);
    expect(merged!.block.rows).toEqual([
      ['a1', 'a2', ''],
      ['b1', '', 'b2']
    ]);
  });

  describe('decodeFieldAnnotationCollection（已验证 field schema：field_mapping_collection）', () => {
    it('默认解析：命中 __ignore__ 为 ignore，其余未匹配为 review（待确认）', () => {
      const decoded = decodeFieldAnnotationCollection({
        schemaVersion: '1.1',
        templateType: 'field_mapping_collection',
        schemas: [{
          columns: [
            { columnIndex: 0, sourceHeader: '姓名', key: 'employeeName', label: '员工姓名', confidence: 0.98 },
            { columnIndex: 1, sourceHeader: '基本工资', key: 'baseSalary', label: '基本工资', confidence: 0.55 },
            { columnIndex: 2, sourceHeader: '交通费', key: '__ignore__', confidence: 0.99 }
          ]
        }]
      });

      expect(decoded).not.toBeNull();
      expect(decoded!.templateType).toBe('field_mapping_collection');
      // 默认解析器不认 registry，全部按未匹配处理（宿主注入解析器后才会命中元字段）
      expect(decoded!.columns.map(column => column.action)).toEqual(['review', 'review', 'ignore']);
      expect(decoded!.columns[0]).toMatchObject({ columnIndex: 0, tag: 'employeeName', key: '', action: 'review' });
      // 低置信（< 0.6）→ requiresReview；__ignore__ 列不产生待确认（与页面 DOM 应用语义一致）
      expect(decoded!.columns[1].requiresReview).toBe(true);
      expect(decoded!.columns[2]).toMatchObject({ action: 'ignore', key: '__ignore__', requiresReview: false });
      expect(decoded!.counts).toEqual({ applied: 1, review: 2, ignore: 1 });
    });

    it('注入解析器：命中元字段为 set，未匹配/低置信进入待确认，reviewFields 补位', () => {
      const fields = new Map([
        ['employeeName', { key: 'employeeName', label: '员工姓名' }],
        ['baseSalary', { key: 'baseSalary', label: '基本工资' }]
      ]);
      const decoded = decodeFieldAnnotationCollection({
        templateType: 'field_mapping_collection',
        schemaVersion: '1.1',
        columns: [
          { columnIndex: 0, sourceHeader: '姓名', tag: 'employeeName', confidence: 0.98 },
          { columnIndex: 1, sourceHeader: '基本工资', tag: 'baseSalary', confidence: 0.55, reason: '低置信' },
          { columnIndex: 2, sourceHeader: '备注', tag: '无意义列' }
        ],
        reviewFields: [
          { columnIndex: 3, sourceHeader: '经办人', key: 'handler', label: '经办人' }
        ]
      }, {
        resolve: tag => {
          const field = fields.get(String(tag || '').trim());
          return field
            ? { key: field.key, label: field.label || tag, matched: true }
            : { key: '', label: tag || '', matched: false };
        },
        lowConfidenceThreshold: 0.6
      });

      expect(decoded!.columns.map(column => column.action)).toEqual(['set', 'set', 'review', 'review']);
      expect(decoded!.columns[0]).toMatchObject({ key: 'employeeName', label: '员工姓名', action: 'set', requiresReview: false });
      // 低置信已匹配列：set 但进入待确认
      expect(decoded!.columns[1]).toMatchObject({ action: 'set', requiresReview: true, reason: '低置信' });
      // 未匹配列：review + requiresReview
      expect(decoded!.columns[2]).toMatchObject({ action: 'review', requiresReview: true, key: '', label: '无意义列' });
      // reviewFields 补位为 review
      expect(decoded!.columns[3]).toMatchObject({ columnIndex: 3, action: 'review', requiresReview: true, key: 'handler' });
      expect(decoded!.counts).toEqual({ applied: 2, review: 3, ignore: 0 });
    });

    it('非 field_mapping_collection 外壳 / 非法输入返回 null；schemas[0].columns 优先于顶层 columns', () => {
      expect(decodeFieldAnnotationCollection({ templateType: 'other' })).toBeNull();
      expect(decodeFieldAnnotationCollection(null)).toBeNull();
      expect(decodeFieldAnnotationCollection('bad')).toBeNull();

      const decoded = decodeFieldAnnotationCollection({
        templateType: 'field_mapping_collection',
        columns: [{ columnIndex: 0, key: 'topLevel' }],
        schemas: [{ columns: [{ columnIndex: 0, key: 'nested' }] }]
      }, { resolve: defaultFieldTagResolver });
      expect(decoded!.columns[0]).toMatchObject({ columnIndex: 0, tag: 'nested' });
    });

    it('默认解析器：__ignore__ 命中，空标签与普通标签不匹配', () => {
      expect(defaultFieldTagResolver('__ignore__')).toEqual({ key: '__ignore__', label: '__ignore__', matched: true });
      expect(defaultFieldTagResolver('')).toEqual({ key: '', label: '', matched: false });
      expect(defaultFieldTagResolver('客户名称')).toEqual({ key: '', label: '客户名称', matched: false });
    });
  });

  describe('decodeDocumentExtractionsBySection（已验证 document schema：按 Section 解码，禁止全局汇总）', () => {
    /** 构造完整 MetadataExtractionField（仅测试用，字段值与统计口径无关）。 */
    function field(key: string, normalizedValue: string, status: string, evidence: unknown[]): MetadataExtractionField {
      return {
        fieldId: `field-${key}`,
        key,
        label: key,
        value: normalizedValue,
        normalizedValue,
        valueType: '',
        unit: '',
        requirement: 'optional',
        note: '',
        confidence: null,
        status,
        manuallyRevised: false,
        evidence: evidence as MetadataEvidenceReference[]
      };
    }

    it('按 evidence.sectionId 分组回填，各 Section 独立统计；未归属字段进 unscoped', () => {
      const result = {
        schemaVersion: 'document_metadata_v1',
        fields: [
          field('borrower', '甲公司', 'auto', [{ sectionId: 'basic-info' }]),
          field('loanAmount', '', 'needs_review', [{ sectionId: 'basic-info' }]),
          field('guaranteeWay', '信用担保', 'auto', [{ sectionId: 'guarantee' }]),
          field('unknownField', '孤立字段', 'needs_review', [])
        ],
        errors: []
      };
      const decoded = decodeDocumentExtractionsBySection(result, {
        documentId: 'doc-1',
        sections: [
          { sectionId: 'basic-info', title: '基本信息', headingPath: ['基本信息'] },
          { sectionId: 'guarantee', title: '担保信息' }
        ]
      });

      expect(decoded.documentId).toBe('doc-1');
      // 按 Section 组织，无全局 fields 汇总
      expect(decoded.sections.map(section => section.sectionId)).toEqual(['basic-info', 'guarantee']);
      expect(decoded.sections[0]).toMatchObject({
        sectionId: 'basic-info',
        title: '基本信息',
        titlePath: ['基本信息'],
        filledCount: 1,
        pendingCount: 1,
        reviewCount: 1
      });
      expect(decoded.sections[0]!.fields.map(field => field.key)).toEqual(['borrower', 'loanAmount']);
      expect(decoded.sections[1]).toMatchObject({ sectionId: 'guarantee', filledCount: 1, pendingCount: 0, reviewCount: 0 });
      expect(decoded.sections[1]!.fields.map(field => field.key)).toEqual(['guaranteeWay']);
      // 无证据 / 未知 sectionId 的字段不静默丢弃，进 unscoped 交人工核对
      expect(decoded.unscoped.map(field => field.key)).toEqual(['unknownField']);
    });

    it('空结果 / 无 Section 定义：sections 为空，全部字段归 unscoped；documentId 缺失容忍', () => {
      expect(decodeDocumentExtractionsBySection(null)).toMatchObject({ documentId: '', sections: [], unscoped: [] });

      const decoded = decodeDocumentExtractionsBySection({
        fields: [field('a', 'v', 'auto', [{ sectionId: 'x' }])]
      }, null);
      expect(decoded.sections).toEqual([]);
      expect(decoded.unscoped.map(field => field.key)).toEqual(['a']);
    });

    it('无 sectionId 证据的字段按 unscoped 处理；已知 sectionId 才归位；无值占位不进 unscoped', () => {
      const decoded = decodeDocumentExtractionsBySection({
        fields: [
          field('inSection', 'v', 'auto', [{ sectionId: 's1' }]),
          field('noSection', 'v', 'auto', [{ blockId: 'b1' }]),
          field('emptyPlaceholder', '', 'pending', [])
        ]
      }, { sections: [{ sectionId: 's1', title: 'S1' }] });
      expect(decoded.sections[0]!.fields.map(field => field.key)).toEqual(['inSection']);
      // 有内容的孤立字段进 unscoped；无值占位不提示人工核对（避免噪音）
      expect(decoded.unscoped.map(field => field.key)).toEqual(['noSection']);
    });
  });
});
