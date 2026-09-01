// 文本审阅画布：渲染 Markdown Section/Block、元数据结果表和原文证据定位。

import { sanitizeInlineHtml } from '../../utils/html';
import type {
  DocumentBlock,
  DocumentCodeBlock,
  DocumentListBlock,
  DocumentTableBlock,
  MetadataEvidenceReference,
  MetadataExtractionField,
  MetadataExtractionResult,
  UploadReviewDocumentModel
} from '../../types/upload-review';

// DocumentModel 是页面宿主从 legacy 文件对象中读取的最小快照；完整模型使用 UploadReviewDocumentModel。
type CanvasDocumentModel = UploadReviewDocumentModel;
type MetadataField = MetadataExtractionField;
type MetadataExtraction = Partial<MetadataExtractionResult> & {
  fields?: MetadataField[];
};
type TableRenderer = (block: DocumentTableBlock) => HTMLElement;
type EvidenceHighlightResult = { found: boolean; quoteHighlighted: boolean };
type RenderCanvasOptions = { renderTableBlock: TableRenderer };
type RenderOutlineOptions = { activeBlockId?: string };
type MetadataRenderOptions = { activeDocumentId?: string; variant?: 'cards' | 'bars' };
type CanvasBlock = DocumentBlock;
type SerializedTable = { columns: string[]; rows: string[][]; text: string };

// V2 沉浸布局开关：由页面在共享内核加载前设置，未设置时保持 legacy 渲染，基线页面零影响。
export function isImmersiveLayout(): boolean {
  return window.UPLOAD_REVIEW_TEXT_LAYOUT === 'immersive';
}

// 等待审阅画布展开动画（max-height/opacity/transform transition）结束，
// 避免 smooth scrollIntoView 在动画期间按中间态布局定位导致跳转漂移（抽屉宿主尤其明显）。
export function settleCanvasAnimations(): Promise<unknown> {
  const canvas = document.getElementById('reviewCanvas');
  const running = canvas?.getAnimations?.()
    ?.filter(animation => animation.playState === 'running') || [];
  if (!running.length) return Promise.resolve();
  return Promise.all(running.map(animation => animation.finished.catch(() => {})));
}

function selectorValue(value = ''): string {
  if (globalThis.CSS?.escape) return globalThis.CSS.escape(String(value));
  return String(value).replace(/["\\]/g, '\\$&');
}

function escapeHtml(value = ''): string {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

// 行内 Markdown → HTML：与文档模型 stripInlineMarkdown 的处理集合保持一致（**、__、反引号）。
// 同时把 docx 转换残留在单元格/段落里的 <br> 文本还原为真实换行；
// 字面 \n（反斜杠 n）也按换行渲染，兼容上游把换行转义进文本的场景。
// 图片语法 ![alt](url) 渲染为 <img data-review-img>，由 hydrateReviewImages 处理 FastGPT 鉴权加载。
// 支持 http(s)（FastGPT/外链）与 blob:/data:image/（本地 objectURL 预览，图片文件上传本地渲染）。
const MARKDOWN_IMAGE_RE = /!\[([^\]]*)\]\(((?:https?:|blob:|data:image\/)[^)\s]+)\)/g;

/** 非沉浸模式：只把 Markdown 图片语法渲染为 <img>，其余文本保持纯文本基线。 */
export function renderInlineImagesOnly(text = ''): string {
  return sanitizeInlineHtml(escapeHtml(text).replace(MARKDOWN_IMAGE_RE, '<img data-review-img="1" src="$2" alt="$1" loading="lazy" />'));
}

export function renderInlineMarkdownHtml(text = ''): string {
  return sanitizeInlineHtml(escapeHtml(text)
    .replace(/\\n/g, '<br>')
    .replace(/&lt;br\s*\/?&gt;/gi, '<br>')
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/__([^_]+)__/g, '<strong>$1</strong>')
    .replace(MARKDOWN_IMAGE_RE, '<img data-review-img="1" src="$2" alt="$1" loading="lazy" />'));
}

