// 上传审阅页文档解析动作：本地表格预处理、文件上传、Workflow 解析与结果合并。
// 外部 Workflow 和 vendor 全局均从 unknown / 最小运行时契约开始收窄。

import { cleanText, trimCleanText } from '../../utils/text';
import { extOf } from '../../utils/file';
import { ensureXLSX } from '../../utils/vendor-loader';
import {
  normalizeDocumentMarkdown,
  extractWorkflowDocumentPayloads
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
  sourceKind: 'file' | 'sheet';
  localBlock: DocumentTableBlock | null;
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
        const header = matrix[0] || [];
        const rows = matrix.slice(1);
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
        const pseudoName = `${safePartName(originalBase)}---${safePartName(sheet.sheetName || `Sheet${index + 1}`)}.csv`;
        const csv = sheetBlockToCsv(sheet.block);
        const uploadFile = new File([csv], pseudoName, { type: 'text/csv;charset=utf-8' });
        return {
          ...context,
          // 同一 xlsx 的不同 Sheet 使用不同的模板表和标签集合。
          tableId: metadataRegistry.tableIdForSheet(
            new URLSearchParams(window.__UPLOAD_REVIEW_QUERY__ || window.location.search).get('target') || '',
            sheet.sheetName || '',
            context.tableId || ''
          ) || context.tableId || '',
          uploadFile,
          originalName: file.name,
          sheetName: sheet.sheetName || `Sheet ${index + 1}`,
          sourceKind: 'sheet' as const,
          localBlock: sheet.block
        };
      });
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
      if (!isRecord(value) || visited.has(value)) return;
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
      Object.values(node).forEach(child => walk(child));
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
    const allSections = buildLocalSpreadsheetSections(uploadItems);
    const documentItems = uploadItems.filter(item => item.sourceKind !== 'sheet');

    if (documentItems.length) {
      const config = getParseConfig();
      if (!config) throw new Error('Excel/CSV 可本地解析；PDF/Word 需要配置文档解析 Workflow。');
      const itemBatches = groupUploadItemsBySheetRound(documentItems);
      for (let batchIndex = 0; batchIndex < itemBatches.length; batchIndex += 1) {
        deps.uploadSub.textContent = `正在上传并解析第 ${batchIndex + 1}/${itemBatches.length} 批文档`;
        const uploaded: UploadedDocument[] = [];
        for (const item of itemBatches[batchIndex]) {
          uploaded.push(await uploadReviewFile(config, item));
        }
        const result = await parseWithWorkflow(config, uploaded);
        const parsedSections = result.sections.filter(section => Boolean(String(section.markdown || '').trim())) as ParsedReviewSection[];
        const batchSections = parsedSections.length
          ? parsedSections
          : splitMarkdownFiles(result.answer, uploaded);
        allSections.push(...mergeSheetSections(batchSections, uploaded));
      }
    }

    const sections = mergeReviewSectionsAcrossBatches(allSections);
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
