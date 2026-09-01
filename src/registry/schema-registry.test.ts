import { describe, expect, it } from 'vitest';
import {
  assertSchema,
  getSchema,
  listSchemas,
  registerSchema,
  validateRegisteredSchema,
  validateSchema,
  SchemaValidationError
} from './schema-registry';

describe('Schema Registry', () => {
  it('预注册全部 JSON Schema，并能校验合法文稿元数据入参', () => {
    expect(listSchemas()).toHaveLength(19);
    expect(getSchema('payload/document-metadata-extraction-input.schema.json')).not.toBeNull();

    const issues = validateRegisteredSchema('payload/document-metadata-extraction-input.schema.json', {
      type: 'document_metadata',
      action: 'extract_document_metadata',
      sections: [{ sectionId: 's-1', text: '合同金额 100 万元', titlePath: ['付款'] }]
    });

    expect(issues).toEqual([]);
  });

  it('内置注册 service 调用选项层 schema，无需 import 具体 Service 模块即可校验', () => {
    // fastgpt.documentMetadata：调用选项层入参直接校验
    expect(getSchema('service/fastgpt-document-metadata-input.schema.json')).not.toBeNull();
    const inputIssues = validateRegisteredSchema('service/fastgpt-document-metadata-input.schema.json', {
      documentId: 'doc-1',
      sections: [{ sectionId: 's-1' }, { sectionId: 's-2', text: '合同金额 100 万元' }]
    });
    expect(inputIssues).toEqual([]);
    // 缺失 sectionId 的片段应报错（调用选项层必填）
    const missingSectionIssues = validateRegisteredSchema(
      'service/fastgpt-document-metadata-input.schema.json',
      { documentId: 'doc-1', sections: [{ text: '缺少 sectionId' }] }
    );
    expect(missingSectionIssues.map(issue => issue.path)).toEqual(['$.sections[0]']);

    // fastgpt.documentMetadata：输出契约（templateType + results）
    expect(getSchema('service/fastgpt-document-metadata-output.schema.json')).not.toBeNull();
    const outputIssues = validateRegisteredSchema('service/fastgpt-document-metadata-output.schema.json', {
      templateType: 'document_metadata_collection',
      results: [{
        sectionId: 's-1',
        annotations: [{ tag: '金额', values: ['100 万元'], confidence: 0.9 }]
      }]
    });
    expect(outputIssues).toEqual([]);
    // templateType 常量错误应报错
    expect(validateRegisteredSchema('service/fastgpt-document-metadata-output.schema.json', {
      templateType: 'wrong',
      results: []
    }).map(issue => issue.path)).toEqual(['$.templateType']);

    // fastgpt.fieldAnnotation：调用选项层入参（宽松边界，任意额外字段放行）
    expect(getSchema('service/fastgpt-field-annotation-input.schema.json')).not.toBeNull();
    expect(validateRegisteredSchema('service/fastgpt-field-annotation-input.schema.json', {
      prompt: '标注一下',
      payload: { action: 'field_normalization', columns: ['金额'] },
      variables: { page: '第 1 页' },
      chatId: 'chat-1',
      stream: true,
      detail: true,
      signal: {}, // 运行时宽松字段，不强制断言
      onText: 'noop'
    })).toEqual([]);

    // fastgpt.fieldAnnotation：输出为对象/数组/null 松散契约
    expect(getSchema('service/fastgpt-field-annotation-output.schema.json')).not.toBeNull();
    expect(validateRegisteredSchema('service/fastgpt-field-annotation-output.schema.json', null)).toEqual([]);
    expect(validateRegisteredSchema('service/fastgpt-field-annotation-output.schema.json', [])).toEqual([]);
    expect(validateRegisteredSchema('service/fastgpt-field-annotation-output.schema.json', { a: 1 })).toEqual([]);
  });

  it('发现必填字段、常量和类型错误，而不是静默放行', () => {
    const issues = validateRegisteredSchema('payload/field-annotation-output.schema.json', {
      templateType: 'wrong_type',
      columns: [{ columnIndex: -1, tag: 123 }]
    });

    expect(issues.map(issue => issue.path)).toEqual(expect.arrayContaining([
      '$.templateType',
      '$.columns[0].columnIndex',
      '$.columns[0].tag'
    ]));
    expect(() => assertSchema('payload/field-annotation-output.schema.json', {
      templateType: 'wrong_type',
      columns: []
    })).toThrow(SchemaValidationError);
  });

  it('未知 Schema 以校验问题返回', () => {
    expect(validateRegisteredSchema('missing.schema.json', {})).toEqual([
      { path: '$', message: '未注册 Schema：missing.schema.json' }
    ]);
  });

  it('anyOf：任一分支通过即可，全不通过则报错', () => {
    const schema = {
      anyOf: [
        { type: 'string' },
        { type: 'number', minimum: 0 }
      ]
    };

    expect(validateSchema('文本', schema)).toEqual([]);
    expect(validateSchema(42, schema)).toEqual([]);
    expect(validateSchema(-1, schema)).toEqual([expect.objectContaining({ path: '$' })]);
    expect(validateSchema({}, schema)).toEqual([expect.objectContaining({ path: '$' })]);
  });

  it('oneOf：必须恰好命中一个分支', () => {
    const schema = {
      oneOf: [
        { type: 'string', const: 'a' },
        { type: 'string', const: 'b' }
      ]
    };

    expect(validateSchema('a', schema)).toEqual([]);
    expect(validateSchema('b', schema)).toEqual([]);
    // 同时命中两个分支（对 oneOf 而言结构与值都相同则算同一分支？此处 'a' 命中其一）：
    // 用 const 相同来构造同时命中两个分支的场景。
    const duplicate = { oneOf: [{ const: 'x' }, { const: 'x' }] };
    expect(validateSchema('x', duplicate)).toEqual([expect.objectContaining({ path: '$' })]);
  });

  it('const / enum 精确匹配', () => {
    const schema = { const: 'document_metadata_collection' };
    expect(validateSchema('document_metadata_collection', schema)).toEqual([]);
    expect(validateSchema('other', schema)).toEqual([expect.objectContaining({ path: '$' })]);

    const enumSchema = { enum: ['a', 'b', 'c'] };
    expect(validateSchema('b', enumSchema)).toEqual([]);
    expect(validateSchema('d', enumSchema)).toEqual([expect.objectContaining({ path: '$' })]);
  });

  it('minItems / maxItems 与数组元素类型校验', () => {
    const schema = {
      type: 'array',
      minItems: 1,
      maxItems: 2,
      items: { type: 'integer' }
    };

    expect(validateSchema([1], schema)).toEqual([]);
    expect(validateSchema([1, 2], schema)).toEqual([]);
    expect(validateSchema([], schema)).toEqual([expect.objectContaining({ path: '$' })]);
    expect(validateSchema([1, 2, 3], schema)).toEqual([expect.objectContaining({ path: '$' })]);
    expect(validateSchema([1.5], schema)).toEqual([expect.objectContaining({ path: '$[0]' })]);
  });

  it('type 数组（object/null 双类型）与数值边界', () => {
    const schema = {
      type: 'object',
      required: ['evidence'],
      properties: {
        evidence: {
          type: ['object', 'null'],
          properties: { pageNo: { type: ['integer', 'null'], minimum: 0 } }
        }
      }
    };

    expect(validateSchema({ evidence: null }, schema)).toEqual([]);
    expect(validateSchema({ evidence: { pageNo: 3 } }, schema)).toEqual([]);
    expect(validateSchema({ evidence: { pageNo: -1 } }, schema)).toEqual([
      expect.objectContaining({ path: '$.evidence.pageNo' })
    ]);
    expect(validateSchema({ evidence: '文字' }, schema)).toEqual([
      expect.objectContaining({ path: '$.evidence' })
    ]);
    expect(validateSchema({}, schema)).toEqual([expect.objectContaining({ path: '$' })]);
  });

  it('additionalProperties: false 拒绝未声明字段（含嵌套）', () => {
    const schema = {
      type: 'object',
      properties: {
        inner: {
          type: 'object',
          properties: { a: { type: 'string' } },
          additionalProperties: false
        }
      },
      additionalProperties: false
    };

    expect(validateSchema({ inner: { a: 'x' } }, schema)).toEqual([]);
    const issues = validateSchema({ inner: { a: 'x', extra: 1 }, topExtra: true }, schema);
    expect(issues.map(issue => issue.path)).toEqual(
      expect.arrayContaining(['$.inner.extra', '$.topExtra'])
    );
  });

  it('additionalProperties 为对象时校验未声明字段的值', () => {
    const schema = {
      type: 'object',
      properties: { known: { type: 'string' } },
      additionalProperties: { type: 'number' }
    };

    expect(validateSchema({ known: 'x', count: 1 }, schema)).toEqual([]);
    expect(validateSchema({ count: 'oops' }, schema)).toEqual([
      expect.objectContaining({ path: '$.count' })
    ]);
  });

  it('显式注册的自定义 schema 可立即用于校验（重复注册覆盖）', () => {
    const customId = 'test/custom.schema.json';
    registerSchema(customId, {
      type: 'object',
      required: ['value'],
      properties: { value: { type: 'string' } }
    });
    expect(validateRegisteredSchema(customId, { value: 'ok' })).toEqual([]);

    registerSchema(customId, { type: 'object' });
    expect(validateRegisteredSchema(customId, { anything: true })).toEqual([]);
    expect(() => assertSchema(customId, 'not-object')).toThrow(SchemaValidationError);
  });
});