// 可编辑 DOM → 行内 Markdown：renderInlineMarkdownHtml 的对称回读，保证失焦同步后 ** 标记不丢失。
// brText：表格单元格传 '<br>'，保持 docx 转换原文的 <br> 写法；段落/列表默认换行符。
function serializeInlineMarkdown(
  root: Node,
  { brText = '\n' }: { brText?: string } = {}
): string {
  // img 无 src 时的兜底：返回其内部文本（一般为空）。
  function innerOf(node: Node): string {
    return [...node.childNodes].map(walk).join('');
  }
  function walk(node: Node): string {
    if (node.nodeType === 3) return node.nodeValue || '';
    if (node.nodeType !== 1 || !(node instanceof Element)) return '';
    const tag = node.tagName.toLowerCase();
    if (tag === 'br') return brText;
    // 图片回读为 ![alt](src)：审阅画布的 Markdown 图片（FastGPT 图 / 本地 objectURL）在
    // DOM 同步时不能丢，否则文档重建后图片语法消失（渲染一次就没了）。
    if (tag === 'img') {
      const image = node as HTMLImageElement;
      const alt = image.getAttribute('alt') || '';
      const src = image.getAttribute('src') || '';
      return src ? `![${alt}](${src})` : innerOf(node);
    }
    const inner = [...node.childNodes].map(walk).join('');
    if (!inner.trim()) return tag === 'div' || tag === 'p' ? `\n${inner}` : inner;
    if (tag === 'strong' || tag === 'b') return `**${inner}**`;
    if (tag === 'em' || tag === 'i') return `*${inner}*`;
    if (tag === 'code') return `\`${inner}\``;
    if (tag === 'div' || tag === 'p') return `\n${inner}`;
    return inner;
  }
  return [...root.childNodes].map(walk).join('');
}

