// 机器人消息摘要测试：字段归一 / 文档要素提取的摘要必须基于已验证解码结果（与页面状态同源）。

import { describe, expect, it } from 'vitest';
import {
  summarizeDocumentSections,
  summarizeFieldAlignment
} from './upload-review-bot-actions';
import type { DecodedDocumentResult, DecodedFieldResult } from './upload-review-state';

describe('upload-review-bot-actions 摘要消息', () => {
  it('字段归一摘要：回填 / 待确认 / 忽略 三类计数来自同一解码结果', () => {
    const decoded: DecodedFieldResult = {
      templateType: 'field_mapping_collection',
      schemaVersion: '1.1',
      columns: [],
      counts: { applied: 5, review: 2, ignore: 1 }
    };
    expect(summarizeFieldAlignment(decoded)).toBe('已完成当前表格字段归一：AI 回填 5 列，待确认 2 列，忽略 1 列。');
  });

  it('字段归一摘要：无待确认 / 无忽略时不出现零值片段', () => {
    const decoded: DecodedFieldResult = {
      templateType: 'field_mapping_collection',
      schemaVersion: '1.1',
      columns: [],
      counts: { applied: 3, review: 0, ignore: 0 }
    };
    expect(summarizeFieldAlignment(decoded)).toBe('已完成当前表格字段归一：AI 回填 3 列。');
  });

  it('字段归一摘要：解码失败（null）时返回中性文案', () => {
    expect(summarizeFieldAlignment(null)).toBe('已完成当前表格字段归一。');
  });

  it('文档摘要：按 Section 逐条汇报，保留 sectionId 定位，不做全局汇总', () => {
    const field = (key: string, status: string) => ({ key, label: key, value: '', normalizedValue: '', valueType: '', unit: '', requirement: 'optional', note: '', confidence: null, status, manuallyRevised: false, evidence: [], fieldId: key });
    const decoded: DecodedDocumentResult = {
      documentId: 'doc-1',
      sections: [
        {
          sectionId: 'basic-info',
          title: '基本信息',
          titlePath: ['基本信息'],
          fields: [field('borrower', 'auto'), field('loanAmount', 'needs_review')],
          filledCount: 2,
          pendingCount: 1,
          reviewCount: 1
        },
        {
          sectionId: 'guarantee',
          title: '担保信息',
          titlePath: [],
          fields: [field('guaranteeWay', 'auto')],
          filledCount: 1,
          pendingCount: 0,
          reviewCount: 0
        }
      ],
      unscoped: []
    };
    expect(summarizeDocumentSections(decoded)).toBe(
      '已完成当前文档的 Section 要素提取：\n'
      + '· 「基本信息」：识别 2 条，待确认 1 条\n'
      + '· 「担保信息」：识别 1 条'
    );
  });

  it('文档摘要：未归属 Section 的字段单独提示人工核对，不并入任一 Section', () => {
    const decoded: DecodedDocumentResult = {
      documentId: 'doc-1',
      sections: [],
      unscoped: [{ key: 'orphan', label: '孤立字段', value: 'x', normalizedValue: 'x', valueType: '', unit: '', requirement: 'optional', note: '', confidence: null, status: 'needs_review', manuallyRevised: false, evidence: [], fieldId: 'f1' }]
    };
    expect(summarizeDocumentSections(decoded)).toBe(
      '已完成当前文档的 Section 要素提取：\n· 另有 1 条未归属 Section，请人工核对。'
    );
  });

  it('文档摘要：完全未识别时给出明确提示而非假成功', () => {
    expect(summarizeDocumentSections({ documentId: '', sections: [], unscoped: [] })).toBe(
      '已完成当前文档的 Section 要素提取：未识别到文档要素。'
    );
    expect(summarizeDocumentSections(null)).toBe('已完成当前文档的 Section 要素提取。');
  });
});
