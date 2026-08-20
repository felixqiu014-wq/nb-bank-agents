// 业务知识 Review 生成器行为锁定：分类识别 + 确定性输出。

import { describe, expect, it } from 'vitest';
import { buildKnowledgeReview } from './business-knowledge';

describe('buildKnowledgeReview · 数据分类识别', () => {
  it('按文件名关键词识别融资台账', () => {
    const review = buildKnowledgeReview('2026年融资台账.xlsx', 2048);
    expect(review.category).toBe('融资台账数据');
    expect(review.fields).toContain('执行利率');
    expect(review.checks.length).toBeGreaterThan(0);
    expect(review.checks.every(check => check.ref)).toBe(true);
  });

  it('识别资金流水与费用报销', () => {
    expect(buildKnowledgeReview('银行流水汇总.csv', 100).category).toBe('资金流水数据');
    expect(buildKnowledgeReview('差旅费报销明细.xlsx', 100).category).toBe('费用报销数据');
  });

  it('未知文件名回退通用业务数据', () => {
    expect(buildKnowledgeReview('杂项.dat', 100).category).toBe('通用业务数据');
  });

  it('行数由文件大小确定性推算，期间格式合法', () => {
    const a = buildKnowledgeReview('融资台账.xlsx', 2048);
    const b = buildKnowledgeReview('融资台账.xlsx', 2048);
    expect(a.rows).toBe(b.rows);
    expect(a.rows).toBeGreaterThanOrEqual(60);
    expect(a.period).toMatch(/^\d{4}-\d{2} ~ \d{4}-\d{2}$/);
  });
});