// 证据引用兜底匹配：沉浸画布渲染后 ** 标记不可见，去掉 inline 标记再匹配一次。
function cleanInlineMarkers(value = ''): string {
  return String(value)
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/__([^_]+)__/g, '$1')
    .replace(/`([^`]+)`/g, '$1');
}

function createEditableElement(
  tagName: string,
  block: CanvasBlock,
  className = ''
): HTMLElement {
  const element = document.createElement(tagName);
  // 沉浸模式下段落/引用渲染行内 Markdown；标题已被模型层 strip，代码块保持原样。
  // 非沉浸模式保持纯文本基线，但 Markdown 图片仍渲染为 <img>（FastGPT 索引图需在审阅页可见）。
  if (isImmersiveLayout() && (block.type === 'paragraph' || block.type === 'blockquote')) {
    element.innerHTML = renderInlineMarkdownHtml(block.text || '');
  } else if (block.type === 'paragraph' || block.type === 'blockquote') {
    element.innerHTML = renderInlineImagesOnly(block.text || '');
  } else {
    element.textContent = block.text || '';
  }
  element.contentEditable = 'true';
  element.spellcheck = false;
  element.className = ['document-block', 'editable-text', className].filter(Boolean).join(' ');
  element.dataset.blockId = block.blockId;
  element.dataset.sectionId = block.sectionId;
  element.dataset.blockType = block.type;
  element.dataset.blockContent = 'true';
  return element;
}

function renderListBlock(block: DocumentListBlock): HTMLOListElement | HTMLUListElement {
  const list = document.createElement(block.ordered ? 'ol' : 'ul');
  list.className = 'document-block md-list';
  list.dataset.blockId = block.blockId;
  list.dataset.sectionId = block.sectionId;
  list.dataset.blockType = block.type;
  const items = block.items?.length
    ? block.items
    : String(block.text || '').split('\n').filter(Boolean).map(text => ({ text, depth: 0, marker: '-' }));
  items.forEach((item, index) => {
    const row = document.createElement('li');
    if (isImmersiveLayout()) row.innerHTML = renderInlineMarkdownHtml(item.text || '');
    else row.innerHTML = renderInlineImagesOnly(item.text || '');
    row.contentEditable = 'true';
    row.spellcheck = false;
    row.className = 'editable-text';
    row.dataset.itemIndex = String(index);
    row.dataset.depth = String(item.depth || 0);
    row.dataset.marker = item.marker || (block.ordered ? `${index + 1}.` : '-');
    list.appendChild(row);
  });
  return list;
}

function renderCodeBlock(block: DocumentCodeBlock): HTMLPreElement {
  const pre = document.createElement('pre');
  pre.className = 'document-block raw-pre';
  pre.dataset.blockId = block.blockId;
  pre.dataset.sectionId = block.sectionId;
  pre.dataset.blockType = block.type;
  const code = document.createElement('code');
  code.textContent = block.text || '';
  code.contentEditable = 'true';
  code.spellcheck = false;
  code.className = 'editable-text';
  code.dataset.blockContent = 'true';
  pre.appendChild(code);
  return pre;
}

function renderBlock(block: CanvasBlock, renderTableBlock: TableRenderer): HTMLElement {
  if (block.type === 'heading') {
    const level = Math.max(1, Math.min(6, block.level || 2));
    return createEditableElement(`h${level}`, block, 'md-heading');
  }
  if (block.type === 'table') {
    const tableWrap = renderTableBlock(block);
    tableWrap.classList.add('document-block', 'document-table-block');
    tableWrap.dataset.blockId = block.blockId;
    tableWrap.dataset.sectionId = block.sectionId;
    tableWrap.dataset.blockType = block.type;
    return tableWrap;
  }
  if (block.type === 'list') return renderListBlock(block);
  if (block.type === 'blockquote') return createEditableElement('blockquote', block, 'md-blockquote');
  if (block.type === 'code') return renderCodeBlock(block);
  if (block.type === 'horizontalRule') {
    const rule = document.createElement('hr');
    rule.className = 'document-block';
    rule.dataset.blockId = block.blockId;
    rule.dataset.sectionId = block.sectionId;
    rule.dataset.blockType = block.type;
    return rule;
  }
  return createEditableElement('p', block, 'md-paragraph');
}

function blockTypeLabel(type: string = ''): string {
  return {
    heading: '标题',
    paragraph: '段落',
    list: '列表',
    table: '表格',
    blockquote: '引用',
    code: '代码',
    horizontalRule: '分隔线'
  }[type] || '内容块';
}

function blockPreview(block: CanvasBlock): string {
  if (block.type === 'table') return (block.columns || []).join(' · ') || '未命名表格';
  if (block.type === 'list') return (block.items || []).map(item => item.text).join(' · ');
  return String(block.text || '').replace(/\s+/g, ' ').trim();
}

function appendDocumentBlockRow(
  sectionNode: HTMLElement,
  block: CanvasBlock,
  renderTableBlock: TableRenderer
): HTMLDivElement {
  const row = document.createElement('div');
  row.className = 'document-block-row';
  row.dataset.blockId = block.blockId;
  row.dataset.sectionId = block.sectionId;
  row.dataset.blockType = block.type;
  row.dataset.blockOrder = String((block.order || 0) + 1);

  const content = renderBlock(block, renderTableBlock);
  if (isImmersiveLayout()) {
    // 沉浸模式：去掉 Block 序号侧槽，内容整宽排列；分隔线行收紧。
    row.classList.add('is-immersive');
    if (block.type === 'horizontalRule') row.classList.add('is-rule');
  } else {
    const indexCell = document.createElement('div');
    indexCell.className = 'document-block-index';
    indexCell.innerHTML = `<span>Block ${(block.order || 0) + 1}</span><small>${blockTypeLabel(block.type)}</small>`;
    row.appendChild(indexCell);
  }
  row.appendChild(content);
  sectionNode.appendChild(row);
  return row;
}

export function renderDocumentCanvas(
  container: HTMLElement | null,
  documentModel: CanvasDocumentModel | null | undefined,
  { renderTableBlock }: RenderCanvasOptions
): HTMLDivElement | null {
  if (!container || !documentModel) return null;
  const canvas = document.createElement('div');
  canvas.className = 'document-text-canvas document-table-canvas';
  if (isImmersiveLayout()) canvas.classList.add('is-immersive');
  canvas.dataset.documentId = documentModel.documentId;
  canvas.dataset.fileId = documentModel.fileId || documentModel.documentId;

  const blockMap = new Map<string, CanvasBlock>();
  (documentModel.blocks || []).forEach(block => {
    if (block.blockId) blockMap.set(block.blockId, block);
  });
  (documentModel.sections || []).forEach((section) => {
    const blocks = (section.blockIds || [])
      .map(blockId => blockMap.get(blockId))
      .filter((block): block is CanvasBlock => Boolean(block));
    if (!blocks.length) return;
    const sectionNode = document.createElement('section');
    sectionNode.className = `document-section${section.virtual ? ' is-virtual' : ''}`;
    sectionNode.dataset.sectionId = section.sectionId;
    sectionNode.dataset.sectionLevel = String(section.level || 0);
    sectionNode.dataset.headingPath = (section.headingPath || []).join(' / ');

    const headingBlock = blocks.find(block => block.type === 'heading');
    // 仅当该 section 有真实标题（文档 heading）才渲染 section 头。
    // 无标题的 virtual 根壳直接渲染正文内容。
    if (headingBlock) {
      const sectionHead = document.createElement('div');
      sectionHead.className = 'document-section-head';
      sectionHead.dataset.sectionId = section.sectionId;
      sectionHead.dataset.action = 'focus-outline-section';
      const sectionTitle = document.createElement('strong');
      sectionTitle.className = 'document-section-title';
      sectionTitle.textContent = section.title || '文档正文';
      sectionHead.appendChild(sectionTitle);
      sectionHead.dataset.blockId = headingBlock.blockId;
      sectionHead.dataset.blockType = headingBlock.type;
      sectionTitle.contentEditable = 'true';
      sectionTitle.spellcheck = false;
      sectionTitle.dataset.blockContent = 'true';
      sectionTitle.dataset.blockId = headingBlock.blockId;
      sectionTitle.dataset.sectionId = headingBlock.sectionId;
      sectionNode.appendChild(sectionHead);
    }

    blocks.forEach(block => {
      // 标题已经作为 Section 行展示，避免画布中重复出现标题。
      if (block === headingBlock) return;
      appendDocumentBlockRow(sectionNode, block, renderTableBlock);
    });
    canvas.appendChild(sectionNode);
  });

  container.appendChild(canvas);
  return canvas;
}

export function renderDocumentOutline(
  container: HTMLElement | null,
  documentModel: CanvasDocumentModel | null | undefined,
  { activeBlockId = '' }: RenderOutlineOptions = {}
): HTMLElement | null {
  if (!container) return null;
  container.innerHTML = '';
  if (!documentModel) return null;
  const immersive = isImmersiveLayout();
  container.classList.toggle('is-feishu', immersive);

  const documentTitle = document.createElement('div');
  documentTitle.className = 'document-outline-title';
  documentTitle.textContent = documentModel.fileName || '文档正文';
  documentTitle.title = documentModel.fileName || '';
  container.appendChild(documentTitle);
  // 切换文档/重渲染目录时重置内部滚动，避免复用上一次 scrollTop 导致首行被裁掉一半。
  container.scrollTop = 0;
  requestAnimationFrame(() => { container.scrollTop = 0; });

  const blockMap = new Map<string, CanvasBlock>();
  (documentModel.blocks || []).forEach(block => {
    if (block.blockId) blockMap.set(block.blockId, block);
  });
  (documentModel.sections || []).forEach((section, sectionIndex) => {
    const sectionItem = document.createElement('div');
    sectionItem.className = 'document-outline-section';
    sectionItem.dataset.sectionId = section.sectionId;
    sectionItem.style.setProperty('--outline-level', String(Math.max(0, section.level || 0)));

    const sectionButton = document.createElement('button');
    sectionButton.type = 'button';
    sectionButton.className = 'document-outline-section-button';
    sectionButton.dataset.action = 'focus-outline-section';
    sectionButton.dataset.documentId = documentModel.documentId;
    sectionButton.dataset.sectionId = section.sectionId;
    sectionButton.style.setProperty('--outline-level', String(Math.max(0, section.level || 0)));
    const sectionIndexNode = document.createElement('span');
    sectionIndexNode.className = 'outline-index';
    sectionIndexNode.textContent = String(sectionIndex + 1).padStart(2, '0');
    const sectionLabelNode = document.createElement('span');
    sectionLabelNode.className = 'outline-label';
    sectionLabelNode.textContent = section.title || '文档正文';
    sectionButton.append(sectionIndexNode, sectionLabelNode);
    sectionItem.appendChild(sectionButton);

    // 沉浸模式：仿飞书目录只列章节标题，段落/分隔线等内容块不进入目录。
    if (immersive) {
      container.appendChild(sectionItem);
      return;
    }

    const blocksNode = document.createElement('div');
    blocksNode.className = 'document-outline-blocks';
    (section.blockIds || [])
      .map(blockId => blockMap.get(blockId))
      .filter((block): block is CanvasBlock => Boolean(block))
      .forEach(block => {
      const blockButton = document.createElement('button');
      blockButton.type = 'button';
      blockButton.className = `document-outline-block${block.blockId === activeBlockId ? ' is-active' : ''}`;
      blockButton.dataset.action = 'focus-outline-block';
      blockButton.dataset.documentId = documentModel.documentId;
      blockButton.dataset.sectionId = block.sectionId;
      blockButton.dataset.blockId = block.blockId;
      const blockTypeNode = document.createElement('span');
      blockTypeNode.className = 'outline-block-type';
      blockTypeNode.textContent = blockTypeLabel(block.type);
      const blockTextNode = document.createElement('span');
      blockTextNode.className = 'outline-block-text';
      blockTextNode.textContent = blockPreview(block) || '空白块';
      blockButton.append(blockTypeNode, blockTextNode);
      blocksNode.appendChild(blockButton);

      if (block.type === 'table' && block.columns?.length) {
        const columns = document.createElement('div');
        columns.className = 'document-outline-columns';
        block.columns.forEach((column, columnIndex) => {
          const columnItem = document.createElement('span');
          columnItem.textContent = `列 ${columnIndex + 1} · ${column || `字段${columnIndex + 1}`}`;
          columns.appendChild(columnItem);
        });
        blocksNode.appendChild(columns);
      }
    });
    sectionItem.appendChild(blocksNode);
    container.appendChild(sectionItem);
  });
  return container;
}

function snapshotTable(table: HTMLTableElement): SerializedTable {
  // 沉浸模式单元格渲染过行内 Markdown 与 <br>，回读时序列化还原，保证 ** 和 <br> 原文不丢失。
  const immersive = isImmersiveLayout();
  const readCell = (cell: Element): string => immersive
    ? serializeInlineMarkdown(cell, { brText: '<br>' }).trim()
    : cell.textContent.trim();
  const columns = [...table.querySelectorAll('.original-head th, .original-head td')]
    .filter(cell => !cell.classList.contains('control-cell'))
    .map(readCell);
  const rowOffset = table.querySelector('.key-row') ? 2 : 1;
  const rows = [...table.rows].slice(rowOffset).map(row =>
    columns.map((_, columnIndex) => {
      const cell = row.cells[columnIndex];
      return cell ? readCell(cell) : '';
    })
  );
  return {
    columns,
    rows,
    text: [columns.join(' | '), ...rows.map(row => row.join(' | '))].join('\n')
  };
}

export function snapshotDocumentBlocks(
  container: HTMLElement | null,
  documentModel: CanvasDocumentModel | null | undefined
): CanvasBlock[] {
  if (!container || !documentModel) return documentModel?.blocks || [];
  return (documentModel.blocks || []).map(block => {
    const root = container.querySelector<HTMLElement>(`[data-block-id="${selectorValue(block.blockId)}"]`);
    if (!root) return { ...block };
    const rendered: HTMLElement = root.classList.contains('document-block')
      ? root
      : root.querySelector<HTMLElement>('.document-block[data-block-id]') || root;
    if (block.type === 'table') {
      const table = rendered.querySelector<HTMLTableElement>('table') || root.querySelector<HTMLTableElement>('table');
      return table ? { ...block, ...snapshotTable(table) } : { ...block };
    }
    const immersive = isImmersiveLayout();
    if (block.type === 'list') {
      const items = [...rendered.querySelectorAll<HTMLElement>(':scope > li')].map((item, index) => ({
        depth: Number(item.dataset.depth || 0),
        marker: item.dataset.marker || (block.ordered ? `${index + 1}.` : '-'),
        // 沉浸模式列表渲染过行内 Markdown，回读时序列化还原 ** 标记；非沉浸保留图片语法。
        text: (immersive ? serializeInlineMarkdown(item) : contentTextWithImages(item)).trim()
      }));
      return { ...block, items, text: items.map(item => item.text).join('\n') };
    }
    if (block.type === 'horizontalRule') return { ...block };
    const content: HTMLElement | null = rendered.matches('[data-block-content]')
      ? rendered
      : rendered.querySelector<HTMLElement>('[data-block-content]') || root.querySelector<HTMLElement>('[data-block-content]');
    if (immersive && (block.type === 'paragraph' || block.type === 'blockquote') && content) {
      return { ...block, text: serializeInlineMarkdown(content).trim() };
    }
    // 非沉浸：纯文本回读，但保留 <img data-review-img> 的图片语法（FastGPT 图 / 本地 objectURL），
    // 避免 DOM 同步后文档重建丢图。
    return { ...block, text: (content ? contentTextWithImages(content) : (rendered.innerText || '')).trim() };
  });
}

/** 取 content 的可见文本，并把 <img data-review-img> 替换为 ![alt](src) 保留图片语法。 */
function contentTextWithImages(content: HTMLElement): string {
  const clone = content.cloneNode(true) as HTMLElement;
  clone.querySelectorAll('img[data-review-img]').forEach(img => {
    const alt = img.getAttribute('alt') || '';
    const src = img.getAttribute('src') || '';
    img.replaceWith(document.createTextNode(src ? `![${alt}](${src})` : ''));
  });
  return clone.innerText || clone.textContent || '';
}

function valueText(value: unknown): string {
  if (value == null) return '';
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') return String(value);
  try { return JSON.stringify(value); }
  catch { return String(value); }
}

function statusText(field: MetadataField): string {
  if (field.status === 'pending' || !String(field.normalizedValue ?? field.value ?? '').trim()) return '待提取';
  if (field.status === 'needs_review') return '待确认';
  if (field.manuallyRevised) return '人工修订';
  return '已识别';
}

function statusClass(field: MetadataField): string {
  if (field.status === 'pending' || !String(field.normalizedValue ?? field.value ?? '').trim()) return 'is-pending';
  if (field.status === 'needs_review') return 'needs-review';
  return 'is-valid';
}

function preferredEvidence(field: MetadataField): MetadataEvidenceReference | null {
  return field.evidence.find(item => item.valid) || field.evidence[0] || null;
}

export function renderMetadataReviewTable(
  container: HTMLElement | null,
  extraction: MetadataExtraction = {},
  { activeDocumentId = '', variant }: MetadataRenderOptions = {}
): HTMLElement | null {
  if (!container) return null;
  const fields = Array.isArray(extraction.fields) ? extraction.fields : [];
  const panel = document.createElement('section');
  panel.className = 'metadata-review-panel';
  panel.dataset.metadataReview = 'true';

  const head = document.createElement('div');
  head.className = 'metadata-review-head';
  const titleWrap = document.createElement('div');
  const title = document.createElement('h3');
  title.textContent = '元数据';
  const hint = document.createElement('p');
  hint.textContent = '字段名来自当前 Agent；机器人回传后填入 value，也可选中正文生成临时标签并拖入字段，点击来源可定位原文。';
  titleWrap.append(title, hint);
  const summary = document.createElement('span');
  summary.className = 'metadata-review-summary';
  const filledCount = Number.isFinite(Number(extraction.filledFieldCount))
    ? Number(extraction.filledFieldCount)
    : fields.filter(field => String(field.normalizedValue ?? field.value ?? '').trim()).length;
  const pendingCount = Number.isFinite(Number(extraction.pendingFieldCount))
    ? Number(extraction.pendingFieldCount)
    : fields.filter(field => !String(field.normalizedValue ?? field.value ?? '').trim()).length;
  summary.textContent = `${filledCount} 条已填 · ${pendingCount} 条待提取`;
  head.append(titleWrap, summary);
  panel.appendChild(head);

  if (!fields.length) {
    const empty = document.createElement('div');
    empty.className = 'metadata-review-empty';
    empty.textContent = '当前 Agent 尚未提供字段定义。';
    panel.appendChild(empty);
    container.appendChild(panel);
    return panel;
  }

  // 长条标签布局（图片场景 / 统一元数据视图）：一行行标签条（标签名 + 值 + 来源证据 + 置信度 + 状态）。
  // 编辑与来源定位协议与表格/卡片模式完全一致（data-metadata-value + focus-evidence）。
  if (variant === 'bars') {
    panel.classList.add('is-bars');
    const bars = document.createElement('div');
    bars.className = 'metadata-bars';
    fields.forEach((field, fieldIndex) => {
      const evidence = preferredEvidence(field);
      const evidenceIndex = evidence ? (field.evidence || []).indexOf(evidence) : -1;
      const bar = document.createElement('div');
      bar.className = `metadata-bar ${statusClass(field)}${evidence?.documentId === activeDocumentId ? ' is-active-document' : ''}`;
      bar.dataset.fieldIndex = String(fieldIndex);
      bar.dataset.fieldId = field.fieldId || '';
      bar.dataset.fieldKey = field.key || '';
      bar.dataset.hasEvidence = evidence ? 'true' : 'false';
      bar.dataset.evidenceIndex = evidenceIndex >= 0 ? String(evidenceIndex) : '';

      const label = document.createElement('span');
      label.className = 'metadata-bar-label';
      label.textContent = field.label || field.key || '未命名字段';
      label.title = field.key ? `${field.label || field.key}（${field.key}）` : '';

      const fieldValue = valueText(field.normalizedValue ?? field.value);
      const value = document.createElement('div');
      value.textContent = fieldValue;
      value.contentEditable = 'true';
      value.spellcheck = false;
      value.className = 'metadata-bar-value metadata-value-cell';
      value.dataset.metadataValue = String(fieldIndex);
      value.dataset.placeholder = fieldValue ? '' : '等待提取';

      const meta = document.createElement('div');
      meta.className = 'metadata-bar-meta';
      if (evidence) {
        const jump = document.createElement('button');
        jump.type = 'button';
        jump.className = 'metadata-source-jump';
        jump.dataset.action = 'focus-evidence';
        jump.dataset.fieldIndex = String(fieldIndex);
        jump.dataset.evidenceIndex = String(evidenceIndex);
        jump.textContent = `来源 ${evidence.fileName || '原文'}`;
        jump.title = evidence.valid
          ? `${evidence.fileName || '原文'}：${evidence.quote || ''}`
          : (evidence.validationMessage || '来源证据待确认');
        meta.appendChild(jump);
      } else {
        const none = document.createElement('span');
        none.className = 'metadata-bar-nosource';
        none.textContent = '暂无来源';
        meta.appendChild(none);
      }
      const confidence = document.createElement('span');
      confidence.className = 'metadata-bar-confidence';
      confidence.textContent = field.confidence == null ? '' : `置信度 ${Math.round(Number(field.confidence) * 100)}%`;
      meta.appendChild(confidence);

      const status = document.createElement('span');
      status.className = `metadata-status ${statusClass(field)}`;
      status.textContent = statusText(field);

      bar.append(label, value, meta, status);
      bars.appendChild(bar);
    });
    panel.appendChild(bars);
    container.appendChild(panel);
    return panel;
  }

  // 沉浸模式：要素卡片网格替代六列表格；编辑与来源定位协议与表格模式完全一致。
  if (isImmersiveLayout()) {
    panel.classList.add('is-cards');
    const grid = document.createElement('div');
    grid.className = 'metadata-card-grid';
    fields.forEach((field, fieldIndex) => {
      const evidence = preferredEvidence(field);
      const evidenceIndex = evidence ? (field.evidence || []).indexOf(evidence) : -1;
      const card = document.createElement('div');
      card.className = `metadata-card ${statusClass(field)}${evidence?.documentId === activeDocumentId ? ' is-active-document' : ''}`;
      card.dataset.fieldIndex = String(fieldIndex);
      card.dataset.fieldId = field.fieldId || '';
      card.dataset.fieldKey = field.key || '';
      card.dataset.hasEvidence = evidence ? 'true' : 'false';
      card.dataset.evidenceIndex = evidenceIndex >= 0 ? String(evidenceIndex) : '';

      const top = document.createElement('div');
      top.className = 'metadata-card-top';
      const label = document.createElement('span');
      label.className = 'metadata-card-label';
      label.textContent = field.label || field.key || '未命名字段';
      label.title = field.key ? `${field.label || field.key}（${field.key}）` : '';
      const badge = document.createElement('span');
      badge.className = `metadata-status ${statusClass(field)}`;
      badge.textContent = statusText(field);
      top.append(label, badge);

      const fieldValue = valueText(field.normalizedValue ?? field.value);
      const value = document.createElement('div');
      value.textContent = fieldValue;
      value.contentEditable = 'true';
      value.spellcheck = false;
      value.className = 'metadata-card-value metadata-value-cell';
      value.dataset.metadataValue = String(fieldIndex);
      value.dataset.placeholder = fieldValue ? '' : '等待提取';

      const foot = document.createElement('div');
      foot.className = 'metadata-card-foot';
      if (evidence) {
        const jump = document.createElement('button');
        jump.type = 'button';
        jump.className = 'metadata-source-jump';
        jump.dataset.action = 'focus-evidence';
        jump.dataset.fieldIndex = String(fieldIndex);
        jump.dataset.evidenceIndex = String(evidenceIndex);
        jump.textContent = '来源定位';
        jump.title = evidence.valid
          ? `${evidence.fileName || '原文'}：${evidence.quote || ''}`
          : (evidence.validationMessage || '来源证据待确认');
        foot.appendChild(jump);
      } else {
        const none = document.createElement('span');
        none.className = 'metadata-card-nosource';
        none.textContent = '暂无来源';
        foot.appendChild(none);
      }
      const confidence = document.createElement('span');
      confidence.className = 'metadata-card-confidence';
      confidence.textContent = field.confidence == null ? '' : `置信度 ${Math.round(Number(field.confidence) * 100)}%`;
      foot.appendChild(confidence);

      card.append(top, value, foot);
      grid.appendChild(card);
    });
    panel.appendChild(grid);
    container.appendChild(panel);
    return panel;
  }

  const wrap = document.createElement('div');
  wrap.className = 'metadata-review-table-wrap';
  const table = document.createElement('table');
  table.className = 'metadata-review-table';
  const headRow = table.createTHead().insertRow();
  ['标准字段', '提取值', '来源文件', '原文证据', '置信度', '状态'].forEach(label => {
    const cell = document.createElement('th');
    cell.textContent = label;
    headRow.appendChild(cell);
  });
  const body = table.createTBody();

  fields.forEach((field, fieldIndex) => {
    const evidence = preferredEvidence(field);
    const evidenceIndex = evidence ? (field.evidence || []).indexOf(evidence) : -1;
    const row = body.insertRow();
    row.dataset.fieldIndex = String(fieldIndex);
    row.dataset.fieldId = field.fieldId || '';
    row.dataset.fieldKey = field.key || '';
    row.dataset.hasEvidence = evidence ? 'true' : 'false';
    row.dataset.evidenceIndex = evidenceIndex >= 0 ? String(evidenceIndex) : '';
    row.className = evidence?.documentId === activeDocumentId ? 'is-active-document' : '';

    const labelCell = row.insertCell();
    const label = document.createElement('strong');
    label.textContent = field.label || field.key || '未命名字段';
    const key = document.createElement('code');
    key.textContent = field.key || '—';
    labelCell.append(label, key);

    const valueCell = row.insertCell();
    const fieldValue = valueText(field.normalizedValue ?? field.value);
    valueCell.textContent = fieldValue;
    valueCell.contentEditable = 'true';
    valueCell.spellcheck = false;
    valueCell.className = 'metadata-value-cell';
    valueCell.dataset.metadataValue = String(fieldIndex);
    valueCell.dataset.placeholder = fieldValue ? '' : '等待提取';

    const sourceCell = row.insertCell();
    if (evidence) {
      const jump = document.createElement('button');
      jump.type = 'button';
      jump.className = 'metadata-source-jump';
      jump.dataset.action = 'focus-evidence';
      jump.dataset.fieldIndex = String(fieldIndex);
      jump.dataset.evidenceIndex = String((field.evidence || []).indexOf(evidence));
      jump.textContent = evidence.fileName || '定位原文';
      jump.title = evidence.valid ? '切换文件并定位原文' : (evidence.validationMessage || '来源证据待确认');
      sourceCell.appendChild(jump);
    } else {
      sourceCell.textContent = '未提供';
    }

    const quoteCell = row.insertCell();
    quoteCell.textContent = evidence?.quote || evidence?.validationMessage || '无有效原文证据';
    quoteCell.className = evidence?.valid ? '' : 'is-invalid-evidence';

    const confidenceCell = row.insertCell();
    confidenceCell.textContent = field.confidence == null ? '—' : `${Math.round(Number(field.confidence) * 100)}%`;

    const statusCell = row.insertCell();
    const badge = document.createElement('span');
    badge.className = `metadata-status ${statusClass(field)}`;
    badge.textContent = statusText(field);
    statusCell.appendChild(badge);
  });

  wrap.appendChild(table);
  panel.appendChild(wrap);
  container.appendChild(panel);
  return panel;
}

export function syncMetadataValueFromCell(
  cell: HTMLElement | null,
  extraction: MetadataExtraction
): boolean {
  const fieldIndex = Number(cell?.dataset?.metadataValue);
  const field = extraction.fields?.[fieldIndex];
  if (!field || !Number.isInteger(fieldIndex)) return false;
  const value = cell?.innerText.trim() || '';
  field.value = value;
  field.normalizedValue = value;
  field.manuallyRevised = true;
  if (field.evidence?.some(item => item.valid)) field.status = 'confirmed';
  return true;
}

function buildTextRange(root: Element | null, quote: unknown): Range | null {
  const target = String(quote || '');
  if (!root || !target) return null;
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      return node.nodeValue ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT;
    }
  });
  const nodes: Array<{ node: Text; start: number; end: number }> = [];
  let text = '';
  while (walker.nextNode()) {
    const node = walker.currentNode;
    if (!(node instanceof Text) || !node.nodeValue) continue;
    nodes.push({ node, start: text.length, end: text.length + node.nodeValue.length });
    text += node.nodeValue;
  }
  let matched = target;
  let start = text.indexOf(matched);
  if (start < 0) {
    // 精确匹配失败时，去掉引用中的 inline 标记再试一次（沉浸画布不渲染 ** 符号）。
    const cleaned = cleanInlineMarkers(target);
    if (cleaned && cleaned !== target) {
      matched = cleaned;
      start = text.indexOf(matched);
    }
  }
  if (start < 0) return null;
  const end = start + matched.length;
  const startNode = nodes.find(item => start >= item.start && start < item.end);
  const endNode = [...nodes].reverse().find(item => end > item.start && end <= item.end);
  if (!startNode || !endNode) return null;
  const range = document.createRange();
  range.setStart(startNode.node, start - startNode.start);
  range.setEnd(endNode.node, end - endNode.start);
  return range;
}

export function applyMetadataEvidenceMarkers(
  container: HTMLElement | null,
  extraction: MetadataExtraction = {},
  { activeDocumentId = '' }: MetadataRenderOptions = {}
): { blockCount: number; quoteCount: number } {
  if (!container) return { blockCount: 0, quoteCount: 0 };
  const fields = Array.isArray(extraction.fields) ? extraction.fields : [];
  let blockCount = 0;
  fields.forEach(field => {
    (field.evidence || []).forEach(reference => {
      if (!reference?.blockId || reference.valid === false) return;
      if (activeDocumentId && reference.documentId && reference.documentId !== activeDocumentId) return;
      const block = container.querySelector(`[data-block-id="${selectorValue(reference.blockId)}"]`);
      if (!block) return;
      block.classList.add('has-metadata-evidence');
      block.closest('.document-block-row, .document-section-head, .document-section')?.classList.add('has-metadata-evidence');
      blockCount += 1;
    });
  });
  return { blockCount, quoteCount: 0 };
}

export function clearEvidenceHighlight(container: Element | null): void {
  container?.querySelectorAll('.evidence-block-focus').forEach(node => node.classList.remove('evidence-block-focus'));
  if (globalThis.CSS?.highlights) globalThis.CSS.highlights.delete('metadata-evidence');
  const selection = globalThis.getSelection?.();
  if (selection && selection.rangeCount) selection.removeAllRanges();
}

export function highlightEvidence(
  container: HTMLElement | null,
  reference: MetadataEvidenceReference = {}
): EvidenceHighlightResult {
  if (!container || !reference.blockId) return { found: false, quoteHighlighted: false };
  clearEvidenceHighlight(container);
  const block = container.querySelector(`[data-block-id="${selectorValue(reference.blockId)}"]`);
  if (!block) return { found: false, quoteHighlighted: false };
  block.classList.add('evidence-block-focus');
  // 等画布展开动画结束后再定位，避免目标位置漂移。
  settleCanvasAnimations().then(() => {
    block.scrollIntoView({ behavior: 'smooth', block: 'center' });
  });
  const range = buildTextRange(block, reference.quote || '');
  if (range && globalThis.Highlight && globalThis.CSS?.highlights) {
    globalThis.CSS.highlights.set('metadata-evidence', new globalThis.Highlight(range));
    return { found: true, quoteHighlighted: true };
  }
  if (range) {
    const selection = globalThis.getSelection?.();
    selection?.removeAllRanges();
    selection?.addRange(range);
    return { found: true, quoteHighlighted: true };
  }
  return { found: true, quoteHighlighted: false };
}
