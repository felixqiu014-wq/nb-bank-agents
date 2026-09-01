// 上传审阅页文档解析动作：本地表格预处理、文件上传、Workflow 解析与结果合并。
// 外部 Workflow 和 vendor 全局均从 unknown / 最小运行时契约开始收窄。

import { cleanText, trimCleanText } from '../../utils/text';
import { extOf } from '../../utils/file';
import { isRecord } from '../../utils/coerce';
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
  DocumentImageMarker,
  DocumentTableBlock,
  UploadReviewSourceInput
} from '../../types/upload-review';
import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

interface SpreadsheetEmbeddedImage {
  imageId: string;
  cellRef: string;
  mediaPath: string;
  url: string;
  columnHeader: string;
  rowIndex: number;
}

interface LocalSheet {
  sheetName: string;
  block: DocumentTableBlock;
  embeddedImages?: SpreadsheetEmbeddedImage[];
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
  /** 外部资料系统提供的明确报销单号；没有时必须保持空，不做模糊匹配。 */
  claimId?: string;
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
  embeddedImages?: SpreadsheetEmbeddedImage[];
  /** .md/.txt 本地读取的 Markdown 原文：直接渲染，不再上传 FastGPT。 */
  localMarkdown?: string;
  /** 真实文件地址（已上传 URL / 安全的本地 objectURL / data:image），随确认数据保留并透传下游。 */
  previewUrl?: string;
  sourceKey?: string;
  uploadId?: string;
  slotId?: string;
  slotIndex?: number | null;
  slotLabel?: string;
  tableId?: string;
  relatedTableIds?: string[];
  /** 外部资料系统提供的明确报销单号；没有时不做模糊匹配。 */
  claimId?: string;
}

interface UploadedDocument extends UploadedFileRef {
  originalName?: string;
  sheetName?: string;
  sourceKind?: string;
  localBlock?: DocumentTableBlock | null;
  embeddedImages?: SpreadsheetEmbeddedImage[];
  sourceKey?: string;
  slotId?: string;
  slotIndex?: number | null;
  slotLabel?: string;
  tableId?: string;
  relatedTableIds?: string[];
  claimId?: string;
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
  claimId?: string;
  imageMarkers?: DocumentImageMarker[];
}

interface DocumentActionsDeps {
  reviewSubtitle: HTMLElement;
  uploadSub: HTMLElement;
  getReviewFiles: () => ReviewFile[];
  renderReview: (sections: ParsedReviewSection[], append: boolean) => void;
  parseMarkdownBlocks: (markdown: string, fileName?: string) => DocumentBlock[];
  looksLikeSheetSummaryTable: (block: DocumentBlock) => boolean;
  /** PDF 文档解析超时后的 PNG 图片元数据处理；不改变既有图片 Workflow 协议。 */
  onPdfFallback?: (item: UploadItem, section: ParsedReviewSection) => Promise<void>;
}

interface XlsxZipFile {
  content?: Uint8Array | string;
  [key: string]: unknown;
}

interface XlsxWorkbook {
  SheetNames: string[];
  Sheets: Record<string, unknown>;
  files?: Record<string, XlsxZipFile>;
}

interface XlsxRuntime {
  read: (source: unknown, options: Record<string, unknown>) => XlsxWorkbook;
  utils: {
    sheet_to_json: (sheet: unknown, options: Record<string, unknown>) => unknown;
  };
}

const PDF_PROCESSING_TIMEOUT_MS = 30_000;

function pdfTimeoutError(fileName: string): Error {
  const error = new Error(`PDF 处理超过 30 秒：${fileName}`);
  error.name = 'PdfProcessingTimeout';
  return error;
}

