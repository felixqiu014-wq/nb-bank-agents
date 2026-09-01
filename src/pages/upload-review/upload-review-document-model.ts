// 文本类文件审阅模型：统一 FastGPT 返回、Markdown 结构索引和元数据证据协议。
// 该模块只接收普通值；来自 Workflow、localStorage 的 unknown 在这里先归一化。

import { cleanText } from '../../utils/text';
import { isRecord, stringValue } from '../../utils/coerce';
import type {
  DocumentBlock,
  DocumentListBlock,
  DocumentListItem,
  DocumentImageMarker,
  DocumentModelOptions,
  DocumentModelSource,
  DocumentSection,
  DocumentSourceRange,
  DocumentTableBlock,
  MetadataEvidenceReference,
  MetadataExtractionField,
  MetadataExtractionResult,
  MetadataSchema,
  MetadataSchemaField,
  UploadReviewDocumentModel,
  WorkflowDocumentPayload,
  WorkflowDocumentPayloadFallback
} from '../../types/upload-review';

const DEFAULT_CHUNK_SIZE = 6000;
type UnknownRecord = Record<string, unknown>;
type MetadataFieldInput = UnknownRecord;
type SchemaFieldRecord = MetadataSchemaField & UnknownRecord;

function firstString(record: UnknownRecord, keys: string[]): string {
  for (const key of keys) {
    const value = record[key];
    if (value !== undefined && value !== null && String(value).trim()) return String(value);
  }
  return '';
}

export function normalizeDocumentMarkdown(value: unknown = ''): string {
  return cleanText(stringValue(value))
    // FastGPT/AI 工作流返回的正文常把换行转义成字面 \\n，先还原为真实换行，否则无法切分段落。
    .replace(/\\n/g, '\n')
    .replace(/\r\n?/g, '\n')
    .replace(/-*\s*CUSTOM_SPLIT_SIGN\s*-*/g, '\n\n')
    .replace(/\|\s*\n\s*\|/g, '|\n|')
    .replace(/\n{3,}/g, '\n\n');
}

