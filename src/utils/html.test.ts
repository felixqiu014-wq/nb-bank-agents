import { describe, expect, it } from 'vitest';
import { sanitizeInlineHtml, sanitizeRichHtml, sanitizeTableSectionHtml } from './html';

describe('HTML 安全边界', () => {
  it('会移除脚本、事件属性和危险协议', () => {
    const html = sanitizeRichHtml(
      '<img src=x onerror="alert(1)"><script>alert(1)</script><a href="javascript:alert(1)">点击</a><strong>安全</strong>'
    );

    expect(html).not.toContain('<script');
    expect(html).not.toContain('onerror');
    expect(html).not.toContain('javascript:');
    expect(html).toContain('<strong>安全</strong>');
  });

  it('行内渲染只保留允许的格式标签', () => {
    expect(sanitizeInlineHtml('<strong>字段</strong><a href="/bad">链接</a>')).toBe('<strong>字段</strong>链接');
  });

  it('表格片段保留 tr/td 层级并移除事件属性', () => {
    const html = sanitizeTableSectionHtml('<tr><td onclick="alert(1)">安全</td></tr>');
    expect(html).toContain('<tr>');
    expect(html).toContain('<td>安全</td>');
    expect(html).not.toContain('onclick');
  });
});
