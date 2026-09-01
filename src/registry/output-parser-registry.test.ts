import { describe, expect, it } from 'vitest';
import {
  extractJsonCandidates,
  parseAiJson,
  parseOutput,
  getOutputParser
} from './output-parser-registry';
import { SchemaValidationError } from './schema-registry';

describe('Output Parser Registry', () => {
  describe('parseAiJson 边界', () => {
    it('提取完整 JSON、Markdown 代码块和自然语言中的 JSON', () => {
      expect(parseAiJson('{"ok":true}')).toEqual({ ok: true });
      expect(parseAiJson('结果如下：```json\n{"ok":true}\n```')).toEqual({ ok: true });
      expect(parseAiJson('模型说明 {"items":[1,{"ok":true}]} 完毕')).toEqual({
        items: [1, { ok: true }]
      });
      expect(parseAiJson('{"ok":')).toBeNull();
    });

    it('支持顶层数组与深层嵌套', () => {
      expect(parseAiJson('[1,2,3]')).toEqual([1, 2, 3]);
      expect(parseAiJson('结果是 [1,2,3] 完成')).toEqual([1, 2, 3]);
      expect(parseAiJson('{"a":{"b":[1,{"c":2}]}}')).toEqual({ a: { b: [1, { c: 2 }] } });
    });

    it('流式片段（未闭合对象/数组/fenced/嵌套）返回 null', () => {
      expect(parseAiJson('{"ok":')).toBeNull();
      expect(parseAiJson('[1,2')).toBeNull();
      expect(parseAiJson('{"a":[1,2')).toBeNull();
      expect(parseAiJson('```json\n{"ok":')).toBeNull();
      expect(parseAiJson('```json\n[1,')).toBeNull();
    });

    it('fenced 代码块未闭合时仍能通过括号平衡扫描提取', () => {
      expect(parseAiJson('```json\n{"ok":true}')).toEqual({ ok: true });
      expect(parseAiJson('```\n[1,2] 结尾')).toEqual([1, 2]);
    });

    it('字符串值内含括号/方括号不会破坏平衡扫描', () => {
      expect(parseAiJson('{"a":"}","b":"{","c":"[","d":"]"}')).toEqual({
        a: '}',
        b: '{',
        c: '[',
        d: ']'
      });
      expect(parseAiJson('{"a":"he said \\"hi\\""}')).toEqual({ a: 'he said "hi"' });
    });

    it('多个 JSON 片段时取首个完整片段', () => {
      expect(parseAiJson('{"a":1} 然后 {"b":2}')).toEqual({ a: 1 });
      expect(extractJsonCandidates('{"a":1} {"b":2}')).toEqual([
        '{"a":1} {"b":2}',
        '{"a":1}',
        '{"b":2}'
      ]);
    });

    it('非 JSON 输入返回 null 而不是抛出', () => {
      expect(parseAiJson('这不是 JSON')).toBeNull();
      expect(parseAiJson('')).toBeNull();
      expect(parseAiJson('   ')).toBeNull();
      expect(parseAiJson(undefined)).toBeNull();
      expect(parseAiJson(null)).toBeNull();
    });

    it('已解析的 object/array 原样返回，标量字符串按通用 JSON 读取', () => {
      const object = { a: 1 };
      expect(parseAiJson(object)).toBe(object);
      expect(parseAiJson([1, 2])).toEqual([1, 2]);
      // 标量 JSON 属于合法 JSON 值；由调用方用 isRecord/Array.isArray 收窄。
      expect(parseAiJson('42')).toBe(42);
      expect(parseAiJson('"str"')).toBe('str');
    });
  });

  describe('parser 注册与 schema 绑定', () => {
    it('按注册 parser 解包并校验 document_metadata_collection', () => {
      const value = parseOutput('document-metadata.collection', {
        result: {
          templateType: 'document_metadata_collection',
          results: [{ sectionId: 's-1', annotations: [{ tag: '合同编号', values: ['A-1'] }] }]
        }
      });

      expect(value).toMatchObject({
        templateType: 'document_metadata_collection',
        results: [{ sectionId: 's-1' }]
      });
    });

    it('解析到非法结构时抛出 SchemaValidationError', () => {
      expect(() => parseOutput('field-annotation.collection', {
        templateType: 'field_mapping_collection',
        columns: [{ columnIndex: -1, tag: '金额' }]
      })).toThrow(SchemaValidationError);
    });

    it('json 通用 parser 可通过 options.schemaId 绑定组件输出契约', () => {
      // 未显式声明 schemaId 时不校验，返回原始解析结果。
      expect(parseOutput('json', { answer: 'ok' })).toEqual({ answer: 'ok' });

      // 显式绑定组件 outputSchemaId 后，结构非法立即抛错。
      expect(() => parseOutput('json', [1, 2], {
        schemaId: 'service/fastgpt-chat-output.schema.json'
      })).toThrow(SchemaValidationError);
    });

    it('scene-result.v1 支持直接、answer 字符串、result 解壳与嵌套 result.answer', () => {
      expect(parseOutput('scene-result.v1', {
        schemaVersion: 'scene-result.v1',
        kind: 'conclusion',
        answer: '结论'
      })).toMatchObject({ kind: 'conclusion' });

      expect(parseOutput('scene-result.v1', {
        answer: JSON.stringify({ schemaVersion: 'scene-result.v1', kind: 'conclusion' })
      })).toMatchObject({ kind: 'conclusion' });

      expect(parseOutput('scene-result.v1', {
        result: { schemaVersion: 'scene-result.v1', kind: 'conclusion' }
      })).toMatchObject({ kind: 'conclusion' });

      // 旧外壳 result 内层再包一层字符串 answer，与顶层解壳口径一致。
      expect(parseOutput('scene-result.v1', {
        result: { answer: JSON.stringify({ schemaVersion: 'scene-result.v1', kind: 'conclusion' }) }
      })).toMatchObject({ kind: 'conclusion' });

      expect(parseOutput('scene-result.v1', { hello: 1 })).toBeNull();
    });

    it('已注册 parser 均可通过 getOutputParser 查询', () => {
      expect(getOutputParser('json')?.parse).toBeTypeOf('function');
      expect(getOutputParser('document-metadata.collection')?.schemaId).toBe(
        'payload/document-metadata-extraction-output.schema.json'
      );
      expect(getOutputParser('missing.parser')).toBeNull();
    });
  });
});