function parseStructuredText(value: unknown): unknown | null {
  const text = stringValue(value).trim();
  if (!text || !/^[\[{]/.test(text)) return null;
  try {
    return JSON.parse(text) as unknown;
  } catch {
    const rows = text.split(/\n+/).map(row => row.trim()).filter(Boolean);
    if (rows.length < 2) return null;
    const parsed: unknown[] = [];
    for (const row of rows) {
      if (!/^[\[{]/.test(row)) return null;
      try {
        parsed.push(JSON.parse(row) as unknown);
      } catch {
        return null;
      }
    }
    return parsed;
  }
}

function hasDocumentSource(record: UnknownRecord): boolean {
  return Boolean(firstString(record, ['fileName', 'filename', 'name', 'url', 'previewUrl']));
}

/** 从一份文档 Markdown 中提取并去重图片 URL，保留 MinIO/远程地址而不是只依赖 blob 预览。 */
export function extractDocumentImageUrls(markdown = '', source: DocumentModelSource = {}): string[] {
  const urls: string[] = [];
  const seen = new Set<string>();
  const add = (value: unknown): void => {
    const url = String(value || '').trim();
    // imageUrls 只保存服务端可访问地址；blob/data 仅用于浏览器预览，不能进入模型协议。
    if (!/^https?:\/\//i.test(url) || seen.has(url)) return;
    seen.add(url);
    urls.push(url);
  };
  (source.imageUrls || []).forEach(add);
  const imagePattern = /!\[[^\]]*\]\((https?:\/\/[^)\s]+|blob:[^)\s]+|data:image\/[^)\s]+)/gi;
  let match: RegExpExecArray | null;
  while ((match = imagePattern.exec(markdown)) !== null) add(match[1]);
  const previewUrl = source.previewUrl || source.url || '';
  if (/^(?:https?:|blob:|data:image\/)/i.test(previewUrl)
    && (/(?:png|jpe?g|webp|bmp|gif)(?:[?#]|$)/i.test(previewUrl) || /^image\//i.test(source.fileType || ''))) {
    add(previewUrl);
  }
  return urls;
}

function buildImageMarkers(
  markdown: string,
  source: DocumentModelSource,
  documentId: string,
  sections: DocumentSection[],
  blocks: DocumentBlock[]
): DocumentImageMarker[] {
  const markers: DocumentImageMarker[] = [];
  const seen = new Set<string>();
  const add = (alt: string, rawUrl: string, supplied?: Partial<DocumentImageMarker>): void => {
    const url = /^https?:\/\//i.test(rawUrl) ? rawUrl : '';
    const filename = String(supplied?.filename || alt || rawUrl.split(/[/?#]/).pop() || 'image').trim() || 'image';
    // 解析结果可能同时带 Markdown 预览和显式 imageMarker；显式标记优先，避免同一图片重复。
    if (!supplied && markers.some(marker => marker.filename === filename)) return;
    const key = supplied?.imageId || (url ? `url:${url}` : `${filename}:${rawUrl}`);
    if (seen.has(key)) return;
    seen.add(key);
    const block = blocks.find(item => String(item.text || '').includes(rawUrl) || (alt && String(item.text || '').includes(alt)));
    // 重新构建合并文档时，传入的 marker 可能仍携带源文档 sectionId；
    // 只有当前模型存在该 ID 才复用，否则按图片所在 block 重新关联到当前 Section。
    const suppliedSection = sections.find(item => item.sectionId === supplied?.sectionId);
    const section = suppliedSection || sections.find(item => item.sectionId === block?.sectionId) || sections[0];
    const contextText = section
      ? blocks.filter(item => section.blockIds.includes(item.blockId || '')).map(item => String(item.text || '')).join('\n')
      : '';
    markers.push({
      imageId: supplied?.imageId || `image-${documentId}-${markers.length + 1}`,
      type: 'image',
      url: supplied?.url || url,
      filename,
      sectionId: section?.sectionId || '',
      headingPath: section?.headingPath || [],
      contextText: supplied?.contextText || contextText,
      uploadStatus: supplied?.uploadStatus || (url ? 'ready' : 'pending')
    });
  };
  (source.imageMarkers || []).forEach(marker => add(marker.filename, marker.url, marker));
  const imagePattern = /!\[([^\]]*)\]\(([^)\s]+)\)/gi;
  let match: RegExpExecArray | null;
  while ((match = imagePattern.exec(markdown)) !== null) add(match[1] || '', match[2] || '');
  return markers;
}

/** 反转义 FastGPT 工作流字符串（\n、\"、\\ 等）。 */
export function decodeWorkflowString(value: string): string {
  return String(value || '')
    .replace(/\\n/g, '\n')
    .replace(/\\r/g, '\r')
    .replace(/\\t/g, '\t')
    .replace(/\\"/g, '"')
    .replace(/\\\//g, '/')
    .replace(/\\\\/g, '\\');
}

/**
 * 容错解析 FastGPT 工作流的 [{filename,url,text}] 载荷：
 * 当 text 字段含未转义引号 / 换行导致 JSON.parse 失败时，用正则提取每对 filename/text，
 * 避免把整段 JSON 骨架当正文渲染（review 页历史遗留的"filename/url 残留"）。
 */
export function looseParseWorkflowPayloadList(raw: string): WorkflowDocumentPayload[] {
  const payloads: WorkflowDocumentPayload[] = [];
  const itemRe = /\{\s*"filename"\s*:\s*"((?:[^"\\]|\\.)*)"[\s\S]*?"text"\s*:\s*"((?:[^"\\]|\\.)*)"[\s\S]*?\}/g;
  let match: RegExpExecArray | null;
  while ((match = itemRe.exec(String(raw || ''))) !== null) {
    const markdown = normalizeDocumentMarkdown(decodeWorkflowString(match[2] || '')).trim();
    if (!markdown) continue;
    payloads.push({
      fileName: decodeWorkflowString(match[1] || '').trim(),
      previewUrl: '',
      sourceKey: '',
      markdown
    });
  }
  return payloads;
}

/**
 * 把 Workflow 中的字符串、JSON 字符串、对象或嵌套数组统一还原成文档正文候选。
 * fallback 用于旧版 Workflow 只返回正文、不返回 filename/url 的情况。
 */
export function extractWorkflowDocumentPayloads(
  value: unknown,
  fallback: WorkflowDocumentPayloadFallback = {}
): WorkflowDocumentPayload[] {
  const payloads: WorkflowDocumentPayload[] = [];
  const visited = new Set<object>();
  const fallbackRecord: UnknownRecord = { ...fallback };

  const pushPayload = (text: unknown, source: UnknownRecord = {}): void => {
    const markdown = normalizeDocumentMarkdown(text).trim();
    if (!markdown) return;
    payloads.push({
      fileName: firstString(source, ['fileName', 'filename', 'name'])
        || firstString(fallbackRecord, ['fileName', 'filename', 'name']),
      previewUrl: firstString(source, ['previewUrl', 'url'])
        || firstString(fallbackRecord, ['previewUrl', 'url']),
      sourceKey: firstString(source, ['sourceKey', 'key'])
        || firstString(fallbackRecord, ['sourceKey', 'key']),
      markdown
    });
  };

  const walk = (
    node: unknown,
    inherited: UnknownRecord = fallbackRecord,
    allowPlainText = true
  ): void => {
    if (typeof node === 'string') {
      const parsed = parseStructuredText(node);
      if (parsed !== null) {
        walk(parsed, inherited, true);
      } else {
        // JSON.parse 失败（text 含未转义字符）时容错提取 [{filename,text}] 骨架，
        // 避免把整段 JSON 当正文（review 页历史遗留残留）。
        const loose = looseParseWorkflowPayloadList(node);
        if (loose.length) {
          loose.forEach(payload => pushPayload(payload.markdown, {
            ...inherited,
            fileName: payload.fileName || firstString(inherited, ['fileName', 'filename', 'name'])
          }));
        } else if (allowPlainText && hasDocumentSource(inherited)) {
          pushPayload(node, inherited);
        }
      }
      return;
    }
    if (!node || typeof node !== 'object' || visited.has(node)) return;
    visited.add(node);

    if (Array.isArray(node)) {
      node.forEach(item => walk(item, inherited));
      return;
    }

    const objectNode = node as UnknownRecord;
    const source: UnknownRecord = {
      ...inherited,
      fileName: firstString(objectNode, ['fileName', 'filename', 'name'])
        || firstString(inherited, ['fileName', 'filename', 'name']),
      previewUrl: firstString(objectNode, ['previewUrl', 'url'])
        || firstString(inherited, ['previewUrl', 'url']),
      sourceKey: firstString(objectNode, ['sourceKey', 'key'])
        || firstString(inherited, ['sourceKey', 'key'])
    };
    const text = typeof objectNode.markdown === 'string'
      ? objectNode.markdown
      : typeof objectNode.text === 'string'
        ? objectNode.text
        : '';

    if (text) {
      const parsed = parseStructuredText(text);
      if (parsed !== null) walk(parsed, source);
      else pushPayload(text, source);
    }

    Object.entries(objectNode).forEach(([key, child]) => {
      if (key === 'markdown' || key === 'text') return;
      // filename、url 等普通字符串只是元信息，不能误当正文；JSON 字符串仍会在 walk 中继续解析。
      walk(child, source, typeof child === 'object');
    });
  };

  walk(value, fallbackRecord);
  const unique = new Map<string, WorkflowDocumentPayload>();
  payloads.forEach(item => {
    const key = `${item.fileName}\u0000${item.previewUrl}\u0000${item.markdown}`;
    if (!unique.has(key)) unique.set(key, item);
  });
  return [...unique.values()];
}

/** FNV-1a 轻量哈希：文档指纹 / documentId 生成用，导出供上传指纹复用。 */
export function hashText(value = ''): string {
  let hash = 2166136261;
  const text = String(value);
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(36);
}

function padIndex(value: number): string {
  return String(value).padStart(4, '0');
}

function stripInlineMarkdown(value = ''): string {
  return cleanText(value)
    .replace(/\s+#+\s*$/, '')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/__([^_]+)__/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .trim();
}

const CHINESE_NUMERAL_SOURCE = '零〇一二三四五六七八九十百千万两壹贰叁肆伍陆柒捌玖拾佰仟萬';
const FALLBACK_HEADING_MAX_LENGTH = 96;

interface FallbackHeading {
  level: number;
  title: string;
  marker: string;
}

function isReasonableFallbackHeadingTitle(value = ''): boolean {
  const text = stripInlineMarkdown(value).replace(/\s+/g, ' ').trim();
  if (!text || text.length > FALLBACK_HEADING_MAX_LENGTH) return false;
  if (!/[\u4e00-\u9fa5A-Za-z]/.test(text)) return false;
  // 太长且以句号/分号收尾的内容大多是正文句子，不作为目录标题。
  if (text.length > 36 && /[。；;]$/.test(text)) return false;
  return true;
}

function fallbackHeading(level: number, title: string, marker = ''): FallbackHeading {
  return {
    level: Math.max(1, Math.min(6, level)),
    title: stripInlineMarkdown(title).replace(/\s+/g, ' ').trim(),
    marker
  };
}

function detectFallbackNumberedHeading(line = ''): FallbackHeading | null {
  const text = stripInlineMarkdown(line).replace(/^\s*[-*•]\s+/, '').replace(/\s+/g, ' ').trim();
  if (!text) return null;

  const chapterPattern = new RegExp(`^(第[${CHINESE_NUMERAL_SOURCE}0-9\\d]+(?:章节|部分|章|节|篇|部|分|条|款))\\s*[、:：.．]?\\s*(\\S.*)?$`);
  const chapter = text.match(chapterPattern);
  if (chapter) {
    const title = `${chapter[1]}${chapter[2] ? ` ${chapter[2]}` : ''}`;
    return isReasonableFallbackHeadingTitle(title) ? fallbackHeading(1, title, chapter[1]) : null;
  }

  const chineseTopPattern = new RegExp(`^([${CHINESE_NUMERAL_SOURCE}]{1,6})[、.．]\\s*(\\S.*)$`);
  const chineseTop = text.match(chineseTopPattern);
  if (chineseTop) {
    return isReasonableFallbackHeadingTitle(chineseTop[2]) ? fallbackHeading(1, text, chineseTop[1]) : null;
  }

  const parenPattern = new RegExp(`^[（(]([${CHINESE_NUMERAL_SOURCE}]+|\\d{1,3})[）)]\\s*(\\S.*)$`);
  const paren = text.match(parenPattern);
  if (paren) {
    return isReasonableFallbackHeadingTitle(paren[2]) ? fallbackHeading(2, text, paren[1]) : null;
  }

  const dotted = text.match(/^(\d{1,3}(?:[.．]\d{1,3})+)(?:[.．、)）])?\s*(\S.*)$/);
  if (dotted) {
    const depth = dotted[1].split(/[.．]/).length;
    return isReasonableFallbackHeadingTitle(dotted[2])
      ? fallbackHeading(Math.min(6, Math.max(2, depth)), text, dotted[1])
      : null;
  }

  const arabicWithChineseSep = text.match(/^(\d{1,3})[、)）]\s*(\S.*)$/);
  if (arabicWithChineseSep) {
    return isReasonableFallbackHeadingTitle(arabicWithChineseSep[2])
      ? fallbackHeading(2, text, arabicWithChineseSep[1])
      : null;
  }

  const arabicWithDot = text.match(/^(\d{1,3})[.．]\s*(\S.*)$/);
  if (arabicWithDot) {
    return isReasonableFallbackHeadingTitle(arabicWithDot[2])
      ? fallbackHeading(2, text, arabicWithDot[1])
      : null;
  }

  return null;
}

function cloneBlockSourceRange(block: DocumentBlock, lineOffset = 0, lineCount = 1): DocumentSourceRange {
  const range = block.sourceRange || { startLine: 1, endLine: 1 };
  const startLine = Number(range.startLine || 1) + lineOffset;
  return {
    ...range,
    startLine,
    endLine: startLine + Math.max(1, lineCount) - 1
  };
}

function splitParagraphByFallbackHeadings(block: DocumentBlock): DocumentBlock[] {
  const lines = String(block.text || '').split('\n');
  if (lines.length === 1 && !detectFallbackNumberedHeading(lines[0])) return [block];

  const nextBlocks: DocumentBlock[] = [];
  let buffer: string[] = [];
  let bufferStart = 0;
  let changed = false;

  const flushParagraph = (lineIndex: number): void => {
    const text = cleanText(buffer.join('\n')).trim();
    if (text) {
      nextBlocks.push({
        ...block,
        type: 'paragraph',
        text,
        sourceRange: cloneBlockSourceRange(block, bufferStart, Math.max(1, lineIndex - bufferStart))
      } as DocumentBlock);
    }
    buffer = [];
    bufferStart = lineIndex;
  };

  lines.forEach((line, lineIndex) => {
    const heading = detectFallbackNumberedHeading(line);
    if (heading) {
      flushParagraph(lineIndex);
      nextBlocks.push({
        type: 'heading',
        level: heading.level,
        text: heading.title,
        fallbackGenerated: true,
        fallbackMarker: heading.marker,
        sourceRange: cloneBlockSourceRange(block, lineIndex, 1)
      });
      changed = true;
      bufferStart = lineIndex + 1;
      return;
    }
    if (!buffer.length) bufferStart = lineIndex;
    buffer.push(line);
  });
  flushParagraph(lines.length);

  return changed ? nextBlocks : [block];
}

function orderedListLooksLikeHeadingGroup(block: DocumentBlock): block is DocumentListBlock {
  if (block.type !== 'list') return false;
  const items = Array.isArray(block.items) ? block.items : [];
  if (!block.ordered || !items.length || items.length > 12) return false;
  return items.every(item => {
    const text = stripInlineMarkdown(item.text || '').trim();
    return isReasonableFallbackHeadingTitle(text) && text.length <= 64;
  });
}

function splitOrderedListByFallbackHeadings(block: DocumentListBlock): DocumentBlock[] {
  if (!orderedListLooksLikeHeadingGroup(block)) return [block];
  return block.items.map((item: DocumentListItem, itemIndex: number) => ({
    type: 'heading',
    level: Math.min(6, 2 + Math.max(0, Number(item.depth || 0))),
    text: `${item.marker || `${itemIndex + 1}.`} ${stripInlineMarkdown(item.text || '')}`.trim(),
    fallbackGenerated: true,
    fallbackMarker: item.marker || `${itemIndex + 1}.`,
    sourceRange: cloneBlockSourceRange(block, itemIndex, 1)
  }));
}

function applyNumberedHeadingFallback(blocks: DocumentBlock[] = []): DocumentBlock[] {
  // Markdown 标题可用时仍以 #/##/### 为准；兜底只处理“只有文档正文一层”的解析结果。
  if (blocks.some(block => block.type === 'heading')) return blocks;
  const nextBlocks: DocumentBlock[] = [];
  let generatedHeadingCount = 0;

  blocks.forEach(block => {
    const parts = block.type === 'paragraph'
      ? splitParagraphByFallbackHeadings(block)
      : block.type === 'list'
        ? splitOrderedListByFallbackHeadings(block)
        : [block];
    generatedHeadingCount += parts.filter(item => item.type === 'heading' && item.fallbackGenerated).length;
    nextBlocks.push(...parts);
  });

  return generatedHeadingCount ? nextBlocks : blocks;
}

function lineOffsets(lines: string[]): number[] {
  const offsets: number[] = [];
  let cursor = 0;
  lines.forEach((line, index) => {
    offsets[index] = cursor;
    cursor += line.length + (index < lines.length - 1 ? 1 : 0);
  });
  offsets[lines.length] = cursor;
  return offsets;
}

function sourceRange(offsets: number[], startLine: number, endLine: number): DocumentSourceRange {
  return {
    start: offsets[startLine] || 0,
    end: offsets[endLine] ?? offsets[offsets.length - 1] ?? 0,
    startLine: startLine + 1,
    endLine
  };
}

function splitMarkdownRow(line = ''): string[] {
  const source = line.trim().replace(/^\|/, '').replace(/\|$/, '');
  const cells: string[] = [];
  let value = '';
  let escaped = false;
  for (const char of source) {
    if (char === '|' && !escaped) {
      cells.push(cleanText(value).trim());
      value = '';
      continue;
    }
    if (char === '\\' && !escaped) {
      escaped = true;
      value += char;
      continue;
    }
    escaped = false;
    value += char;
  }
  cells.push(cleanText(value).trim());
  return cells;
}

function isTableRow(line = ''): boolean {
  return /^\s*\|.*\|\s*$/.test(line);
}

function isTableSeparator(line = ''): boolean {
  if (!line.includes('|')) return false;
  const cells = splitMarkdownRow(line);
  return cells.length > 0 && cells.every(cell => /^:?-{3,}:?$/.test(cell.replace(/\s+/g, '')));
}

function parseTable(lines: string[], start: number, offsets: number[]): { block: DocumentTableBlock; next: number } {
  const tableLines: string[] = [];
  let index = start;
  while (index < lines.length && isTableRow(lines[index])) {
    tableLines.push(lines[index]);
    index += 1;
  }
  const rows = tableLines.map(splitMarkdownRow);
  let columns = rows[0] || [];
  let dataRows = rows.slice(2).filter(row => row.some(Boolean));

  // Word 转 Markdown 偶尔会生成空表头，真实表头落在分隔线后的第一行。
  if (columns.length && columns.every(cell => !cell) && dataRows[0]?.some(Boolean)) {
    columns = dataRows.shift() || [];
  }
  const columnCount = Math.max(columns.length, ...dataRows.map(row => row.length), 0);
  columns = Array.from({ length: columnCount }, (_, cellIndex) => columns[cellIndex] || `字段${cellIndex + 1}`);
  dataRows = dataRows.map(row => Array.from({ length: columnCount }, (_, cellIndex) => row[cellIndex] || ''));

  return {
    block: {
      type: 'table',
      text: [columns.join(' | '), ...dataRows.map(row => row.join(' | '))].join('\n'),
      columns,
      rows: dataRows,
      sourceRange: sourceRange(offsets, start, index)
    },
    next: index
  };
}

function isListLine(line = ''): boolean {
  return /^(\s*)([-+*]|\d+[.)])\s+(.+)$/.test(line);
}

function isBlockStart(lines: string[], index: number): boolean {
  const line = lines[index] || '';
  if (!line.trim()) return true;
  if (/^(#{1,6})\s+/.test(line)) return true;
  if (/^\s*```/.test(line)) return true;
  if (/^\s*>\s?/.test(line)) return true;
  if (/^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/.test(line)) return true;
  if (isListLine(line)) return true;
  return isTableRow(line) && index + 1 < lines.length && isTableSeparator(lines[index + 1]);
}

function parseBlocks(markdown: string): DocumentBlock[] {
  const lines = markdown.split('\n');
  const offsets = lineOffsets(lines);
  const blocks: DocumentBlock[] = [];

  for (let index = 0; index < lines.length;) {
    const line = lines[index];
    if (!line.trim()) {
      index += 1;
      continue;
    }

    const heading = line.match(/^(#{1,6})\s+(.+)$/);
    if (heading) {
      blocks.push({
        type: 'heading',
        level: heading[1].length,
        text: stripInlineMarkdown(heading[2]),
        sourceRange: sourceRange(offsets, index, index + 1)
      });
      index += 1;
      continue;
    }

    if (isTableRow(line) && index + 1 < lines.length && isTableSeparator(lines[index + 1])) {
      const parsed = parseTable(lines, index, offsets);
      blocks.push(parsed.block);
      index = parsed.next;
      continue;
    }

    const fence = line.match(/^\s*```\s*([^\s]*)\s*$/);
    if (fence) {
      const start = index;
      index += 1;
      const content: string[] = [];
      while (index < lines.length && !/^\s*```\s*$/.test(lines[index])) {
        content.push(lines[index]);
        index += 1;
      }
      if (index < lines.length) index += 1;
      blocks.push({
        type: 'code',
        language: fence[1] || '',
        text: content.join('\n'),
        sourceRange: sourceRange(offsets, start, index)
      });
      continue;
    }

    if (/^\s*>\s?/.test(line)) {
      const start = index;
      const quoteLines: string[] = [];
      while (index < lines.length && /^\s*>\s?/.test(lines[index])) {
        quoteLines.push(lines[index].replace(/^\s*>\s?/, ''));
        index += 1;
      }
      blocks.push({
        type: 'blockquote',
        text: quoteLines.join('\n'),
        sourceRange: sourceRange(offsets, start, index)
      });
      continue;
    }

    if (isListLine(line)) {
      const start = index;
      const items: DocumentListItem[] = [];
      while (index < lines.length) {
        const match = lines[index].match(/^(\s*)([-+*]|\d+[.)])\s+(.+)$/);
        if (!match) break;
        items.push({
          depth: Math.floor(match[1].replace(/\t/g, '  ').length / 2),
          marker: match[2],
          text: cleanText(match[3]).trim()
        });
        index += 1;
      }
      blocks.push({
        type: 'list',
        ordered: items.every(item => /^\d/.test(item.marker)),
        items,
        text: items.map(item => item.text).join('\n'),
        sourceRange: sourceRange(offsets, start, index)
      });
      continue;
    }

    if (/^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/.test(line)) {
      blocks.push({ type: 'horizontalRule', text: '', sourceRange: sourceRange(offsets, index, index + 1) });
      index += 1;
      continue;
    }

    const start = index;
    const paragraph: string[] = [];
    while (index < lines.length && lines[index].trim() && (index === start || !isBlockStart(lines, index))) {
      paragraph.push(lines[index]);
      index += 1;
    }
    blocks.push({
      type: 'paragraph',
      text: cleanText(paragraph.join('\n')).trim(),
      sourceRange: sourceRange(offsets, start, index)
    });
  }

  return blocks;
}

function attachSectionIndex(blocks: DocumentBlock[], documentId: string): DocumentSection[] {
  const rootSection: DocumentSection = {
    sectionId: `section-${documentId}-0000`,
    parentSectionId: null,
    level: 0,
    title: '文档正文',
    headingPath: [],
    virtual: true,
    blockIds: []
  };
  const sections: DocumentSection[] = [rootSection];
  const stack: DocumentSection[] = [rootSection];
  let sectionCounter = 0;

  blocks.forEach((block, blockIndex) => {
    block.order = blockIndex;
    block.blockId = `block-${documentId}-${padIndex(blockIndex + 1)}`;

    if (block.type === 'heading') {
      while (stack.length > 1 && stack[stack.length - 1].level >= block.level) stack.pop();
      const parent = stack[stack.length - 1] || rootSection;
      const title = block.text || `未命名章节 ${sectionCounter + 1}`;
      const section: DocumentSection = {
        sectionId: `section-${documentId}-${padIndex(++sectionCounter)}`,
        parentSectionId: parent.sectionId,
        level: block.level,
        title,
        headingPath: [...parent.headingPath, title],
        virtual: false,
        blockIds: []
      };
      sections.push(section);
      stack.push(section);
    }

    const section = stack[stack.length - 1] || rootSection;
    block.sectionId = section.sectionId;
    block.headingPath = [...section.headingPath];
    section.blockIds.push(block.blockId);
  });

  return sections;
}

function blockSize(block: DocumentBlock): number {
  if (block.type === 'table') return JSON.stringify([block.columns, block.rows]).length;
  return String(block.text || '').length;
}

function buildChunks(
  blocks: DocumentBlock[],
  sections: DocumentSection[],
  documentId: string,
  maxChunkSize = DEFAULT_CHUNK_SIZE
) {
  const blockMap = new Map<string, DocumentBlock>();
  blocks.forEach(block => {
    if (block.blockId) blockMap.set(block.blockId, block);
  });
  const chunks: UploadReviewDocumentModel['chunks'] = [];
  sections.forEach(section => {
    if (!section.blockIds.length) return;
    let part: DocumentBlock[] = [];
    let size = 0;
    let partIndex = 1;
    const flush = (): void => {
      if (!part.length) return;
      chunks.push({
        chunkId: `chunk-${documentId}-${section.sectionId.split('-').pop()}-${padIndex(partIndex)}`,
        documentId,
        sectionId: section.sectionId,
        headingPath: [...section.headingPath],
        partIndex,
        blockIds: part.map(block => block.blockId || '').filter(Boolean),
        charCount: size
      });
      part = [];
      size = 0;
      partIndex += 1;
    };
    section.blockIds.forEach(blockId => {
      const block = blockMap.get(blockId);
      if (!block) return;
      const nextSize = blockSize(block);
      if (part.length && size + nextSize > maxChunkSize) flush();
      part.push(block);
      size += nextSize;
    });
    flush();
  });
  return chunks;
}

export function createDocumentModel(
  source: DocumentModelSource = {},
  index = 0,
  options: DocumentModelOptions = {}
): UploadReviewDocumentModel {
  const markdown = normalizeDocumentMarkdown(source.rawMarkdown ?? source.markdown).trim();
  // 身份优先级：稳定 fileId（uploadId/指纹）> 服务端 sourceKey > 预览地址 > 文件名序号。
  // fileId 必须排在 previewUrl 之前：blob: 地址每次不同，会导致同一文件二次进入 documentId 漂移，
  // 上传页 Metadata 草稿恢复（依赖 documentIds 交集）随之静默失败。
  const identity = source.fileId
    || source.sourceKey
    || source.previewUrl
    || source.url
    || `${source.fileName || 'document'}:${index}`;
  const documentId = source.documentId || `doc-${hashText(identity)}`;
  const blocks = applyNumberedHeadingFallback(parseBlocks(markdown));
  const sections = attachSectionIndex(blocks, documentId);
  const chunks = buildChunks(blocks, sections, documentId, options.maxChunkSize || DEFAULT_CHUNK_SIZE);
  const imageUrls = extractDocumentImageUrls(markdown, source);
  const imageMarkers = buildImageMarkers(markdown, { ...source, imageUrls }, documentId, sections, blocks);
  return {
    schemaVersion: 'markdown_document_v1',
    documentId,
    fileId: source.fileId || documentId,
    fileName: source.fileName || `文档 ${index + 1}`,
    fileType: source.fileType || String(source.fileName || '').split('.').pop()?.toLowerCase() || '',
    previewUrl: source.previewUrl || source.url || '',
    imageUrls,
    imageMarkers,
    sourceKey: source.sourceKey || '',
    parseMode: source.parseMode || 'document-workflow',
    rawMarkdown: markdown,
    sections,
    blocks,
    chunks,
    updatedAt: source.updatedAt || new Date().toISOString()
  };
}

function escapeTableCell(value: unknown = ''): string {
  return cleanText(stringValue(value)).replace(/\|/g, '\\|').replace(/\n+/g, ' ').trim();
}

export function serializeDocumentBlocks(blocks: DocumentBlock[] = []): string {
  return blocks.map(block => {
    if (block.type === 'heading') return `${'#'.repeat(Math.max(1, Math.min(6, block.level || 2)))} ${block.text || ''}`;
    if (block.type === 'table') {
      const columns = block.columns || [];
      const separator = columns.map(() => '---');
      return [columns, separator, ...(block.rows || [])]
        .map(row => `| ${row.map(cell => escapeTableCell(cell)).join(' | ')} |`)
        .join('\n');
    }
    if (block.type === 'list') {
      const items = block.items?.length
        ? block.items
        : String(block.text || '').split('\n').filter(Boolean).map(text => ({ marker: '-', depth: 0, text }));
      return items
        .map(item => `${'  '.repeat(item.depth || 0)}${item.marker || '-'} ${item.text || ''}`)
        .join('\n');
    }
    if (block.type === 'blockquote') return String(block.text || '').split('\n').map(line => `> ${line}`).join('\n');
    if (block.type === 'code') return `\`\`\`${block.language || ''}\n${block.text || ''}\n\`\`\``;
    if (block.type === 'horizontalRule') return '---';
    return block.text || '';
  }).filter(value => value !== '').join('\n\n');
}

export function rebuildDocumentModel(
  document: Partial<UploadReviewDocumentModel> & DocumentModelSource = {},
  blocks: DocumentBlock[] = document.blocks || [],
  options: DocumentModelOptions = {}
): UploadReviewDocumentModel {
  return createDocumentModel({
    ...document,
    documentId: document.documentId,
    rawMarkdown: serializeDocumentBlocks(blocks),
    updatedAt: new Date().toISOString()
  }, 0, options);
}

export function serializeDocumentForStorage(
  document: Partial<UploadReviewDocumentModel> & DocumentModelSource = {}
): UploadReviewDocumentModel {
  return {
    schemaVersion: document.schemaVersion || 'markdown_document_v1',
    documentId: document.documentId || '',
    fileId: document.fileId || document.documentId || '',
    fileName: document.fileName || '',
    fileType: document.fileType || '',
    previewUrl: document.previewUrl || '',
    imageUrls: Array.isArray(document.imageUrls) ? document.imageUrls : [],
    imageMarkers: Array.isArray(document.imageMarkers) ? document.imageMarkers : [],
    sourceKey: document.sourceKey || '',
    parseMode: document.parseMode || '',
    rawMarkdown: typeof document.rawMarkdown === 'string' ? document.rawMarkdown : '',
    sections: Array.isArray(document.sections) ? document.sections : [],
    blocks: Array.isArray(document.blocks) ? document.blocks : [],
    chunks: Array.isArray(document.chunks) ? document.chunks : [],
    updatedAt: document.updatedAt || new Date().toISOString()
  };
}

function findFieldArray(value: unknown, visited = new Set<object>()): unknown[] | null {
  if (value == null) return null;
  if (typeof value === 'string') {
    const parsed = parseStructuredText(value);
    return parsed === null ? null : findFieldArray(parsed, visited);
  }
  if (typeof value !== 'object' || visited.has(value)) return null;
  visited.add(value);
  if (Array.isArray(value)) {
    if (value.some(item => isRecord(item) && (item.key || item.fieldKey))) return value;
    for (const item of value) {
      const found: unknown[] | null = findFieldArray(item, visited);
      if (found) return found;
    }
    return null;
  }
  const record = value as UnknownRecord;
  if (Array.isArray(record.fields)) return record.fields;
  if (Array.isArray(record.extractions)) return record.extractions;
  for (const child of Object.values(record)) {
    const found: unknown[] | null = findFieldArray(child, visited);
    if (found) return found;
  }
  return null;
}

function comparableEvidenceText(value: unknown = ''): string {
  return stringValue(value)
    .replace(/\r\n?/g, '\n')
    .replace(/<br\s*\/?>(?=\s*)/gi, '\n')
    .replace(/\*+/g, '')
    .replace(/__([^_]+)__/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/[ \t]+/g, ' ')
    .trim();
}

function resolveEvidenceDocument(
  reference: MetadataEvidenceReference,
  documents: UploadReviewDocumentModel[]
): UploadReviewDocumentModel | null {
  if (reference.documentId || reference.fileId) {
    const id = reference.documentId || reference.fileId;
    const found = documents.find(document => document.documentId === id || document.fileId === id);
    if (found) return found;
  }
  if (reference.fileName) {
    const found = documents.find(document => document.fileName === reference.fileName);
    if (found) return found;
  }
  if (reference.blockId) {
    return documents.find(document => document.blocks.some(block => block.blockId === reference.blockId)) || null;
  }
  return null;
}

export function validateMetadataEvidence(
  reference: MetadataEvidenceReference = {},
  documents: UploadReviewDocumentModel[] = []
): MetadataEvidenceReference {
  const document = resolveEvidenceDocument(reference, documents);
  if (!document) return { ...reference, valid: false, validationMessage: '未找到来源文档' };
  const block = document.blocks.find(item => item.blockId === reference.blockId);
  if (!block) {
    return {
      ...reference,
      documentId: document.documentId,
      fileId: document.fileId || document.documentId,
      fileName: document.fileName,
      valid: false,
      validationMessage: '来源块不存在'
    };
  }
  const text = block.text || '';
  let quote = cleanText(stringValue(reference.quote));
  const startOffset = Number(reference.startOffset);
  const endOffset = Number(reference.endOffset);
  if (!quote && Number.isInteger(startOffset) && Number.isInteger(endOffset) && startOffset >= 0 && endOffset > startOffset) {
    quote = text.slice(startOffset, endOffset);
  }
  const comparableText = comparableEvidenceText(text);
  const comparableQuote = comparableEvidenceText(quote);
  const quoteStart = quote ? text.indexOf(quote) : -1;
  const comparableStart = comparableQuote ? comparableText.indexOf(comparableQuote) : -1;
  const valid = Boolean(comparableQuote && comparableStart >= 0);
  return {
    ...reference,
    documentId: document.documentId,
    fileId: document.fileId || document.documentId,
    fileName: document.fileName,
    sectionId: reference.sectionId || block.sectionId,
    blockId: block.blockId,
    // 保留可读的原始引用；如果 Workflow 的 quote 含 Markdown 标记，允许用清洗后的正文验证。
    quote: quote || comparableQuote,
    startOffset: quoteStart >= 0
      ? quoteStart
      : (valid ? comparableStart : (Number.isInteger(startOffset) ? startOffset : null)),
    endOffset: quoteStart >= 0
      ? quoteStart + quote.length
      : (valid ? comparableStart + comparableQuote.length : (Number.isInteger(endOffset) ? endOffset : null)),
    valid,
    validationMessage: valid ? '' : '证据原文不在指定块中'
  };
}

function normalizeConfidence(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function schemaFields(value: unknown): SchemaFieldRecord[] {
  return Array.isArray(value) ? value.filter(isRecord) as SchemaFieldRecord[] : [];
}

function schemaFieldKey(field: UnknownRecord): string {
  return cleanText(stringValue(field.key || field.fieldKey)).trim();
}

function collectSchemaFieldKeys(schema: MetadataSchema = {}): Set<string> {
  const keys = new Set<string>();
  const collect = (fields: unknown): void => {
    schemaFields(fields).forEach(field => {
      const key = schemaFieldKey(field);
      if (key) keys.add(key);
    });
  };
  collect(schema.fields);
  (schema.tagGroups || []).forEach(group => collect(group.tags));
  return keys;
}

function collectSchemaFields(schema: MetadataSchema): SchemaFieldRecord[] {
  const fields: SchemaFieldRecord[] = [];
  const seen = new Set<string>();
  const collect = (values: unknown): void => {
    schemaFields(values).forEach(field => {
      const key = schemaFieldKey(field);
      if (!key || seen.has(key)) return;
      seen.add(key);
      fields.push({ ...field, key });
    });
  };
  collect(schema.fields);
  (schema.tagGroups || []).forEach(group => collect(group.tags));
  return fields;
}

function fieldEvidence(value: unknown): MetadataEvidenceReference[] {
  if (Array.isArray(value)) return value.filter(isRecord) as MetadataEvidenceReference[];
  return isRecord(value) ? [value as MetadataEvidenceReference] : [];
}

function fieldKey(value: MetadataFieldInput | undefined, schemaField: SchemaFieldRecord | null): string {
  return cleanText(stringValue(value?.key || value?.fieldKey || schemaField?.key)).trim();
}

function fieldText(value: unknown, fallback = ''): string {
  return cleanText(stringValue(value || fallback)).trim();
}

export function normalizeMetadataExtractions(
  value: unknown,
  documents: UploadReviewDocumentModel[] = [],
  schema: MetadataSchema = {}
): MetadataExtractionResult {
  const sourceFields = (findFieldArray(value) || []).filter(isRecord) as MetadataFieldInput[];
  const sourceRecords = isRecord(value) ? value.records : undefined;
  const schemaFieldsList = collectSchemaFields(schema);
  const sourceByKey = new Map<string, MetadataFieldInput>();
  sourceFields.forEach(field => {
    const key = fieldKey(field, null);
    if (key && !sourceByKey.has(key)) sourceByKey.set(key, field);
  });

  const allowedKeys = collectSchemaFieldKeys(schema);
  const errors: string[] = [];
  const normalizedFields: MetadataExtractionField[] = [];
  const seenKeys = new Set<string>();

  const normalizeField = (
    field: MetadataFieldInput | undefined,
    index: number,
    schemaField: SchemaFieldRecord | null = null
  ): MetadataExtractionField => {
    const source = field || {};
    const key = fieldKey(field, schemaField);
    const rawEvidenceValue = source.evidence ?? source.sources ?? source.citations;
    const evidence = fieldEvidence(rawEvidenceValue)
      .map(reference => validateMetadataEvidence(reference, documents));
    const hasValidEvidence = evidence.some(reference => reference.valid);
    const rawValue = source.normalizedValue ?? source.value ?? source.rawValue ?? '';
    const hasValue = rawValue !== null && rawValue !== undefined && String(rawValue).trim() !== '';
    const isPlaceholder = !field;
    const knownField = !allowedKeys.size || allowedKeys.has(key);
    if (!key) errors.push(`第 ${index + 1} 个字段缺少 key`);
    if (key && !knownField) errors.push(`${key} 不在当前 Agent 元数据 Schema 中`);
    if (!isPlaceholder && !hasValidEvidence) errors.push(`${key || `第 ${index + 1} 个字段`}缺少有效原文证据`);

    const sourceStatus = typeof source.status === 'string' ? source.status : 'auto';
    const status = isPlaceholder || !hasValue
      ? 'pending'
      : (key && knownField && hasValidEvidence ? sourceStatus : 'needs_review');
    return {
      ...source,
      fieldId: fieldText(source.fieldId, isPlaceholder ? `schema-${key}` : `extraction-${padIndex(index + 1)}`),
      key,
      label: fieldText(source.label || source.fieldLabel || schemaField?.label, key),
      value: source.value ?? source.rawValue ?? '',
      normalizedValue: source.normalizedValue ?? source.value ?? source.rawValue ?? '',
      valueType: fieldText(source.valueType || schemaField?.type),
      unit: fieldText(source.unit || schemaField?.unit),
      requirement: fieldText(source.requirement || schemaField?.requirement, 'optional'),
      note: fieldText(source.note || schemaField?.note),
      confidence: normalizeConfidence(source.confidence),
      status,
      manuallyRevised: Boolean(source.manuallyRevised),
      evidence
    };
  };

  // 先按当前 Agent 的 Schema 展示完整字段，机器人尚未回传的 value 保持空白。
  schemaFieldsList.forEach((schemaField, index) => {
    const key = schemaField.key || '';
    normalizedFields.push(normalizeField(sourceByKey.get(key), index, schemaField));
    seenKeys.add(key);
  });
  // 保留机器人返回但不在 Schema 中的字段，交给审阅者确认，不静默丢弃。
  sourceFields.forEach((field, index) => {
    const key = fieldKey(field, null);
    if (key && seenKeys.has(key)) return;
    normalizedFields.push(normalizeField(field, normalizedFields.length + index));
    if (key) seenKeys.add(key);
  });

  const filledFieldCount = normalizedFields.filter(field => (
    field.normalizedValue !== null
    && field.normalizedValue !== undefined
    && String(field.normalizedValue).trim() !== ''
  )).length;
  const pendingFieldCount = normalizedFields.filter(field => (
    field.status === 'pending' || !String(field.normalizedValue ?? '').trim()
  )).length;
  const validFieldCount = normalizedFields.filter(field => field.evidence.some(reference => reference.valid)).length;
  const invalidFieldCount = normalizedFields.filter(field => field.status === 'needs_review').length;
  return {
    schemaVersion: 'document_metadata_v1',
    records: sourceRecords,
    fields: normalizedFields,
    errors,
    filledFieldCount,
    pendingFieldCount,
    validFieldCount,
    invalidFieldCount
  };
}
