// 规则提取 Service 的映射与解析逻辑测试（不依赖网络）。

import { describe, expect, it } from 'vitest';
import { annotationsToRules, groupFromTag, parseFirstDocumentMetadata } from './rule-extract.service';

describe('annotationsToRules · AI 结果 → 规则模型', () => {
  it('把 tag/evidence 映射为 article/text/group', () => {
    const rules = annotationsToRules([
      {
        tag: '融资申请材料',
        values: ['融资申请报告', '内部决策文件'],
        annotation: '融资申请须提交的材料清单',
        evidence: { quote: '第八条 融资申请须提交融资申请报告、年度融资预算审批文件。' }
      },
      {
        tag: '资产负债率上限',
        values: ['65%'],
        evidence: { quote: '第二十条 资产负债率不得超过65%警戒线。' }
      }
    ]);
    expect(rules).toHaveLength(2);
    expect(rules[0]).toMatchObject({ article: '第八条', group: '材料完整性' });
    expect(rules[0].text).toContain('融资申请报告');
    expect(rules[1]).toMatchObject({ article: '第二十条', group: '财务指标' });
  });

  it('无 evidence 时回退 values/annotation', () => {
    const rules = annotationsToRules([{ tag: '内部决策程序', values: ['董事会决议'] }]);
    expect(rules[0]).toMatchObject({ article: '', group: '流程程序' });
    expect(rules[0].text).toContain('董事会决议');
  });

  it('空输入返回空数组', () => {
    expect(annotationsToRules([])).toEqual([]);
  });
});

describe('groupFromTag · tag 名 → 审核要点大类', () => {
  it('按关键词归组', () => {
    expect(groupFromTag('融资申请材料', '')).toBe('材料完整性');
    expect(groupFromTag('内部决策程序', '')).toBe('流程程序');
    expect(groupFromTag('利息保障倍数', '')).toBe('财务指标');
    expect(groupFromTag('资产负债率上限', '')).toBe('财务指标');
  });
});

describe('parseFirstDocumentMetadata · 容错解析工作流返回', () => {
  it('从带换行/杂质文本中解析出 document_metadata_collection', () => {
    const raw = '\n前缀说明\n{"templateType":"document_metadata_collection","schemaVersion":"1.0","documentId":"","results":[{"sectionId":"s1","annotations":[{"tag":"融资申请材料","values":["融资申请报告"]}]}]}';
    const parsed = parseFirstDocumentMetadata(raw);
    expect(parsed).not.toBeNull();
    expect(parsed?.results[0].sectionId).toBe('s1');
    expect(parsed?.results[0].annotations[0].tag).toBe('融资申请材料');
  });

  it('容忍重复拼接的多份 schema（取第一份）', () => {
    const one = '{"templateType":"document_metadata_collection","documentId":"","results":[{"sectionId":"s1","annotations":[{"tag":"A"}]}]}';
    const parsed = parseFirstDocumentMetadata(`${one}${one}`);
    expect(parsed?.results).toHaveLength(1);
  });

  it('无合法 schema 时返回 null', () => {
    expect(parseFirstDocumentMetadata('没有 JSON')).toBeNull();
    expect(parseFirstDocumentMetadata('{"templateType":"other"}')).toBeNull();
  });
});