async function withPdfTimeout<T>(
  promise: Promise<T>,
  fileName: string,
  timeoutMs = PDF_PROCESSING_TIMEOUT_MS
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(pdfTimeoutError(fileName)), timeoutMs);
  });
  try {
    return await Promise.race([promise, timeout]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/** 在浏览器本地渲染 PDF 第一页，转成可交给图片字段 Workflow 的 PNG。 */
export async function renderPdfFirstPageToPng(file: File): Promise<File> {
  pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;
  const pdf = await pdfjsLib.getDocument({
    data: new Uint8Array(await file.arrayBuffer())
  }).promise;
  try {
    const page = await pdf.getPage(1);
    const viewport = page.getViewport({ scale: 1.5 });
    const canvas = globalThis.document.createElement('canvas');
    canvas.width = Math.ceil(viewport.width);
    canvas.height = Math.ceil(viewport.height);
    const context = canvas.getContext('2d');
    if (!context) throw new Error(`PDF 转 PNG 失败：浏览器不支持 Canvas（${file.name}）`);
    await page.render({ canvasContext: context, viewport }).promise;
    const blob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(value => value
        ? resolve(value)
        : reject(new Error(`PDF 转 PNG 失败：无法生成图片（${file.name}）`)), 'image/png');
    });
    return new File([blob], file.name.replace(/\.pdf$/i, '-page-1.png'), { type: 'image/png' });
  } finally {
    await pdf.destroy();
  }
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

function xlsxRuntime(): XlsxRuntime | null {
  return window.XLSX as unknown as XlsxRuntime | null;
}

function zipText(file: XlsxZipFile | undefined): string {
  if (!file?.content) return '';
  if (typeof file.content === 'string') return file.content;
  return new TextDecoder().decode(file.content);
}

function normalizeZipPath(value: string): string {
  return value.replace(/^\/+/, '').replace(/^\.\//, '');
}

function imageIdFromFormula(value: unknown): string {
  const match = String(value || '').match(/DISPIMG\(\s*["']([^"']+)["']/i);
  return match?.[1] || '';
}

function imageMediaMap(workbook: XlsxWorkbook): Map<string, { mediaPath: string; url: string }> {
  const files = workbook.files || {};
  const relations = new Map<string, string>();
  const relationText = zipText(files['xl/_rels/cellimages.xml.rels']);
  const relationPattern = /<Relationship\b[^>]*\bId=["']([^"']+)["'][^>]*\bTarget=["']([^"']+)["'][^>]*\/?>(?:<\/Relationship>)?/gi;
  let relationMatch: RegExpExecArray | null;
  while ((relationMatch = relationPattern.exec(relationText)) !== null) {
    relations.set(relationMatch[1], normalizeZipPath(`xl/${relationMatch[2].replace(/^\.\.\//, '')}`));
  }
  const result = new Map<string, { mediaPath: string; url: string }>();
  const cellImagesText = zipText(files['xl/cellimages.xml']);
  const imagePattern = /<xdr:cNvPr\b[^>]*\bname=["']([^"']+)["'][\s\S]*?<a:blip\b[^>]*\br:embed=["']([^"']+)["'][^>]*\/?>(?:<\/a:blip>)?/gi;
  let imageMatch: RegExpExecArray | null;
  while ((imageMatch = imagePattern.exec(cellImagesText)) !== null) {
    const mediaPath = relations.get(imageMatch[2]) || '';
    if (!mediaPath) continue;
    const content = files[mediaPath]?.content;
    let url = '';
    if (content) {
      const extension = mediaPath.split('.').pop()?.toLowerCase() || 'png';
      const mime = extension === 'jpg' || extension === 'jpeg' ? 'image/jpeg' : extension === 'webp' ? 'image/webp' : 'image/png';
      const bytes = typeof content === 'string'
        ? Uint8Array.from(content, char => char.charCodeAt(0))
        : content;
      url = URL.createObjectURL(new Blob([bytes.buffer as ArrayBuffer], { type: mime }));
    }
    result.set(imageMatch[1], { mediaPath, url });
  }
  return result;
}

function extractEmbeddedImages(
  workbook: XlsxWorkbook,
  sheet: unknown,
  columns: string[],
  headerRowIndex: number
): SpreadsheetEmbeddedImage[] {
  const mediaMap = imageMediaMap(workbook);
  if (!mediaMap.size || !sheet || typeof sheet !== 'object') return [];
  const result: SpreadsheetEmbeddedImage[] = [];
  Object.entries(sheet as Record<string, unknown>).forEach(([cellRef, rawCell]) => {
    if (!/^[A-Z]+\d+$/i.test(cellRef)) return;
    const cell = rawCell && typeof rawCell === 'object' ? rawCell as Record<string, unknown> : {};
    const imageId = imageIdFromFormula(cell.f || cell.v);
    const image = imageId ? mediaMap.get(imageId) : undefined;
    if (!image) return;
    const rowNumber = Number(cellRef.match(/\d+$/)?.[0] || 0);
    const rowIndex = rowNumber - 1 - headerRowIndex;
    if (rowIndex < 0) return;
    const columnLetters = cellRef.match(/^[A-Z]+/i)?.[0] || '';
    let columnIndex = 0;
    for (const letter of columnLetters.toUpperCase()) columnIndex = columnIndex * 26 + letter.charCodeAt(0) - 64;
    columnIndex -= 1;
    result.push({
      imageId,
      cellRef: cellRef.toUpperCase(),
      mediaPath: image.mediaPath,
      url: image.url,
      columnHeader: columns[columnIndex] || '',
      rowIndex
    });
  });
  return result;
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
      const workbook = xlsx.read(source, {
        type: ext === 'csv' ? 'string' : 'array',
        cellFormula: true,
        bookFiles: ext !== 'csv'
      });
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
          },
          embeddedImages: ext === 'csv'
            ? []
            : extractEmbeddedImages(workbook, sheet, columns, headerRowIndex)
        };
      }).filter(item => item.block.columns.length || item.block.rows.length);
    } catch {
      return [];
    }
  }

  async function mapWithConcurrency<T, R>(
    items: T[],
    worker: (item: T, index: number) => Promise<R>,
    concurrency = 3
  ): Promise<R[]> {
    const results = new Array<R>(items.length);
    let nextIndex = 0;
    const runWorker = async (): Promise<void> => {
      while (true) {
        const index = nextIndex;
        nextIndex += 1;
        if (index >= items.length) return;
        results[index] = await worker(items[index], index);
      }
    };
    await Promise.all(Array.from({
      length: Math.min(Math.max(1, concurrency), items.length || 1)
    }, () => runWorker()));
    return results;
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
      relatedTableIds: source.relatedTableIds,
      claimId: typeof source.claimId === 'string' ? source.claimId.trim() : '',
      // 真实文件地址/内容随 source 透传：场景宿主（Audit/ReviewFileNav 组包）恢复确认数据时
      // 携带 previewUrl/sourceKey/markdown，本地渲染与确认数据保留都优先使用它们。
      previewUrl: safeImageUrl(source.previewUrl),
      sourceKey: String(source.sourceKey || '')
    };
    if (['xlsx', 'xls', 'csv'].includes(ext) && localSheets.length) {
      // 保留原始 XLSX/XLS/CSV 文件作为一个审阅文件；Sheet 只作为文件内部页签，
      // 不再伪造「文件---Sheet.csv」文件，避免破坏用户对原始工作簿的认知。
      return localSheets.map((sheet, index) => ({
          ...context,
          // 表格归属：sheet 名匹配（templateSheet/label）→ 列头推断（financing 多 Sheet 入口，
          // 表头即表身份：授信机构/授信额度 → creditFacility 等）→ 槽位 primaryTableId。
          tableId: (() => {
            const target = new URLSearchParams(window.__UPLOAD_REVIEW_QUERY__ || window.location.search).get('target') || '';
            const bySheet = metadataRegistry.tableIdForSheet(target, sheet.sheetName || '', context.tableId || '');
            if (bySheet && bySheet !== context.tableId) return bySheet;
            const byColumns = metadataRegistry.tableIdForColumns(target, sheet.block?.columns || [], bySheet || context.tableId || '');
            return byColumns || context.tableId || '';
          })(),
          uploadFile: file,
          originalName: file.name,
          sheetName: sheet.sheetName || `Sheet ${index + 1}`,
          sourceKind: 'sheet' as const,
          localBlock: sheet.block
        }));
    }
    // .md/.txt 本身即为纯文本 Markdown：优先使用 source 携带的真实内容（场景宿主从确认数据恢复时
    // 重建的 File 可能不带内容，只有 markdown/content 字段），否则本地读取。
    if (['md', 'txt'].includes(ext)) {
      const providedMarkdown = String(source.markdown ?? source.content ?? '').trim();
      let markdown = providedMarkdown || await file.text();
      // 序列化保存的 blob: objectURL 在页面刷新后失效：存在真实已上传/安全 URL 时，
      // 把失效的 blob 图片引用替换为真实地址，保证图片预览不退化。
      if (context.previewUrl && /!\[[^\]]*\]\(blob:[^)\s]+\)/.test(markdown)) {
        markdown = markdown.replace(/!\[([^\]]*)\]\(blob:[^)\s]+\)/g, `![$1](${context.previewUrl})`);
      }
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
    // 图片必须作为原始文件上传，不能提前降级成 blob Markdown；上传完成后由 signed.previewUrl
    // 作为文档上下文中的真实图片地址。source.previewUrl 仅作为已有远程地址的兼容输入。
    if (['png', 'jpg', 'jpeg', 'webp', 'bmp', 'gif'].includes(ext)) {
      return [{
        ...context,
        uploadFile: file,
        originalName: file.name,
        sheetName: '',
        sourceKind: 'file' as const,
        localBlock: null,
        previewUrl: safeImageUrl(source.previewUrl) || safeImageUrl(source.url) || ''
      }];
    }
    return [{
      ...context,
      uploadFile: file,
      originalName: file.name,
      sheetName: '',
      sourceKind: 'file',
      localBlock: null,
      // PDF 先用本地 object URL 展示，远程 Workflow 完成后再用解析正文替换，
      // 避免本地 Excel/图片先渲染时 PDF 标签暂时消失。
      previewUrl: context.previewUrl || (ext === 'pdf' && typeof URL.createObjectURL === 'function'
        ? URL.createObjectURL(file)
        : '')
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
      embeddedImages: item.embeddedImages || [],
      sourceKey: signed.key || '',
      uploadId: item.uploadId,
      slotId: item.slotId,
      slotIndex: item.slotIndex,
      slotLabel: item.slotLabel,
      tableId: item.tableId,
      relatedTableIds: item.relatedTableIds,
      claimId: item.claimId
    };
  }

  function safeDecode(value = ''): string {
    try { return decodeURIComponent(String(value)); }
    catch { return String(value); }
  }

  /**
   * 安全的图片地址收窄：仅放行 http(s)（FastGPT/外链）、blob:（本地 objectURL）、data:image/ 与相对路径，
   * 拒绝 javascript:/data:text 等注入。真实上传方案的已上传 URL / 本地 objectURL 都走这里，
   * 不引入任何 fixture/demo 分支。
   */
  function safeImageUrl(value: unknown): string {
    const url = String(value || '').trim();
    if (!url) return '';
    if (/^(?:https?:|blob:|data:image\/)[^\s"']+$/i.test(url)) return url;
    if (/^\/(?!\/)/.test(url)) return url;
    return '';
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
          // 本次上传实测地址优先：workflow 回传的 url 可能是工作流内部登记的旧文件 id（实测 500 unAuthFile），
          // 本次 presign 拿到的 previewUrl 才是保证可访问的。
          previewUrl: file.url || payload.previewUrl || '',
          sourceKey: file.sourceKey || payload.sourceKey || ''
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
            claimId: uploaded?.claimId || '',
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
          claimId: meta?.claimId || '',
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
          claimId: meta.claimId || '',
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
    const documentItems = uploadItems.filter(item => item.sourceKind !== 'sheet');
    // 同一批 PDF 必须一次性发送给文档解析 Workflow；FastGPT 会在一个 SSE 流中返回每个文件的文字。
    // 之前按文件拆批，导致 3 张发票被拆成 3 个并发会话，无法复现平台约 10 秒的成功链路。
    if (documentItems.length) fileGroups.push(documentItems);
    const seen = new Set<string>();
    uploadItems.forEach(item => {
      if (item.sourceKind !== 'sheet' || seen.has(item.originalName)) return;
      seen.add(item.originalName);
      fileGroups.push(uploadItems.filter(upload => upload.originalName === item.originalName));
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
        claimId: item.claimId || '',
        fileName: item.originalName,
        mergeKey: `markdown:${item.uploadId || index}`,
        markdown: String(item.localMarkdown || ''),
        // 真实文件地址随本地内容一起进入审阅模型，避免确认/组包后丢失（图片的已上传/安全 URL）。
        previewUrl: item.previewUrl || '',
        sourceKey: item.sourceKey || '',
        sheetNames: [],
        localSheets: []
      }));
  }

  /** 图片先只进入文档模型并保留待上传标记；禁止在解析阶段伪造 blob URL。 */
  function buildLocalImageSections(uploadItems: UploadItem[]): ParsedReviewSection[] {
    return uploadItems
      .filter(item => item.sourceKind === 'file' && ['png', 'jpg', 'jpeg', 'webp', 'bmp', 'gif'].includes(extOf(item.originalName || item.uploadFile.name)))
      .map((item, index) => {
        const previewUrl = item.previewUrl || URL.createObjectURL(item.uploadFile);
        return {
          uploadId: item.uploadId || `${item.slotId || 'unscoped'}::${item.originalName}`,
          slotId: item.slotId || '',
          slotIndex: item.slotIndex ?? null,
          slotLabel: item.slotLabel || '',
          tableId: item.tableId || '',
          relatedTableIds: item.relatedTableIds || [],
          claimId: item.claimId || '',
          fileName: item.originalName,
          mergeKey: `image:${item.uploadId || index}`,
          // 仅用于当前文档画布预览；imageMarker.url 仍为空，点击时才上传。
          markdown: `![${item.originalName}](${previewUrl})`,
          previewUrl,
          sourceKey: item.sourceKey || '',
          imageMarkers: [{
            imageId: `image-pending-${item.uploadId || item.originalName || index}`,
            type: 'image',
            url: '',
            filename: item.originalName,
            sectionId: '',
            headingPath: [],
            contextText: '',
            uploadStatus: 'pending'
          }],
          sheetNames: [],
          localSheets: []
        };
      });
  }

  /** 远程文档尚未返回正文时，先展示 PDF 本地预览占位；解析完成后按 uploadId 替换。 */
  function buildLocalDocumentSections(uploadItems: UploadItem[]): ParsedReviewSection[] {
    return uploadItems
      .filter(item => extOf(item.originalName || item.uploadFile.name) === 'pdf')
      .map((item, index) => {
        const uploadId = item.uploadId || item.originalName || `pdf-${index}`;
        // 客户示例和人工上传的本地 PDF 通常没有 previewUrl，不能因此从文件导航中丢失。
        const previewUrl = item.previewUrl || URL.createObjectURL(item.uploadFile);
        return {
          uploadId,
          slotId: item.slotId || '',
          slotIndex: item.slotIndex ?? null,
          slotLabel: item.slotLabel || '',
          tableId: item.tableId || '',
          relatedTableIds: item.relatedTableIds || [],
          claimId: item.claimId || '',
          fileName: item.originalName,
          mergeKey: `file:${uploadId}`,
          markdown: '',
          previewUrl,
          sourceKey: item.sourceKey || '',
          sheetNames: [],
          localSheets: []
        };
      });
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
          claimId: item.claimId || '',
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
    // 本地文件读取彼此独立，使用受限并发避免大批量资料同时占满主线程/内存。
    const sourceItems = await mapWithConcurrency(
      sources,
      source => buildUploadItems(source),
      3
    );
    const uploadItems: UploadItem[] = sourceItems.flat();
    const localSections = buildLocalSpreadsheetSections(uploadItems);
    const localMarkdownSections = buildLocalMarkdownSections(uploadItems);
    const localImageSections = buildLocalImageSections(uploadItems);
    // PDF 也先进入文件导航，正文仍由远程解析结果替换，不能因为本地存在 Excel/图片而被丢弃。
    const documentItems = uploadItems.filter(item => (
      item.sourceKind === 'file'
      && !['xlsx', 'xls', 'csv', 'png', 'jpg', 'jpeg', 'webp', 'bmp', 'gif'].includes(extOf(item.originalName || item.uploadFile.name))
    ));
    const localDocumentSections = buildLocalDocumentSections(documentItems);
    const localTotal = [
      ...localSections,
      ...localMarkdownSections,
      ...localImageSections,
      ...localDocumentSections
    ];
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
    // documentItems 已在本地占位阶段计算；客户工作簿不再上传由 CSV 转出的临时文件。

    let renderedProgressively = false;
    let progressiveErrorCount = 0;
    // 先渲染本地可用内容（Excel/CSV、图片、Markdown），远程 PDF/Word 在后台解析完成后逐批追加。
    // 这样用户无需等待整包远程请求结束即可开始查看申请单和已上传影像。
    if (localTotal.length) {
      deps.renderReview(localTotal, append);
      renderedProgressively = true;
      deps.uploadSub.textContent = documentItems.length
        ? `本地资料已显示，${documentItems.length} 份文档正在后台解析…`
        : '本地资料已显示，请核对还原内容。';
    }

    if (documentItems.length) {
      // Excel/CSV 已在浏览器本地按 Sheet 解析，不需要上传到 FastGPT。
      // 仅 PDF/Word 等文档才走远端上传与解析，避免客户真实 Excel 被预签名 PUT 误传导致 500。
      const config = getParseConfig();
      if (!config) {
        if (!renderedProgressively) throw new Error('Excel/CSV 可本地解析；PDF/Word 需要配置文档解析 Workflow。');
        deps.reviewSubtitle.textContent = '本地资料已解析，远程文档解析待配置后重试';
      } else {
        const itemBatches = groupUploadItemsBySheetRound(documentItems);
        const errors: string[] = [];
        let nextBatchIndex = 0;
        let completedBatches = 0;
        const worker = async (): Promise<void> => {
          while (true) {
            const batchIndex = nextBatchIndex;
            nextBatchIndex += 1;
            if (batchIndex >= itemBatches.length) return;
            const batch = itemBatches[batchIndex];
            try {
              deps.uploadSub.textContent = `后台解析文档 ${completedBatches + 1}/${itemBatches.length}…`;
              // 将上传 + 文档解析整体纳入 30 秒窗口；避免预签名上传本身卡住时迟迟不触发图片兜底。
              const processing = (async (): Promise<ParsedReviewSection[]> => {
                const uploaded = await Promise.all(batch.map(item => uploadReviewFile(config, item)));
                const result = await parseWithWorkflow(config, uploaded);
                const parsedSections = result.sections.filter(section => Boolean(String(section.markdown || '').trim())) as ParsedReviewSection[];
                const batchSections = parsedSections.length
                  ? parsedSections
                  : splitMarkdownFiles(result.answer, uploaded);
                return batchSections.length ? mergeSheetSections(batchSections, uploaded) : [];
              })();
              // 只对单个 PDF 设 30 秒超时；原请求附加 catch，避免超时后远端流结束时产生未处理拒绝。
              const singlePdf = batch.length === 1 && /\.pdf$/i.test(batch[0].originalName || batch[0].uploadFile.name);
              processing.catch(() => undefined);
              let normalizedSections: ParsedReviewSection[];
              let usedPdfFallback = false;
              try {
                normalizedSections = await (singlePdf
                  ? withPdfTimeout(processing, batch[0].originalName || batch[0].uploadFile.name)
                  : processing);
              } catch (error) {
                if (!(singlePdf && error instanceof Error && error.name === 'PdfProcessingTimeout')) throw error;
                const sourceItem = batch[0];
                usedPdfFallback = true;
                deps.uploadSub.textContent = `PDF 解析超时，正在转 PNG 并切换图片识别：${sourceItem.originalName}…`;
                const png = await withPdfTimeout(
                  renderPdfFirstPageToPng(sourceItem.uploadFile),
                  `${sourceItem.originalName}（PNG 转换）`,
                  10_000
                );
                const fallbackItem: UploadItem = {
                  ...sourceItem,
                  uploadFile: png,
                  originalName: png.name,
                  sourceKind: 'file',
                  previewUrl: ''
                };
                // 预览内容切换为 PNG，但页签和业务归属仍保留原 PDF 名称，避免用户以为发票被删除。
                const fallbackSections = buildLocalImageSections([fallbackItem]).map(section => ({
                  ...section,
                  fileName: sourceItem.originalName,
                  mergeKey: `file:${sourceItem.uploadId || sourceItem.originalName}`
                }));
                normalizedSections = fallbackSections;
                if (fallbackSections.length) {
                  allSections.push(...fallbackSections);
                  deps.renderReview(
                    mergeReviewSectionsAcrossBatches(fallbackSections),
                    renderedProgressively || Boolean(deps.getReviewFiles().length)
                  );
                  renderedProgressively = true;
                  await deps.onPdfFallback?.(fallbackItem, fallbackSections[0]);
                }
              }
              if (normalizedSections.length && !usedPdfFallback) {
                allSections.push(...normalizedSections);
                // 每个远程批次完成即追加，保持既有 payload/Workflow 不变。
                deps.renderReview(
                  mergeReviewSectionsAcrossBatches(normalizedSections),
                  renderedProgressively || Boolean(deps.getReviewFiles().length)
                );
                renderedProgressively = true;
              }
            } catch (error) {
              if (!isCustomerForecast) errors.push(error instanceof Error ? error.message : String(error || '未知错误'));
              else console.warn('[上传审阅] 客户资金预测远程解析失败，保留本地真实 Sheet 内容', error);
            } finally {
              completedBatches += 1;
              deps.uploadSub.textContent = `后台解析文档 ${completedBatches}/${itemBatches.length}…`;
            }
          }
        };
        // 解析 Workflow 是流式长连接，限制为 2 路避免同时上传/建流触发网关限流；本地内容仍先行展示。
        await Promise.all(Array.from({ length: Math.min(2, itemBatches.length) }, () => worker()));
        progressiveErrorCount = errors.length;
        if (errors.length && !renderedProgressively) throw new Error(errors.join('；'));
        if (errors.length) deps.reviewSubtitle.textContent = `部分文档解析失败，已保留可用材料（${errors.length} 份待重试）`;
      }
    }

    // 若没有本地内容且远程批次未逐步渲染，最后一次性渲染结果；正常路径已在上面渐进追加。
    if (!renderedProgressively) {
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
    } else if (!progressiveErrorCount) {
      deps.reviewSubtitle.textContent = '资料已显示，远程文档正在后台解析或已完成。';
    }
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
