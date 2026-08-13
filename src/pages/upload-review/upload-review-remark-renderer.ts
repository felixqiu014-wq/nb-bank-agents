// 文档批注渲染器：只接收已归一化的批注状态，输出经过 HTML 转义的静态片段。
// 不读取 window、localStorage 或 DOM，便于测试批注筛选和 XSS 边界。

import { escapeHtml, cleanText } from '../../utils/text';
import type { DocumentRemark } from './upload-review-state';

export interface DocumentRemarkRenderInput {
  remarks: DocumentRemark[];
  documentId: string;
  collapsed: boolean;
  activeRemarkId: string;
}

export interface DocumentRemarkRenderResult {
  hidden: boolean;
  html: string;
  visibleRemarks: DocumentRemark[];
}

export function visibleDocumentRemarks(
  remarks: DocumentRemark[],
  documentId: string
): DocumentRemark[] {
  return remarks.filter(item => (
    !documentId || item.reference?.documentId === documentId
  ));
}

export function renderDocumentRemarks(
  input: DocumentRemarkRenderInput
): DocumentRemarkRenderResult {
  const visibleRemarks = visibleDocumentRemarks(input.remarks, input.documentId);
  if (!input.documentId) {
    return { hidden: true, html: '', visibleRemarks };
  }
  const collapseLabel = input.collapsed ? '批注' : '收起';
  const cards = visibleRemarks.length
    ? visibleRemarks.map(item => {
      const value = item.value || item.reference?.selectedText || item.reference?.quote || '';
      return `
            <article class="document-remark-card ${item.id === input.activeRemarkId ? 'is-active' : ''}" data-remark-id="${escapeHtml(item.id)}">
              <div class="document-remark-quote" title="${escapeHtml(value)}">${escapeHtml(shortSelectionLabel(value, 54))}</div>
              <div class="document-remark-note">${escapeHtml(item.note || '无备注内容')}</div>
              <div class="document-remark-meta"><span>${escapeHtml(item.sectionTitle || '原文选区')}</span><button class="document-remark-remove" type="button" data-action="remove-remark">删除</button></div>
            </article>
          `;
    }).join('')
    : '<div class="document-remark-empty">选中正文后，可在弹窗中填写备注内容并加入这里；点击批注可回到原文位置。</div>';

  return {
    hidden: false,
    visibleRemarks,
    html: `
        <div class="document-remark-head">
          <strong>批注</strong>
          <span>${visibleRemarks.length}</span>
          <button class="document-remark-toggle" type="button" data-action="toggle-remarks-collapse" aria-label="收起或展开批注栏">${collapseLabel}</button>
        </div>
        <div class="document-remark-content">
          ${cards}
        </div>
      `
  };
}

function shortSelectionLabel(value: string, maxLength: number): string {
  const normalized = cleanText(value).replace(/\s+/g, ' ').trim();
  return normalized.length > maxLength
    ? `${normalized.slice(0, maxLength)}…`
    : normalized;
}
