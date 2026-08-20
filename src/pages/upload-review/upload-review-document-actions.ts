// 上传审阅页文档解析动作：本地表格预处理、文件上传、Workflow 解析与结果合并。
// 外部 Workflow 和 vendor 全局均从 unknown / 最小运行时契约开始收窄。

import { cleanText, trimCleanText } from '../../utils/text';
import { extOf } from '../../utils/file';
import { ensureXLSX } from '../../utils/vendor-loader';
import {
  normalizeDocumentMarkdown,
  extractWorkflowDocumentPayloads,
  looseParseWorkflowPayloadList
} from './upload-review-document-model';
import {
  resolveDocumentParseConfig,
  parseUploadedDocuments,
  type DocumentParseResult
} from '../../services/fastgpt/document-parse.service';
import {
  presignChatFile,
  uploadToSignedUrl
} from '../../services/fastgpt/file-upload.service';
import { metadataRegistry } from '../../services/metadata/metadata-registry';
import type { FastGPTConfig, FastGPTSignedUpload } from '../../types/fastgpt';
import type { DocumentParseSection, UploadedFileRef } from '../../types/document';
import type {
  DocumentBlock,
  DocumentTableBlock,
  UploadReviewSourceInput
} from '../../types/upload-review';

interface LocalSheet {
  sheetName: string;
  block: DocumentTableBlock;
}

interface ReviewFile {
  name: string;
  url?: string;
  sourceKey?: string;
  uploadId?: string;
  originalName?: string;
  sheetName?: string;
  sourceKind?: string;
  localBlock?: DocumentTableBlock | null;
  slotId?: string;
  slotIndex?: number | null;
  slotLabel?: string;
  tableId?: string;
  relatedTableIds?: string[];
  sheetNames?: string[];
  localSheets?: LocalSheet[];
  [key: string]: unknown;
}

interface UploadItem {
  uploadFile: File;
  originalName: string;
  sheetName: string;
  sourceKind: 'file' | 'sheet' | 'markdown';
  localBlock: DocumentTableBlock | null;
  /** .md/.txt 本地读取的 Markdown 原文：直接渲染，不再上传 FastGPT。 */
  localMarkdown?: string;
  uploadId?: string;
  slotId?: string;
  slotIndex?: number | null;
  slotLabel?: string;
  tableId?: string;
  relatedTableIds?: string[];
}

interface UploadedDocument extends UploadedFileRef {
  originalName?: string;
  sheetName?: string;
  sourceKind?: string;
  localBlock?: DocumentTableBlock | null;
  sourceKey?: string;
  slotId?: string;
  slotIndex?: number | null;
  slotLabel?: string;
  tableId?: string;
  relatedTableIds?: string[];
  sheetNames?: string[];
  localSheets?: LocalSheet[];
}

interface ParsedReviewSection extends DocumentParseSection {
  fileName: string;
  uploadedName?: string;
  previewUrl?: string;
  sourceKey?: string;
  mergeKey?: string;
  sheetNames?: string[];
  localSheets?: LocalSheet[];
  slotId?: string;
  slotIndex?: number | null;
  slotLabel?: string;
  tableId?: string;
  relatedTableIds?: string[];
}

interface DocumentActionsDeps {
  reviewSubtitle: HTMLElement;
  uploadSub: HTMLElement;
  getReviewFiles: () => ReviewFile[];
  renderReview: (sections: ParsedReviewSection[], append: boolean) => void;
  parseMarkdownBlocks: (markdown: string, fileName?: string) => DocumentBlock[];
  looksLikeSheetSummaryTable: (block: DocumentBlock) => boolean;
}

interface XlsxWorkbook {
  SheetNames: string[];
  Sheets: Record<string, unknown>;
}

interface XlsxRuntime {
  read: (source: unknown, options: Record<string, unknown>) => XlsxWorkbook;
  utils: {
    sheet_to_json: (sheet: unknown, options: Record<string, unknown>) => unknown;
  };
}

