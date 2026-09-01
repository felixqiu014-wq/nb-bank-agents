import DOMPurify from 'dompurify';

const RICH_TEXT_TAGS = [
  'p', 'br', 'strong', 'b', 'em', 'i', 's', 'code', 'pre', 'blockquote',
  'ul', 'ol', 'li', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'a', 'table',
  'thead', 'tbody', 'tfoot', 'tr', 'th', 'td', 'hr', 'span', 'mark', 'sup'
];

const DOM_TEMPLATE_TAGS = [
  ...RICH_TEXT_TAGS,
  'div', 'section', 'article', 'aside', 'small', 'label', 'input', 'button',
  'select', 'option', 'textarea', 'form', 'img', 'mark', 'sup'
];

const DOM_TEMPLATE_ATTRS = [
  'id', 'class', 'style', 'title', 'role', 'tabindex', 'type', 'value', 'name',
  'placeholder', 'draggable', 'contenteditable', 'spellcheck', 'hidden', 'disabled',
  'checked', 'selected', 'href', 'src', 'alt', 'target', 'rel', 'border', 'colspan',
  'rowspan', 'width', 'height', 'aria-label', 'aria-live', 'aria-modal', 'aria-hidden'
];

/** 清洗 AI / Markdown 等不可信富文本；事件属性、脚本和危险协议会被移除。 */
export function sanitizeRichHtml(value: unknown): string {
  return DOMPurify.sanitize(String(value ?? ''), {
    ALLOWED_TAGS: RICH_TEXT_TAGS,
    ALLOWED_ATTR: ['href', 'title', 'target', 'rel', 'class'],
    ALLOW_DATA_ATTR: false
  });
}

/** 清洗由受控模板生成、但包含外部业务值的 DOM 片段。 */
export function sanitizeDomTemplateHtml(value: unknown): string {
  return DOMPurify.sanitize(String(value ?? ''), {
    ALLOWED_TAGS: DOM_TEMPLATE_TAGS,
    ALLOWED_ATTR: DOM_TEMPLATE_ATTRS,
    ALLOW_DATA_ATTR: true
  });
}

/** 清洗表格片段时保留浏览器要求的 table / section / row 层级。 */
export function sanitizeTableSectionHtml(value: unknown, section: 'thead' | 'tbody' | 'tfoot' = 'tbody'): string {
  const clean = DOMPurify.sanitize(
    `<table><${section}>${String(value ?? '')}</${section}></table>`,
    {
      ALLOWED_TAGS: DOM_TEMPLATE_TAGS,
      ALLOWED_ATTR: DOM_TEMPLATE_ATTRS,
      ALLOW_DATA_ATTR: true
    }
  );
  const template = document.createElement('template');
  template.innerHTML = clean;
  return template.content.querySelector(section)?.innerHTML || '';
}

/** 仅允许项目内部行内 Markdown 生成的格式标签（含审阅画布的 Markdown 图片，允许 http(s)/blob 本地预览）。 */
export function sanitizeInlineHtml(value: unknown): string {
  return DOMPurify.sanitize(String(value ?? ''), {
    ALLOWED_TAGS: ['br', 'strong', 'b', 'em', 'i', 'code', 'img'],
    ALLOWED_ATTR: ['src', 'alt', 'data-review-img'],
    ALLOW_DATA_ATTR: true,
    // DOMPurify 默认只放行 http(s)/mailto/data；本地 objectURL（blob:）需显式加入。
    ALLOWED_URI_REGEXP: /^(?:(?:https?|mailto|blob|data):|[^a-z]|[a-z+.-]+(?:[^a-z+.-:]|$))/i
  });
}
