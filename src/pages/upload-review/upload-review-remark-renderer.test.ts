import { describe, expect, it } from 'vitest';
import { renderDocumentRemarks } from './upload-review-remark-renderer';
import type { DocumentRemark } from './upload-review-state';

const remarks: DocumentRemark[] = [{
  id: 'remark-1',
  value: '<script>alert(1)</script> 甲公司',
  note: '<img src=x onerror=alert(2)>需要补充',
  sectionTitle: '基本信息',
  reference: { documentId: 'doc-1', blockId: 'block-1' },
  createdAt: '2026-08-01T00:00:00Z'
}, {
  id: 'remark-2',
  value: '其他文档内容',
  note: '不应显示',
  sectionTitle: '其他',
  reference: { documentId: 'doc-2', blockId: 'block-2' },
  createdAt: '2026-08-01T00:00:00Z'
}];

describe('upload-review-remark-renderer', () => {
  it('按当前 documentId 筛选批注，并转义正文、备注和 data 属性', () => {
    const result = renderDocumentRemarks({
      remarks,
      documentId: 'doc-1',
      collapsed: false,
      activeRemarkId: 'remark-1'
    });

    expect(result.hidden).toBe(false);
    expect(result.visibleRemarks).toHaveLength(1);
    expect(result.html).toContain('data-remark-id="remark-1"');
    expect(result.html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(result.html).toContain('&lt;img src=x onerror=alert(2)&gt;');
    expect(result.html).not.toContain('<script>');
    expect(result.html).not.toContain('remark-2');
    expect(result.html).toContain('>收起</button>');
  });

  it('没有文档时返回隐藏状态，不生成空批注栏', () => {
    const result = renderDocumentRemarks({
      remarks,
      documentId: '',
      collapsed: true,
      activeRemarkId: ''
    });

    expect(result.hidden).toBe(true);
    expect(result.html).toBe('');
  });
});