interface DetailRecord extends Record<string, unknown> {
  parallelRunDetail?: unknown[];
  parallelResult?: unknown[];
  parallelInput?: unknown[];
  childrenResponses?: unknown[];
  moduleNameArgs?: Record<string, unknown>;
  loopOutputValue?: unknown;
  loopInputValue?: unknown;
  data?: unknown;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function xlsxRuntime(): XlsxRuntime | null {
  return window.XLSX as unknown as XlsxRuntime | null;
}

export function createUploadReviewDocumentActions(deps: DocumentActionsDeps) {
  if (!deps) throw new Error('缺少上传审阅文档解析依赖对象');

  function getParseConfig(): FastGPTConfig | null {
    const config = resolveDocumentParseConfig();
    if (!config.baseUrl || !config.apiKey || !config.appId) return null;
    return config;
  }

  function trimSheetMatrix(rows: unknown[][]): string[][] {
    const normalized = rows
      .map(row => row.map(cell => trimCleanText(cell == null ? '' : String(cell))))
      .filter(row => row.some(Boolean));
    const maxColumns = Math.max(0, ...normalized.map(row => {
      let last = -1;
      row.forEach((cell, index) => { if (cell) last = index; });
      return last + 1;
    }));
    return normalized.map(row => Array.from(
      { length: maxColumns },
      (_, index) => row[index] || ''
    ));
  }

  async function readSpreadsheetSheets(file: File): Promise<LocalSheet[]> {
    const ext = extOf(file.name);
    if (!['xlsx', 'xls', 'csv'].includes(ext)) return [];
    if (!window.XLSX) await ensureXLSX();
    const xlsx = xlsxRuntime();
    if (!xlsx) return [];
    try {
      const source = ext === 'csv' ? await file.text() : await file.arrayBuffer();
      const workbook = xlsx.read(source, { type: ext === 'csv' ? 'string' : 'array' });
      return workbook.SheetNames.map((sheetName, sheetIndex): LocalSheet => {
        const sheet = workbook.Sheets[sheetName];
        const rawMatrix = xlsx.utils.sheet_to_json(sheet, {
          header: 1,
          defval: '',
          raw: false
        });
        const matrix = Array.isArray(rawMatrix)
          ? trimSheetMatrix(rawMatrix.filter((row): row is unknown[] => Array.isArray(row)))
          : [];
        // 定位真正表头行：跳过标题行（如第一行只有第 1 格是“科目余额表”这类表名）。
        // 表头行 = 前几行里“非空格≥2”的第一行；其后续行才是数据。
        let headerRowIndex = 0;
        if (matrix.length > 1) {
          const nonEmpty = (row: unknown[]) => row.filter(c => c !== '' && c != null).length;
          for (let i = 0; i < Math.min(3, matrix.length); i++) {
            if (nonEmpty(matrix[i]) >= 2) { headerRowIndex = i; break; }
          }
        }
        const header = matrix[headerRowIndex] || [];
        const rows = matrix.slice(headerRowIndex + 1);
        const columns = header.length
          ? header.map((cell, index) => cell || `字段${index + 1}`)
          : ['字段1'];
        return {
          sheetName: sheetName || `Sheet ${sheetIndex + 1}`,
          block: {
            type: 'table' as const,
            columns,
            rows,
            text: [columns.join(' | '), ...rows.map(row => row.join(' | '))].join('\n')
          }
        };
      }).filter(item => item.block.columns.length || item.block.rows.length);
    } catch {
      return [];
    }
  }

  function safePartName(name = ''): string {
    return cleanText(name)
      .replace(/[\\/:*?"<>|]+/g, '_')
      .replace(/\s+/g, '')
      .slice(0, 80) || 'Sheet';
  }

  function sheetBlockToCsv(block: DocumentTableBlock): string {
    const rows = [block.columns || [], ...(block.rows || [])];
    return rows.map(row => row.map(cell => {
      const value = cleanText(cell ?? '');
      return /[",\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
    }).join(',')).join('\n');
  }

  async function buildUploadItems(source: UploadReviewSourceInput): Promise<UploadItem[]> {
    const file = source.file;
    const ext = extOf(file.name);
    const localSheets = await readSpreadsheetSheets(file);
    const context = {
      uploadId: source.uploadId,
      slotId: source.slotId,
      slotIndex: source.slotIndex,
      slotLabel: source.slotLabel,
      tableId: source.tableId,
      relatedTableIds: source.relatedTableIds
    };
    if (['xlsx', 'xls', 'csv'].includes(ext) && localSheets.length) {
      const originalBase = file.name.replace(/\.[^.]+$/, '');
      return localSheets.map((sheet, index) => {
        const csv = sheetBlockToCsv(sheet.block);
        // Sheet 内容已转成 CSV，扩展名和 MIME 必须保持一致；不能把 CSV 文本伪装成 xlsx。
        const uploadFile = new File([csv], `${safePartName(originalBase)}---${safePartName(sheet.sheetName || `Sheet${index + 1}`)}.csv`, {
          type: 'text/csv;charset=utf-8'
        });
        return {
          ...context,
          tableId: metadataRegistry.tableIdForSheet(
            new URLSearchParams(window.__UPLOAD_REVIEW_QUERY__ || window.location.search).get('target') || '',
            sheet.sheetName || '',
            context.tableId || ''
          ) || context.tableId || '',
          uploadFile,
          originalName: uploadFile.name,
          sheetName: sheet.sheetName || `Sheet ${index + 1}`,
          sourceKind: 'sheet' as const,
          localBlock: sheet.block
        };
      });
    }
    // .md/.txt 本身即为纯文本 Markdown，本地读取后直接渲染，避免上传 FastGPT 造成 500/网络失败。
    if (['md', 'txt'].includes(ext)) {
      const markdown = await file.text();
      return [{
        ...context,
        uploadFile: file,
        originalName: file.name,
        sheetName: '',
        sourceKind: 'markdown' as const,
        localBlock: null,
        localMarkdown: markdown
      }];
    }
    // 图片文件（票据拍照 / 扫描件 / 截图）：本地 objectURL 直接渲染到审阅画布，
    // 不依赖 FastGPT 解析；字段提取由后续 AI 对齐 / 元数据抽取完成。
    if (['png', 'jpg', 'jpeg', 'webp', 'bmp', 'gif'].includes(ext)) {
      const preview = `![${file.name}](${URL.createObjectURL(file)})`;
      return [{
        ...context,
        uploadFile: file,
        originalName: file.name,
        sheetName: '',
        sourceKind: 'markdown' as const,
        localBlock: null,
        localMarkdown: preview
      }];
    }
    return [{
      ...context,
      uploadFile: file,
      originalName: file.name,
      sheetName: '',
      sourceKind: 'file',
      localBlock: null
    }];
  }

  async function uploadReviewFile(
    config: FastGPTConfig,
    item: UploadItem
  ): Promise<UploadedDocument> {
    const file = item.uploadFile;
    const signed: FastGPTSignedUpload = await presignChatFile(config, file, {
      fileSelectConfig: {
        maxFiles: 80,
        canSelectFile: true,
        customPdfParse: true,
        canSelectImg: true,
        canSelectVideo: false,
        canSelectAudio: false,
        canSelectCustomFileExtension: true,
        customFileExtensionList: ['.doc', '.docx', '.xls', '.xlsx', '.csv', '.pdf', '.md', '.txt']
      }
    });
    await uploadToSignedUrl(signed, file);
    return {
      name: file.name,
      url: signed.previewUrl,
      fileType: 'file',
      originalName: item.originalName,
      sheetName: item.sheetName,
      sourceKind: item.sourceKind,
      localBlock: item.localBlock,
      sourceKey: signed.key || '',
      uploadId: item.uploadId,
      slotId: item.slotId,
      slotIndex: item.slotIndex,
      slotLabel: item.slotLabel,
      tableId: item.tableId,
      relatedTableIds: item.relatedTableIds
    };
  }

  function safeDecode(value = ''): string {
    try { return decodeURIComponent(String(value)); }
    catch { return String(value); }
  }

  function uploadBaseName(name = ''): string {
    return cleanText(safeDecode(name))
      .split('?')[0]
      .split('/')
      .pop()
      ?.replace(/\.[^.]+$/, '')
      .replace(/_[a-z0-9]{4,}$/i, '')
      .replace(/[\u3000\s]+/g, '')
      .toLowerCase() || '';
  }

  function matchUploadedByDetail(
    inputValue = '',
    index: number,
    uploadedFiles: UploadedDocument[] = []
  ): UploadedDocument | null {
    const decoded = safeDecode(inputValue).toLowerCase();
    const matched = uploadedFiles.find(file => {
      if (file.url && decoded === safeDecode(file.url).toLowerCase()) return true;
      if (file.sourceKey && decoded.includes(file.sourceKey.toLowerCase())) return true;
      return decoded.includes(uploadBaseName(file.name));
    });
    if (matched) return matched;
    return Number.isInteger(index) ? uploadedFiles[index] || null : null;
  }

  function matchUploadedDocumentPayload(
    payload: ParsedReviewSection,
    index: number,
    uploadedFiles: UploadedDocument[] = []
  ): UploadedDocument | null {
    const payloadUrl = safeDecode(payload.previewUrl || '').toLowerCase();
    if (payloadUrl) {
      const byUrl = uploadedFiles.find(file => {
        const fileUrl = safeDecode(file.url || '').toLowerCase();
        return fileUrl && (
          fileUrl === payloadUrl
          || payloadUrl.includes(file.sourceKey || '__never__')
        );
      });
      if (byUrl) return byUrl;
    }
    const payloadName = uploadBaseName(payload.fileName || '');
    if (payloadName) {
      const byName = uploadedFiles.find(file => {
        const fileName = uploadBaseName(file.name);
        return payloadName === fileName
          || payloadName.includes(fileName)
          || fileName.includes(payloadName);
      });
      if (byName) return byName;
    }
    return matchUploadedByDetail(payload.previewUrl || payload.fileName || '', index, uploadedFiles);
  }

  function collectDetailSections(
    event: unknown,
    uploadedFiles: UploadedDocument[]
  ): ParsedReviewSection[] {
    const sections: ParsedReviewSection[] = [];
    const visited = new Set<object>();
    const collect = (value: unknown, index: number, inputValue = ''): void => {
      const fallback = matchUploadedByDetail(inputValue, index, uploadedFiles);
      const payloads = extractWorkflowDocumentPayloads(value, {
        fileName: fallback?.name || '',
        previewUrl: fallback?.url || '',
        sourceKey: fallback?.sourceKey || ''
      });
      payloads.forEach(payload => {
        const file = matchUploadedDocumentPayload({
          fileName: payload.fileName,
          markdown: payload.markdown,
          previewUrl: payload.previewUrl,
          sourceKey: payload.sourceKey
        }, index, uploadedFiles);
        if (!file || !payload.markdown) return;
        sections.push({
          fileName: file.name,
          uploadedName: file.name,
          uploadId: file.uploadId || file.sourceKey || file.url || file.name,
          markdown: payload.markdown,
          previewUrl: payload.previewUrl || file.url || '',
          sourceKey: payload.sourceKey || file.sourceKey || ''
        });
      });
    };
    const walk = (value: unknown): void => {
      if (isRecord(value)) {
        if (visited.has(value)) return;
        visited.add(value);
        const node = value as DetailRecord;
        if (Array.isArray(node.parallelRunDetail)) {
          node.parallelRunDetail.forEach((item, index) => {
            const record = isRecord(item) ? item : {};
            const rawIndex = record.index;
            const itemIndex = Number.isInteger(rawIndex) ? Number(rawIndex) : index;
            collect(record.data, itemIndex, String(record.loopInputValue || node.parallelInput?.[itemIndex] || ''));
          });
        }
        if (Array.isArray(node.parallelResult)) {
          node.parallelResult.forEach((item, index) => (
            collect(item, index, String(node.parallelInput?.[index] || ''))
          ));
        }
        if (Array.isArray(node.childrenResponses)) {
          node.childrenResponses.forEach((item, index) => {
            const record = isRecord(item) ? item : {};
            const rawIndex = isRecord(record.moduleNameArgs)
              ? record.moduleNameArgs.index
              : undefined;
            const itemIndex = Number.isInteger(rawIndex) ? Number(rawIndex) - 1 : index;
            collect(
              record.loopOutputValue,
              itemIndex,
              String(record.loopInputValue || '')
            );
          });
        }
        // FastGPT 文档解析的 detail 事件：{ type: 'detail', detail: [{ filename, url, text }, ...] }
        // 历史遗留的「review 页 JSON 残留」= detail 载荷未被提取，整段 JSON 落到 answer 兜底当文本渲染。
        if ('detail' in node && (Array.isArray(node.detail) || isRecord(node.detail))) {
          collect(node.detail, 0, String(node.type === 'detail' ? (node.data || '') : ''));
        }
        Object.values(node).forEach(child => walk(child));
        return;
      }
      if (Array.isArray(value)) {
        value.forEach((item, index) => {
          // 任意层级的载荷数组（元素含 filename/text/markdown）也直接收集。
          if (isRecord(item) && ('text' in item || 'markdown' in item || 'filename' in item)) {
            collect(item, index, '');
          }
          walk(item);
        });
        return;
      }
      if (typeof value === 'string' && /^\s*\[\s*\{/.test(value)) {
        // 字符串里直接是 JSON 数组（answer / detail 内联）→ 交给 extractWorkflowDocumentPayloads（含容错）。
        collect(value, 0, '');
      }
    };
    walk(event);
    const deduped = new Map<string, ParsedReviewSection>();
    sections.forEach(section => {
      const key = section.uploadId || section.fileName;
      const current = deduped.get(key);
      if (!current || section.markdown.length > current.markdown.length) {
        deduped.set(key, section);
      }
    });
    return [...deduped.values()];
  }

  function parseWithWorkflow(
    _config: FastGPTConfig,
    uploadedFiles: UploadedDocument[]
  ): Promise<DocumentParseResult> {
    return parseUploadedDocuments({
      uploadedFiles,
      collectDetailSections: (event, files) => collectDetailSections(event, files as UploadedDocument[])
    });
  }

  function normalizeParsedMarkdown(markdown = ''): string {
    return normalizeDocumentMarkdown(markdown);
  }

  function splitMarkdownFiles(
    markdown: string,
    fallbackFiles: UploadedDocument[]
  ): ParsedReviewSection[] {
    const text = normalizeParsedMarkdown(markdown).trim();
    // FastGPT 工作流有时把解析结果包成 [{filename,url,text},...] 的 JSON 数组（detail 语义）。
    // 这里先拆出每个文件的正文，避免把 filename / url 骨架当普通文本渲染在审阅页（历史遗留的"难看的残留"）。
    if (/^\s*\[/.test(text)) {
      try {
        const parsed: unknown = JSON.parse(text);
        const hasPayloadShape = Array.isArray(parsed) && parsed.some(item =>
          Boolean(item) && typeof item === 'object' && ('text' in item || 'markdown' in item));
        if (hasPayloadShape) {
          const payloads = extractWorkflowDocumentPayloads(text, {
            fileName: fallbackFiles[0]?.name || '解析结果.md'
          });
          if (payloads.length) {
            return payloads.map((payload, index): ParsedReviewSection => ({
              uploadId: payload.sourceKey || payload.previewUrl || `parsed:${index}`,
              slotId: '',
              slotIndex: null,
              slotLabel: '',
              tableId: '',
              relatedTableIds: [],
              fileName: payload.fileName || fallbackFiles[0]?.name || `解析结果-${index + 1}.md`,
              mergeKey: `parsed:${payload.fileName || index}`,
              markdown: payload.markdown,
              previewUrl: payload.previewUrl || '',
              sourceKey: payload.sourceKey || '',
              sheetNames: [],
              localSheets: []
            }));
          }
        }
      } catch { /* JSON.parse 失败，尝试容错正则提取 */ }
      // 容错：text 含未转义字符导致 JSON.parse 失败时，正则提取 filename/text 骨架。
      const loosePayloads = looseParseWorkflowPayloadList(text);
      if (loosePayloads.length) {
        return loosePayloads.map((payload, index): ParsedReviewSection => ({
          uploadId: `parsed:${index}`,
          slotId: '',
          slotIndex: null,
          slotLabel: '',
          tableId: '',
          relatedTableIds: [],
          fileName: payload.fileName || fallbackFiles[0]?.name || `解析结果-${index + 1}.md`,
          mergeKey: `parsed:${payload.fileName || index}`,
          markdown: payload.markdown,
          previewUrl: payload.previewUrl || '',
          sourceKey: payload.sourceKey || '',
          sheetNames: [],
          localSheets: []
        }));
      }
    }
    const lines = text.split('\n');
    const uploadedNames = fallbackFiles.map(file => file.name).filter(Boolean);
    const normalizeName = (name = '') => cleanText(name)
      .replace(/\*+/g, '')
      .replace(/^#+\s*/, '')
      .replace(/[\u3000\s]+/g, '')
      .toLowerCase();
    const baseNoExt = (name = '') => normalizeName(name).replace(/\.[^.]+$/, '');
    const stripUploadSuffix = (name = '') => baseNoExt(name).replace(/_[a-z0-9]{4,}$/i, '');
    const uploadedNameSet = new Set(uploadedNames.map(name => normalizeName(name)));
    const grouped = new Map<string, string>(uploadedNames.map(name => [name, '']));
    let currentName = uploadedNames[0] || '解析结果.md';
    let hasMatchedUploadedFile = false;
    const fileHeading = /^##\s+\*{0,2}(.+?\.(?:docx|doc|xlsx|xls|csv|pdf|md|txt))\*{0,2}\s*$/i;

    const findUploadedName = (headingName: string): string | undefined => {
      const normalized = normalizeName(headingName);
      const headingBase = stripUploadSuffix(headingName);
      if (uploadedNameSet.has(normalized)) {
        return uploadedNames.find(name => normalizeName(name) === normalized);
      }
      return uploadedNames.find(name => {
        const uploadedBase = baseNoExt(name);
        return headingBase === uploadedBase
          || headingBase.includes(uploadedBase)
          || uploadedBase.includes(headingBase);
      });
    };
    const appendLine = (name: string, line: string): void => {
      grouped.set(name, `${grouped.get(name) || ''}${line}\n`);
    };
    lines.forEach(line => {
      const match = line.match(fileHeading);
      if (match) {
        const matchedName = findUploadedName(match[1]);
        if (matchedName) {
          currentName = matchedName;
          hasMatchedUploadedFile = true;
          return;
        }
      }
      appendLine(currentName, line);
    });

    if (hasMatchedUploadedFile) {
      return uploadedNames
        .map((name): ParsedReviewSection => {
          const uploaded = fallbackFiles.find(file => file.name === name);
          return {
            fileName: name,
            uploadedName: name,
            markdown: (grouped.get(name) || '').trim(),
            sheetNames: uploaded?.sheetNames || [],
            localSheets: uploaded?.localSheets || [] as LocalSheet[]
          };
        })
        .filter(section => Boolean(section.markdown));
    }
    if (uploadedNames.length === 1) {
      return [{ fileName: uploadedNames[0], markdown: text, uploadedName: uploadedNames[0] }];
    }
    const localSpreadsheetSections = fallbackFiles
      .filter(file => file.sourceKind === 'sheet')
      .map(file => ({ fileName: file.name, markdown: '', uploadedName: file.name }));
    if (localSpreadsheetSections.length) return localSpreadsheetSections;
    return [{ fileName: '合并解析结果.md', markdown: text, sheetNames: [] }];
  }

  function mergeSheetSections(
    sections: ParsedReviewSection[],
    uploadedFiles: UploadedDocument[]
  ): ParsedReviewSection[] {
    const metaByUploadName = new Map(uploadedFiles.map(file => [file.name, file]));
    const result = new Map<string, ParsedReviewSection>();
    sections.forEach(section => {
      const meta = metaByUploadName.get(section.fileName)
        || (section.uploadedName ? metaByUploadName.get(section.uploadedName) : undefined);
      if (!meta || meta.sourceKind !== 'sheet') {
        const fileName = meta?.originalName || section.fileName;
        const uploadId = meta?.uploadId || section.uploadId || section.sourceKey || section.previewUrl || fileName;
        const mergeKey = `file:${uploadId}`;
        const value: ParsedReviewSection = {
          uploadId,
          slotId: meta?.slotId || '',
          slotIndex: meta?.slotIndex ?? null,
          slotLabel: meta?.slotLabel || '',
          tableId: meta?.tableId || '',
          relatedTableIds: meta?.relatedTableIds || [],
          fileName,
          mergeKey,
          markdown: section.markdown || '',
          previewUrl: section.previewUrl || meta?.url || '',
          sourceKey: section.sourceKey || meta?.sourceKey || '',
          sheetNames: [],
          localSheets: []
        };
        const current = result.get(mergeKey);
        if (!current || value.markdown.length > current.markdown.length) result.set(mergeKey, value);
        return;
      }
      const fileName = meta.originalName || meta.name;
      const uploadId = meta.uploadId || `${meta.slotId || 'unscoped'}::${fileName}`;
      const mergeKey = `sheet:${uploadId}`;
      if (!result.has(mergeKey)) {
        result.set(mergeKey, {
          uploadId,
          slotId: meta.slotId || '',
          slotIndex: meta.slotIndex ?? null,
          slotLabel: meta.slotLabel || '',
          tableId: meta.tableId || '',
          relatedTableIds: meta.relatedTableIds || [],
          fileName,
          mergeKey,
          markdown: '',
          previewUrl: '',
          sourceKey: '',
          sheetNames: [],
          localSheets: []
        });
      }
      const item = result.get(mergeKey);
      if (!item) return;
      item.sheetNames?.push(meta.sheetName || '');
      const blocks = deps.parseMarkdownBlocks(section.markdown || '', meta.name);
      const parsedTables = blocks.filter(block => (
        block.type === 'table' && !deps.looksLikeSheetSummaryTable(block)
      ));
      item.localSheets?.push({
        sheetName: meta.sheetName || '',
        block: parsedTables[0]?.type === 'table'
          ? parsedTables[0]
          : meta.localBlock || { type: 'table', columns: [], rows: [], text: '' }
      });
    });
    return [...result.values()];
  }

  function groupUploadItemsBySheetRound(uploadItems: UploadItem[]): UploadItem[][] {
    const MAX_PER_BATCH = 3;
    const fileGroups: UploadItem[][] = [];
    const seen = new Set<string>();
    uploadItems.forEach(item => {
      if (item.sourceKind !== 'sheet') {
        fileGroups.push([item]);
        return;
      }
      if (!seen.has(item.originalName)) {
        seen.add(item.originalName);
        fileGroups.push(uploadItems.filter(upload => upload.originalName === item.originalName));
      }
    });
    const batches: UploadItem[][] = [];
    for (let index = 0; index < fileGroups.length; index += MAX_PER_BATCH) {
      batches.push(fileGroups.slice(index, index + MAX_PER_BATCH).flat());
    }
    return batches;
  }

  function mergeReviewSectionsAcrossBatches(
    sections: ParsedReviewSection[]
  ): ParsedReviewSection[] {
    const result = new Map<string, ParsedReviewSection>();
    sections.forEach(section => {
      const key = section.mergeKey || section.sourceKey || section.previewUrl || section.fileName;
      if (!result.has(key)) {
        result.set(key, {
          ...section,
          sheetNames: [...(section.sheetNames || [])],
          localSheets: [...(section.localSheets || [])]
        });
        return;
      }
      const current = result.get(key);
      if (!current) return;
      if (section.markdown && section.markdown.length > (current.markdown || '').length) {
        current.markdown = section.markdown;
      }
      (section.sheetNames || []).forEach(name => {
        if (!current.sheetNames?.includes(name)) current.sheetNames?.push(name);
      });
      (section.localSheets || []).forEach(sheet => {
        if (!current.localSheets?.some(item => item.sheetName === sheet.sheetName)) {
          current.localSheets?.push(sheet);
        }
      });
    });
    return [...result.values()];
  }

  /** .md/.txt 本地 Markdown 段落：内容已在浏览器内，直接构造成审阅段落。 */
  function buildLocalMarkdownSections(uploadItems: UploadItem[]): ParsedReviewSection[] {
    return uploadItems
      .filter(item => item.sourceKind === 'markdown' && String(item.localMarkdown || '').trim())
      .map((item, index) => ({
        uploadId: item.uploadId || `${item.slotId || 'unscoped'}::${item.originalName}`,
        slotId: item.slotId || '',
        slotIndex: item.slotIndex ?? null,
        slotLabel: item.slotLabel || '',
        tableId: item.tableId || '',
        relatedTableIds: item.relatedTableIds || [],
        fileName: item.originalName,
        mergeKey: `markdown:${item.uploadId || index}`,
        markdown: String(item.localMarkdown || ''),
        previewUrl: '',
        sourceKey: '',
        sheetNames: [],
        localSheets: []
      }));
  }

  function buildLocalSpreadsheetSections(uploadItems: UploadItem[]): ParsedReviewSection[] {
    const sections = new Map<string, ParsedReviewSection>();
    uploadItems.filter(item => item.sourceKind === 'sheet').forEach(item => {
      const uploadId = item.uploadId || `${item.slotId || 'unscoped'}::${item.originalName}`;
      const mergeKey = `sheet:${uploadId}`;
      if (!sections.has(mergeKey)) {
        sections.set(mergeKey, {
          uploadId,
          slotId: item.slotId || '',
          slotIndex: item.slotIndex ?? null,
          slotLabel: item.slotLabel || '',
          tableId: item.tableId || '',
          relatedTableIds: item.relatedTableIds || [],
          fileName: item.originalName,
          mergeKey,
          markdown: '',
          previewUrl: '',
          sourceKey: '',
          sheetNames: [],
          localSheets: []
        });
      }
      const section = sections.get(mergeKey);
      if (!section) return;
      section.sheetNames?.push(item.sheetName);
      section.localSheets?.push({
        sheetName: item.sheetName,
        block: item.localBlock || { type: 'table', columns: [], rows: [], text: '' }
      });
    });
    return [...sections.values()];
  }

  async function runDocumentReview(sources: UploadReviewSourceInput[]): Promise<void> {
    await metadataRegistry.ready;
    const append = deps.getReviewFiles().length > 0;
    deps.reviewSubtitle.textContent = append ? '正在追加解析资料...' : '正在解析资料...';
    const uploadItems: UploadItem[] = [];
    for (const source of sources) uploadItems.push(...await buildUploadItems(source));
    const localSections = buildLocalSpreadsheetSections(uploadItems);
    const localMarkdownSections = buildLocalMarkdownSections(uploadItems);
    const localTotal = [...localSections, ...localMarkdownSections];
    const allSections: ParsedReviewSection[] = localTotal.length
      ? localTotal
      : uploadItems.map((item, index) => ({
        uploadId: item.uploadId || `${item.slotId || 'unscoped'}::${item.originalName || item.uploadFile.name}`,
        slotId: item.slotId || '',
        slotIndex: item.slotIndex ?? null,
        slotLabel: item.slotLabel || '',
        tableId: item.tableId || '',
        relatedTableIds: item.relatedTableIds || [],
        fileName: item.originalName || item.uploadFile.name,
        mergeKey: `file:${item.uploadId || index}`,
        markdown: '',
        previewUrl: '',
        sourceKey: '',
        sheetNames: [],
        localSheets: item.localBlock ? [{ sheetName: item.sheetName || '', block: item.localBlock }] : []
      }));
    // 客户示例入口要求与人工上传一致地走 FastGPT；既有人工 CSV 流程仍保留本地解析兼容。
    const isCustomerForecast = window.REVIEW_SOURCE === 'customer-workbook';
    // 客户工作簿的 Sheet 已经有真实本地解析结果，不再上传由 CSV 转出的临时文件。
    const documentItems = isCustomerForecast
      ? []
      : uploadItems.filter(item => item.sourceKind === 'file' && !['xlsx', 'xls', 'csv'].includes(extOf(item.originalName || item.uploadFile.name)));

    if (documentItems.length) {
      // Excel/CSV 已在浏览器本地按 Sheet 解析，不需要上传到 FastGPT。
      // 仅 PDF/Word 等文档才走远端上传与解析，避免客户真实 Excel 被预签名 PUT 误传导致 500。
      const config = getParseConfig();
      if (!config) throw new Error('Excel/CSV 可本地解析；PDF/Word 需要配置文档解析 Workflow。');
      const itemBatches = groupUploadItemsBySheetRound(documentItems);
      for (let batchIndex = 0; batchIndex < itemBatches.length; batchIndex += 1) {
        deps.uploadSub.textContent = `正在上传并解析第 ${batchIndex + 1}/${itemBatches.length} 批文档`;
        const uploaded: UploadedDocument[] = [];
        for (const item of itemBatches[batchIndex]) {
          uploaded.push(await uploadReviewFile(config, item));
        }
        try {
          const result = await parseWithWorkflow(config, uploaded);
          const parsedSections = result.sections.filter(section => Boolean(String(section.markdown || '').trim())) as ParsedReviewSection[];
          const batchSections = parsedSections.length
            ? parsedSections
            : splitMarkdownFiles(result.answer, uploaded);
          if (batchSections.length) allSections.push(...mergeSheetSections(batchSections, uploaded));
        } catch (error) {
          if (!isCustomerForecast) throw error;
          console.warn('[上传审阅] 客户资金预测远程解析失败，保留本地真实 Sheet 内容', error);
        }
      }
    }

    // 远程解析失败时保留本地 Sheet 内容，避免审阅页出现“解析 0 个文件”。
    const sections = allSections.length
      ? mergeReviewSectionsAcrossBatches(allSections)
      : buildLocalSpreadsheetSections(uploadItems).map((section, index) => ({
        ...section,
        mergeKey: section.mergeKey || `local:${index}`
      }));
    deps.reviewSubtitle.textContent = append
      ? `已追加解析 ${sections.length} 个文件，当前共 ${deps.getReviewFiles().length + sections.length} 个文件。`
      : `已解析 ${sections.length} 个文件，请核对还原内容。`;
    deps.renderReview(sections, append);
  }

  return {
    getParseConfig,
    readSpreadsheetSheets,
    buildUploadItems,
    uploadReviewFile,
    collectDetailSections,
    parseWithWorkflow,
    splitMarkdownFiles,
    mergeSheetSections,
    groupUploadItemsBySheetRound,
    mergeReviewSectionsAcrossBatches,
    buildLocalSpreadsheetSections,
    runDocumentReview
  };
}
