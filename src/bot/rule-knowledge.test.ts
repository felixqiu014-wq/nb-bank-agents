// 规则知识库解析器行为锁定：文本条款提取 + 文件名关键词语料匹配。

import { describe, expect, it } from 'vitest';
import { parseRuleDocument, titleFromFileName } from './rule-knowledge';

describe('parseRuleDocument · 文本条款提取', () => {
  it('从文本中按「第X条」提取规则并猜测分组', () => {
    const text = [
      'XX集团资金管理办法（节选）',
      '',
      '第三条　资金支付须提交付款申请单及合同复印件。',
      '第七条　单笔支付超过 500 万元须经总经理审批。'
    ].join('\n');
    const result = parseRuleDocument('资金管理办法.txt', text);
    expect(result.docName).toContain('资金管理办法');
    expect(result.rules).toHaveLength(2);
    expect(result.rules[0]).toMatchObject({ article: '第三条', group: '材料完整性' });
    // 同时命中金额与审批关键词时，审批流程优先归组。
    expect(result.rules[1]).toMatchObject({ article: '第七条', group: '流程程序' });
  });

  it('文本无条款时回退到文件名关键词语料', () => {
    const result = parseRuleDocument('融资管理制度.pdf', '没有条款的说明文字');
    expect(result.docName).toBe('《融资管理制度》');
    expect(result.rules.length).toBeGreaterThan(0);
    expect(result.rules.some(rule => rule.group === '财务指标')).toBe(true);
  });
});

describe('parseRuleDocument · 文件名关键词语料', () => {
  it('匹配融资关键词', () => {
    const result = parseRuleDocument('XX集团融资管理制度.docx');
    expect(result.rules.some(rule => rule.text.includes('资产负债率'))).toBe(true);
  });

  it('匹配账户关键词', () => {
    const result = parseRuleDocument('银行账户管理办法.pdf');
    expect(result.rules.some(rule => rule.text.includes('白名单'))).toBe(true);
  });

  it('未知文件名回退通用规则', () => {
    const result = parseRuleDocument('随便什么文件.pdf');
    expect(result.docName).toBe('《随便什么文件》');
    expect(result.rules.length).toBeGreaterThan(0);
  });
});

describe('titleFromFileName', () => {
  it('去扩展名并补全书名号', () => {
    expect(titleFromFileName('XX集团预算管理制度.pdf')).toBe('《XX集团预算管理制度》');
    expect(titleFromFileName('《已有书名号》.docx')).toBe('《已有书名号》');
    expect(titleFromFileName('')).toBe('');
  });
});
