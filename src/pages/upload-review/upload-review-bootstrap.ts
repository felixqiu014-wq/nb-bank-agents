// 上传审阅页 Bootstrap：承载页面初始化与遗留业务逻辑（TS 迁移版）。
// 行为与 legacy JS 完全一致：window.* 跨窗口协议、全局 DOM 查询、渲染与事件绑定均保持不变。

import { createUploadReviewAnnotationActions } from './upload-review-annotation-actions';
import { createUploadReviewDocumentMetadataActions } from './upload-review-document-metadata-actions';
import { createUploadReviewDocumentActions } from './upload-review-document-actions';
import { createUploadReviewBotActions, summarizeDocumentSections, summarizeFieldAlignment } from './upload-review-bot-actions';
import { createUploadReviewFileActions } from './upload-review-file-actions';
import { createUploadReviewFlowActions } from './upload-review-flow-actions';
import { createUploadReviewTagActions } from './upload-review-tag-actions';
import { createUploadReviewTableEvents } from './upload-review-table-events';
import { createUploadReviewTabEvents } from './upload-review-tab-events';
import { createUploadReviewTemplateActions } from './upload-review-template-actions';
import type { UploadReviewTemplate } from './upload-review-template-actions';
import { cleanText, escapeHtml } from '../../utils/text';
import { resolveMetadataTag } from '../../utils/metadata-tag';
import { extOf } from '../../utils/file';
import { downloadBlob } from '../../utils/download';
import { readJson, writeJson } from '../../utils/storage';
import { saveReviewDataset } from '../../services/storage/review-dataset-store';
import { mergeConfirmedReimburseMaterials } from '../../services/reimburse/reimburse-material-persistence';
import { analysisRowTableConfig, sampleParsedFileName } from '../../config/upload-review-samples';
import { metadataRegistry } from '../../services/metadata/metadata-registry';
import { resolveDocumentParseConfig } from '../../services/fastgpt/document-parse.service';
import { uploadChatFile } from '../../services/fastgpt/file-upload.service';
import type {
  MetadataField,
  MetadataTag,
  MetadataTagGroup
} from '../../services/metadata/metadata-registry';
import { stripSheetHeaderRows } from '../../utils/sheet-header-rows';
import {
  createDocumentModel,
  hashText,
  rebuildDocumentModel,
  serializeDocumentForStorage
} from './upload-review-document-model';
import {
  renderDocumentCanvas,
  renderDocumentOutline,
  snapshotDocumentBlocks,
  renderMetadataReviewTable,
  syncMetadataValueFromCell,
  applyMetadataEvidenceMarkers,
  highlightEvidence,
  clearEvidenceHighlight,
  isImmersiveLayout,
  settleCanvasAnimations,
  renderInlineMarkdownHtml
} from './upload-review-text-canvas';
import { hydrateReviewImages, hydrateFastGPTPdfPreview, isFastGPTFileUrl } from '../../utils/review-image-loader';
import type { FastGPTFilePart } from '../../types/fastgpt';
import type {
  DocumentBlock,
  DocumentTableBlock,
  MetadataEvidenceReference,
  MetadataExtractionResult,
  MetadataSchema,
  UploadReviewConfirmedData,
  UploadReviewDocumentModel,
  UploadReviewPageApi,
  UploadReviewSourceInput
} from '../../types/upload-review';
import type { BotRuntimeLike } from '../../types/bot';
import type {
  DocumentRemark,
  MappingDraft,
  DocumentMetadataState,
  ReviewFile,
  ReviewSheet,
  TextSelectionPayload
} from './upload-review-state';
import {
  buildMergedSheet,
  decodeDocumentExtractionsBySection,
  decodeFieldAnnotationCollection,
  MERGED_SHEET_NAME
} from './upload-review-state';
import { createDocumentMetadataStateStore } from './upload-review-document-metadata-state';
import type { FieldExtractionCollection } from '../../services/fastgpt/schema-collection';
import {
  attachReimburseMaterialMetadata,
  buildReimburseMaterialManifest
} from '../../services/reimburse/reimburse-material-linker';

/** 字段标签分组：带 index signature，兼容 tag-actions / annotation-actions 两组依赖。 */
interface FieldTagGroup extends MetadataTagGroup {
  [key: string]: unknown;
}

interface TagDropData {
  key?: string;
  label?: string;
  sourceGroup?: string;
  [key: string]: unknown;
}

interface RestoredMappingItem {
  columnIndex?: number;
  key?: string;
  label?: string;
  sourceTag?: string;
  canonicalKey?: string;
  requiresReview?: boolean;
}

interface RestoredMappingDraft {
  tableId?: string;
  sheetName?: string;
  savedAt: number;
  mappings: RestoredMappingItem[];
  fromTemplate?: boolean;
  /** AI 归一结果：优先于静态模板，避免重渲染时被旧模板覆盖。 */
  origin?: 'ai' | 'manual';
}

interface ForecastMappingTemplates {
  tables?: Record<string, Record<string, RestoredMappingItem[]>>;
}

interface ColumnMappingItem {
  columnIndex: number;
  label: string;
  key: string;
  sourceHeader: string;
  metadataRef: string;
  type: string;
  requirement: string;
  requiresReview: boolean;
}

interface SerializedSheetTable {
  fileIndex: number;
  sheetIndex: number;
  uploadId: string;
  slotId: string;
  slotLabel: string;
  tableId: string;
  relatedTableIds: string[];
  fileName: string;
  sheetName: string;
  mappings: ColumnMappingItem[];
  records: Record<string, string>[];
}

/** renderReview 输入元素（来自解析动作或测试注入，只要求用到的字段）。 */
interface RenderReviewInput {
  fileName?: string;
  markdown?: string;
  localSheets?: ReviewSheet[];
  uploadId?: string;
  sourceKey?: string;
  sourceKind?: string;
  previewUrl?: string;
  slotId?: string;
  slotIndex?: number | null;
  slotLabel?: string;
  tableId?: string;
  relatedTableIds?: string[];
  [key: string]: unknown;
}

type ReviewFileLike = Pick<ReviewFile, 'sheets' | 'tableId' | 'fileName'> & { [key: string]: unknown };

function scrollableAncestors(element: HTMLElement | null | undefined): HTMLElement[] {
  const result: HTMLElement[] = [];
  let node = element?.parentElement;
  while (node && node !== document.documentElement) {
    const style = getComputedStyle(node);
    if (/(auto|scroll|overlay)/.test(style.overflowY)) result.push(node);
    node = node.parentElement;
  }
  return result;
}

export interface UploadReviewBootstrapOptions {
  scope?: HTMLElement | null;
}

export function mountUploadReviewBootstrap(
  { scope = null }: UploadReviewBootstrapOptions = {}
): () => void {
  const sessionEvents = new AbortController();
  let disposed = false;
  // 组件化宿主等场景兜底：确保沉浸式文本审阅布局已声明，避免文档正文退化为纯文本。
  if (window.UPLOAD_REVIEW_TEXT_LAYOUT !== 'immersive') {
    window.UPLOAD_REVIEW_TEXT_LAYOUT = 'immersive';
  }
  // 抽屉宿主：跟踪内容滚动容器，覆盖层与选中气泡需跟随滚动或隐藏。
  const trackedScrollContainers = new Set<HTMLElement>();
  const uploadStage = document.querySelector<HTMLElement>('.upload-stage')!;
  const uploadBox = document.getElementById('uploadBox')!;
  const fileInput = document.getElementById('fileInput') as HTMLInputElement;
  const taskQueue = document.getElementById('taskQueue')!;
  const rollerTrack = document.getElementById('rollerTrack')!;
  const taskTexts = ['正在接收上传文件', '正在识别文件类型', '正在建立上传任务', '正在推送至智能体工作流', '文件已进入处理队列'];
  const taskCards = taskTexts.map((text) => {
    const item = document.createElement('div');
    item.className = 'roller-card is-hidden';
    item.textContent = text;
    rollerTrack.appendChild(item);
    return item;
  });
  const uploadMain = document.getElementById('uploadMain')!;
  const uploadSub = document.getElementById('uploadSub')!;
  const fileName = document.getElementById('fileName')!;
  const reviewCanvas = document.getElementById('reviewCanvas')!;
  let uploadReviewBotRuntime: BotRuntimeLike | null = null;
  const reviewSubtitle = document.getElementById('reviewSubtitle')!;
  const fileTabs = document.getElementById('fileTabs')!;
  const reviewHeadCenter = document.querySelector<HTMLElement>('.review-head-center');
  const fileInfoTitle = document.getElementById('fileInfoTitle')!;
  const fileInfoSummary = document.getElementById('fileInfoSummary')!;
  const warningList = document.getElementById('warningList')!;
  const reviewContent = document.getElementById('reviewContent')!;
  const reviewBody = document.getElementById('reviewBody')!;
  const reviewSide = document.getElementById('reviewSide')!;
  const reviewSideToggle = document.getElementById('reviewSideToggle')!;
  const tagPanel = document.getElementById('tagPanel')!;
  const documentOutlinePanel = document.getElementById('documentOutlinePanel')!;
  const documentOutline = document.getElementById('documentOutline')!;
  const documentRemarkPanel = document.getElementById('documentRemarkPanel')!;
  const confirmReviewBtn = document.getElementById('confirmReviewBtn')!;
  const nextStepBtn = document.getElementById('nextStepBtn')!;
  const sheetTabs = document.getElementById('sheetTabs')!;
  const templateNameInput = document.getElementById('templateNameInput') as HTMLInputElement;
  const templateSelect = document.getElementById('templateSelect') as HTMLSelectElement;
  const templateFileInput = document.getElementById('templateFileInput') as HTMLInputElement;
  const templateMessage = document.getElementById('templateMessage')!;
  const tagInput = document.getElementById('tagInput') as HTMLInputElement;
  const tagList = document.getElementById('tagList')!;
  const tagGroupList = document.getElementById('tagGroupList')!;
  const tagGroupInput = document.getElementById('tagGroupInput') as HTMLInputElement;
  let timer: number | null = null;
  let reviewFiles: ReviewFile[] = [];
  let documentExtractions: MetadataExtractionResult = {
    schemaVersion: 'document_metadata_v1',
    fields: [],
    errors: [],
    validFieldCount: 0,
    invalidFieldCount: 0
  } as unknown as MetadataExtractionResult;
  let metadataStateLoaded = false;
  // 图片识别结果按 documentId 保存，切换文件后继续后台回写，切回时恢复对应图片卡片。
  const imageMetadataDrafts = new Map<string, MetadataExtractionResult>();
  let activeEvidenceFocus: MetadataEvidenceReference | null = null;
  let activeTextSelection: TextSelectionPayload | null = null;
  let textSelectionPopover: HTMLDivElement | null = null;
  let documentRemarks: DocumentRemark[] = [];
  let documentRemarksCollapsed = true;
  let reviewSideExpanded = false;
  let activeRemarkId = '';
  let lastRenderedRemarkDocumentId = '';
  let activeReviewIndex = 0;
  let activeSheetIndex = 0;
  let activeColumnIndex = 0;
  let autoAlignEnabled = true;
  let autoAlignRunning = false;
  let activeAnnotationController: AbortController | null = null;
  // AI 字段归一批处理态：按文件索引维护（参照字段归一工作台的标签旋转 + 视图锁定交互）。
  // 任务在后台继续运行，切换文件/Sheet 不取消；结果写回发起时文件草稿，切回即可看到。
  const aiWorkingFiles = new Set<number>();
  // 多 Sheet 文件的「合并 Sheets」视图开关（字段归一合并审阅视图，不改变真实 sheet 下标）。
  let mergedSheetView = false;
  let mergedTableView = false;
  let mergeToolbarObserver: MutationObserver | null = null;
  let mergedDocumentView = false;
  let tagSearchKeyword = '';
  let activeFieldTagGroups: FieldTagGroup[] = [];
  let activeTagGroupName = '核心标签';
  // AI 返回但未能匹配当前 Agent 元数据的标签，仅用于告知用户，不允许参与映射或计算。
  const externalTagsByScope = new Map<string, MetadataTag[]>();
  const TEMPLATE_STORAGE_KEY = `bon_field_mapping_templates_v2_${getReviewTarget() || 'unknown'}`;
  const IMAGE_METADATA_STORAGE_KEY_PREFIX = 'bon_image_metadata_extractions_v1_';
  const DRAFT_KEY_PREFIX = 'bon_mapping_draft_v2_';
  const TEXT_SELECTION_TRANSFER_TYPE = 'application/x-meridian-text-selection';
  const DOCUMENT_REMARK_STORAGE_KEY_PREFIX = 'bon_document_selection_remarks_v1_';
  const DOCUMENT_REMARK_COLLAPSED_STORAGE_KEY_PREFIX = 'bon_document_remarks_collapsed_v1_';
  const REVIEW_SIDE_EXPANDED_STORAGE_KEY_PREFIX = 'bon_review_side_expanded_v1_';
  // 防止异步 restoreMappingDraft 在 AI 结果写入后继续回灌旧草稿。
  let mappingDraftRevision = 0;

  function draftKey(fileName?: string, sheetName?: string, tableId = ''): string {
    return `${DRAFT_KEY_PREFIX}${getReviewTarget()}::${tableId || 'unscoped'}::${fileName || ''}::${sheetName || ''}`;
  }

  function snapshotTable(table: HTMLTableElement): { columns: string[]; rows: string[][] } {
    const columns = [...table.querySelectorAll('.original-head th, .original-head td')]
      .filter(cell => !cell.classList.contains('control-cell'))
      .map(cell => cell.textContent?.trim() || '');
    const rowOffset = table.querySelector('.key-row') ? 2 : 1;
    const rows = [...table.rows].slice(rowOffset).map(row =>
      columns.map((_, columnIndex) => row.cells[columnIndex]?.textContent?.trim() || '')
    );
    return { columns, rows };
  }

  function saveSheetDraft(
    file: ReviewFile | undefined,
    sheet: ReviewSheet | undefined,
    table: HTMLTableElement | undefined,
    origin: 'ai' | 'manual' = 'manual'
  ): void {
    if (!file || !sheet || !table) return;
    sheet.block = snapshotTable(table) as DocumentTableBlock;
    const inputs = [...table.querySelectorAll<HTMLInputElement>('.key-row .key-input')];
    const mappings = inputs.map((input, index) => ({
      columnIndex: index,
      key: getMappingInputKey(input) || '',
      label: input.value.trim() || '',
      sourceTag: input.value.trim() || '',
      canonicalKey: input.dataset.key || '',
      requiresReview: input.classList.contains('ai-review') || input.classList.contains('ai-empty')
    })).filter(mapping => mapping.key || mapping.label);
    if (!mappings.length) return;
    // 写入与恢复必须使用同一个业务表 ID；文件级 slotId 可能为空，不能因此落到 unscoped。
    const businessTableId = currentBusinessTableId(file, sheet.sheetName);
    writeJson(draftKey(file.fileName, sheet.sheetName, businessTableId), {
      tableId: businessTableId,
      sheetName: sheet.sheetName || '',
      savedAt: Date.now(),
      mappings,
      origin
    });
    mappingDraftRevision += 1;
  }

  function saveMappingDraft(origin: 'ai' | 'manual' = 'manual'): void {
    const file = reviewFiles[activeReviewIndex];
    if (!file) return;
    // 合并视图（字段归一合并审阅）不写回单一 sheet 草稿：合并表跨 sheet 纵向堆叠，
    // 若按 activeSheetIndex 回写会覆盖错误 sheet 的映射；切回具体 sheet 时再保存各自草稿。
    if (mergedSheetView && file.sheets?.length > 1) return;
    const tables = [...reviewContent.querySelectorAll<HTMLTableElement>('.review-table')];
    if (['xlsx', 'xls', 'csv'].includes(extOf(file.fileName))) {
      saveSheetDraft(file, file.sheets?.[activeSheetIndex], tables[0], origin);
      return;
    }
    syncActiveReviewDocument();
    persistDocumentMetadata();
  }

  // JSON 映射模板：读取优先级高于 localStorage 草稿缓存（静态文件可随时调整，绕开缓存/key 对不上的问题）。
  let forecastMappingTemplatesCache: ForecastMappingTemplates | null = null;
  let forecastMappingTemplatesLoading: Promise<ForecastMappingTemplates | null> | null = null;
  function loadForecastMappingTemplates(): Promise<ForecastMappingTemplates | null> {
    if (forecastMappingTemplatesCache) return Promise.resolve(forecastMappingTemplatesCache);
    if (!forecastMappingTemplatesLoading) {
      forecastMappingTemplatesLoading = fetch(`${import.meta.env.BASE_URL}data/forecast-mapping-templates.json`)
        .then(response => (response.ok ? response.json() : null))
        .then(data => { forecastMappingTemplatesCache = data as ForecastMappingTemplates | null; return forecastMappingTemplatesCache; })
        .catch(() => null)
        .finally(() => { forecastMappingTemplatesLoading = null; });
    }
    return forecastMappingTemplatesLoading;
  }

  async function restoreMappingDraft(): Promise<void> {
    const file = reviewFiles[activeReviewIndex];
    const sheet = file?.sheets?.[activeSheetIndex];
    const restoreFileIndex = activeReviewIndex;
    const restoreSheetIndex = activeSheetIndex;
    const restoreRevision = mappingDraftRevision;
    const storedDraft = readJson<RestoredMappingDraft | null>(
      draftKey(file?.fileName, sheet?.sheetName, file?.tableId),
      null
    );
    let data: RestoredMappingDraft | null = null;
    try {
      // AI 草稿优先于静态模板；确认/人工草稿继续保持原有模板优先级。
      const templates = await loadForecastMappingTemplates();
      const templateMappings = templates?.tables?.[file?.tableId || '']?.[sheet?.sheetName || ''];
      if (storedDraft?.origin === 'ai') {
        data = storedDraft;
      } else if (Array.isArray(templateMappings) && templateMappings.length) {
        data = { tableId: file?.tableId || '', sheetName: sheet?.sheetName || '', savedAt: Date.now(), mappings: templateMappings, fromTemplate: true };
      } else {
        data = storedDraft;
      }
    } catch {
      data = storedDraft;
    }
    // restore 是异步的：如果期间 AI 已写入新草稿或用户切换了文件/Sheet，禁止旧结果回灌当前 DOM。
    if (restoreRevision !== mappingDraftRevision
      || restoreFileIndex !== activeReviewIndex
      || restoreSheetIndex !== activeSheetIndex
      || reviewFiles[activeReviewIndex] !== file) return;
    if (!data) return;
    try {
      if (!data.mappings?.length) return;
      const table = getActiveTable();
      if (!table) return;
      const inputs = [...table.querySelectorAll<HTMLInputElement>('.key-row .key-input')];
      const hasCanonicalTable = Boolean(metadataRegistry.table(getReviewTarget(), currentBusinessTableId(file)));
      data.mappings.forEach(m => {
        if (!inputs[m.columnIndex ?? -1]) return;
        const sourceKey = m.key || '';
        const resolved = sourceKey && sourceKey !== '__ignore__'
          ? resolveTagForDraft(sourceKey, file, sheet?.sheetName || '')
          : { key: '', label: sourceKey, matched: false };
        if (!resolved.matched && sourceKey !== '__ignore__') registerExternalTag(sourceKey, file, sheet?.sheetName || '');
        const validField = metadataFieldByKey(m.canonicalKey || sourceKey, file);
        const canonicalKey = m.canonicalKey || validField?.key || (resolved.matched ? resolved.key : '');
        if (hasCanonicalTable && !canonicalKey && sourceKey !== '__ignore__' && !m.requiresReview) return;
        const input = inputs[m.columnIndex ?? -1];
        const restoredKey = canonicalKey || (m.requiresReview ? `field_${(m.columnIndex ?? 0) + 1}` : sourceKey);
        setMappingInput(input, restoredKey, validField?.label || resolved.label || m.label || getTagLabelByKey(restoredKey));
        // AI 草稿恢复时保留临时提示状态，供用户识别低置信/未匹配结果；确认时统一固化。
        if (m.requiresReview) {
          input.classList.add(m.key ? 'ai-review' : 'ai-empty');
          input.title = m.label ? `${m.label}：AI 归一结果未匹配前端字段` : '建议人工确认';
          setLowConfidenceBadge(input, true);
        }
        // 未能识别列：恢复时同步打上「未能识别」徽标（保留原始标签、导出跳过）。
        if (m.key === '__ignore__') setIgnoreBadge(input, true);
      });
      templateMessage.textContent = data.fromTemplate ? '已应用映射模板' : `已恢复映射草稿（${new Date(data.savedAt).toLocaleTimeString()}）`;
      setTimeout(() => { if (templateMessage.textContent.includes('草稿') || templateMessage.textContent.includes('模板')) templateMessage.textContent = ''; }, 3000);
    } catch { /* ignore */ }
  }
  const DEFAULT_FIELD_TAG_GROUPS: FieldTagGroup[] = [
    {
      name: '资金预测',
      tags: [
        { label: '客户名称', key: 'customerName' },
        { label: '预计回款日', key: 'expectedReceiveDate' },
        { label: '应收金额', key: 'receivableAmount' },
        { label: '应收余额', key: 'receivableBalance' },
        { label: '本期金额', key: 'currentAmount' }
      ]
    },
    {
      name: '融资管理',
      tags: [
        { label: '授信银行', key: 'creditBank' },
        { label: '贷款金额', key: 'loanAmount' },
        { label: '到期日', key: 'maturityDate' },
        { label: '利率', key: 'interestRate' },
        { label: '本金', key: 'principalAmount' }
      ]
    },
    {
      name: '通用',
      tags: [
        { label: '日期', key: 'date' },
        { label: '金额', key: 'amount' },
        { label: '备注', key: 'remark' }
      ]
    }
  ];

  function resetTasks(): void {
    window.clearInterval(timer ?? undefined);
    taskQueue.classList.remove('hide');
    taskCards.forEach(card => card.className = 'roller-card is-hidden');
  }

  function renderWheel(index: number): void {
    taskCards.forEach((card, cardIndex) => {
      let state = 'is-hidden';
      if (cardIndex < index - 1) state = 'is-above';
      else if (cardIndex === index - 1) state = 'is-prev';
      else if (cardIndex === index) state = 'is-current';
      else if (cardIndex === index + 1) state = 'is-next';
      else if (cardIndex > index + 1) state = 'is-below';
      card.className = `roller-card ${state}`;
    });
  }

  function sourceFileOf(source: unknown): unknown {
    const record = source && typeof source === 'object' && !Array.isArray(source) ? source as { file?: unknown } : null;
    return record?.file instanceof File ? record.file : source;
  }

  /** 上传文件指纹 uploadId：同一文件（名+大小+修改时间）重复上传得到相同 ID，
   *  documentId 随之稳定，Metadata 草稿/材料 materialId 才能二次进入时命中恢复。
   *  （旧实现用时间戳+随机数，二次进入必是新 ID，恢复永远静默失败。） */
  function fingerprintUploadId(file: File, index: number): string {
    return `fp-${hashText(`${file.name}:${file.size}:${file.lastModified}`)}-${index}`;
  }

  function normalizeUploadSource(source: unknown, index = 0): UploadReviewSourceInput | null {
    const file = sourceFileOf(source);
    if (!(file instanceof File)) return null;
    const record = source && typeof source === 'object' && !Array.isArray(source) ? source as Record<string, unknown> : {};
    return {
      file,
      uploadId: typeof record.uploadId === 'string' && record.uploadId
        ? record.uploadId
        : fingerprintUploadId(file, index),
      slotId: typeof record.slotId === 'string' ? record.slotId : '',
      slotIndex: Number.isInteger(record.slotIndex) ? Number(record.slotIndex) : null,
      slotLabel: typeof record.slotLabel === 'string' ? record.slotLabel : '',
      tableId: typeof record.tableId === 'string' ? record.tableId : '',
      relatedTableIds: Array.isArray(record.relatedTableIds) ? (record.relatedTableIds as string[]) : [],
      // AuditView 从确认数据恢复文件时，File 只是占位对象，真实正文和远端地址在 source 上。
      // 必须透传到 document-actions，不能回退到空 File.text()。
      markdown: typeof record.markdown === 'string' ? record.markdown : '',
      content: typeof record.content === 'string' ? record.content : '',
      previewUrl: typeof record.previewUrl === 'string' ? record.previewUrl : '',
      sourceKey: typeof record.sourceKey === 'string' ? record.sourceKey : ''
    };
  }

  function startQueue(sources: UploadReviewSourceInput[]): void {
    const files = sources.map(sourceFileOf).filter((value): value is File => value instanceof File);
    resetTasks();
    taskQueue.classList.remove('hide');
    taskQueue.classList.add('show');
    uploadBox.classList.add('processing');
    uploadMain.textContent = '文件处理中';
    uploadSub.textContent = '正在准备上传任务，请稍候';
    fileName.textContent = files.length === 1 ? files[0].name : `${files.length} 个文件已选择`;

    let step = 0;
    const run = (): void => {
      renderWheel(step);
      if (step >= taskTexts.length - 1) {
        window.clearInterval(timer ?? undefined);
        uploadMain.textContent = '文件已进入任务队列';
        uploadSub.textContent = '可继续点击方框上传新的文件';
        window.setTimeout(() => {
          taskQueue.classList.add('hide');
          window.setTimeout(() => taskQueue.classList.remove('show', 'hide'), 420);
        }, 1050);
        return;
      }
      step += 1;
    };

    run();
    timer = window.setInterval(run, 1450);
  }

  let pdfFallbackHandler: ((item: unknown, section: unknown) => Promise<void>) | undefined;
  const documentActions = createUploadReviewDocumentActions({
    reviewSubtitle,
    uploadSub,
    getReviewFiles: (() => reviewFiles) as unknown as Parameters<typeof createUploadReviewDocumentActions>[0]['getReviewFiles'],
    renderReview,
    parseMarkdownBlocks,
    looksLikeSheetSummaryTable,
    onPdfFallback: (item, section) => pdfFallbackHandler?.(item, section) || Promise.resolve()
  });

  const { runDocumentReview: runDocumentReviewAction } = documentActions;
  const documentMetadataActions = createUploadReviewDocumentMetadataActions({
    getReviewFiles: (() => reviewFiles) as Parameters<typeof createUploadReviewDocumentMetadataActions>[0]['getReviewFiles'],
    getReviewTarget,
    getDocumentTableId: document => {
      const sourceFile = reviewFiles.find(file => file.document?.documentId === document.documentId);
      return currentBusinessTableId(sourceFile || (document as unknown as ReviewFileLike));
    },
    getMetadataFields: (target, tableId) => metadataRegistry.fieldsForTable(target, tableId),
    getMetadataTagGroups: (target, tableId) => metadataRegistry.tagGroupsForTable(target, tableId),
    matchMetadataField: (target, tableId, value) => metadataRegistry.matchField(target, tableId, value),
    getDocumentMetadataResults,
    setDocumentMetadataResults
  });
  const { extractActiveDocumentMetadata, extractAllDocumentMetadata } = documentMetadataActions;

  function parseMarkdownBlocks(markdown: string, fileName = '解析结果.md'): DocumentBlock[] {
    return createDocumentModel({ fileName, rawMarkdown: markdown }).blocks;
  }

  function currentBusinessTableId(
    file: ReviewFileLike | undefined = reviewFiles[activeReviewIndex],
    explicitSheetName = ''
  ): string {
    const target = getReviewTarget();
    const sheet = explicitSheetName
      ? (file as ReviewFile | undefined)?.sheets?.find(item => item.sheetName === explicitSheetName)
      : (file as ReviewFile | undefined)?.sheets?.[activeSheetIndex];
    const sheetName = explicitSheetName || sheet?.sheetName || '';
    const sheetTableId = metadataRegistry.tableIdForSheet(target, sheetName, '');
    if (sheetTableId) return sheetTableId;
    if (sheet?.tableId) return sheet.tableId;
    if (file?.tableId) return file.tableId;
    // 多 Sheet 上传（financing 等）：sheet 名/槽位/文件级 tableId 都未命中时，
    // 按列头集合推断业务表（表头即表身份：授信机构/授信额度 → creditFacility、
    // 还本日期/应还本金 → repaymentSchedule 等），避免授信/还款/LPR 等明细表
    // 全部落到默认第一张表（financingLedger），导致确认数据缺失对应业务表。
    const sheetColumns = sheet?.block?.columns || [];
    if (sheetColumns.length) {
      const inferred = metadataRegistry.tableIdForColumns(target, sheetColumns, '');
      if (inferred) return inferred;
    }
    // 图片文件按扩展名匹配 acceptedSources 的表（电子发票 png/jpg → reimburseInvoice 等），
    // 避免图片 fallback 到表格字段表（reimburseClaims）显示错误字段。
    const ext = (file?.fileName || '').split('.').pop()?.toLowerCase() || '';
    const extMatched = metadataRegistry.agent(target)?.tables?.find(item =>
      item.acceptedSources?.includes(ext)
    );
    if (extMatched) return extMatched.id;
    // 审核页按 scene 路由到对应要素表，避免所有文档默认落到开户字段表。
    if (target === 'audit') {
      const scene = new URLSearchParams(window.__UPLOAD_REVIEW_QUERY__ || window.location.search).get('scene') || 'open';
      const routedTableId = metadataRegistry.agent(target)?.sceneRouting?.[scene];
      if (routedTableId) return routedTableId;
    }
    return metadataRegistry.agent(target)?.tables?.[0]?.id || '';
  }

  function metadataFieldByKey(
    key: string,
    file: ReviewFileLike | undefined = reviewFiles[activeReviewIndex],
    explicitSheetName = ''
  ): MetadataField | null {
    const tableId = currentBusinessTableId(file, explicitSheetName);
    return metadataRegistry.fieldsForTable(getReviewTarget(), tableId).find(field => field.key === key) || null;
  }

  function suggestKey(
    header: string,
    index: number,
    file: ReviewFileLike | undefined = reviewFiles[activeReviewIndex],
    explicitSheetName = ''
  ): string {
    if (!autoAlignEnabled) return `field_${index + 1}`;
    const tableId = currentBusinessTableId(file, explicitSheetName);
    const field = metadataRegistry.matchField(getReviewTarget(), tableId, header);
    if (metadataRegistry.table(getReviewTarget(), tableId)) return field?.key || `field_${index + 1}`;
    const key = field?.key || suggestKeyFromHeader(header);
    return key || `field_${index + 1}`;
  }

  // canonical 元数据未加载或当前文件没有 tableId 时，保留旧字典作兼容兜底。
  function suggestKeyFromHeader(header = ''): string {
    const normalized = String(header || '').replace(/\s+/g, '').trim();
    const map: Record<string, string> = {
      '贷款合同编号': 'loanContractNo', '合同名称': 'contractName', '借款主体': 'borrower', '贷款银行': 'loanBank', '贷款金额': 'loanAmount',
      '授信银行': 'creditBank', '授信总额度': 'creditLimit', '已提款金额': 'drawnAmount', '剩余可用额度': 'availableCredit',
      '测试用例ID': 'caseId', '期间': 'period', '组织主体': 'entityName', '营业收入': 'revenue', '销项税额': 'outputTax',
      '科目编码': 'accountCode', '科目代码': 'accountCode', '会计科目编码': 'accountCode',
      '科目名称': 'accountName', '会计科目': 'accountName', '科目': 'accountName',
      '期初余额': 'openingBalance', '期末余额': 'closingBalance',
      '本期借方发生额': 'debitAmount', '本期借方': 'debitAmount', '借方发生额': 'debitAmount',
      '本期贷方发生额': 'creditAmount', '本期贷方': 'creditAmount', '贷方发生额': 'creditAmount',
      '部门': 'department', '所属部门': 'department', '责任部门': 'responsibleDepartment',
      '费用项目': 'expenseItem', '预算金额': 'budgetAmount', '已发生': 'spentAmount', '已发生金额': 'spentAmount',
      '剩余预算': 'remainingBudget', '预算余额': 'remainingBudget', '执行率': 'executionRate',
      '供应商名称': 'supplierName', '供应商': 'supplierName',
      '采购订单号': 'purchaseOrderNo', '订单号': 'orderNo',
      '物资/服务名称': 'itemName', '物资服务名称': 'itemName',
      '合同金额': 'contractAmount', '已付金额': 'paidAmount', '应付余额': 'payableBalance',
      '应付日期': 'payableDate', '预计付款日': 'expectedPaymentDate',
      '付款优先级': 'paymentPriority', '延期弹性': 'delayFlexibility', '最多可延期天数': 'maxDelayDays',
      '付款方式': 'paymentMethod', '状态': 'status',
      '票据编号': 'billNo', '票据类型': 'billType', '出票人前手': 'drawerPreviousHolder',
      '票据金额': 'billAmount', '到期日': 'dueDate', '承兑银行': 'acceptanceBank',
      '客户名称': 'customerName', '预计回款日': 'expectedReceiveDate', '应收金额': 'receivableAmount', '应收余额': 'receivableBalance'
    };
    if (map[normalized]) return map[normalized];
    const ascii = normalized.replace(/[^a-zA-Z0-9_]/g, '');
    return ascii || '';
  }

  function looksLikeSheetSummaryTable(block: DocumentBlock): boolean {
    const headers = ((block as DocumentTableBlock).columns || []).map(item => cleanText(item).replace(/\*+/g, '').trim().toLowerCase());
    return headers.length <= 3 && headers.some(item => item === 'sheet' || item === '工作表' || item === 'sheet名' || item === 'sheet名称');
  }

  function reviewDocuments(): UploadReviewDocumentModel[] {
    return reviewFiles.map(file => file.document).filter((document): document is UploadReviewDocumentModel => Boolean(document));
  }

  function documentMetadataSchema(): MetadataSchema {
    const fields = new Map<string, MetadataField & { tableId?: string }>();
    const targetMeta = metadataRegistry.get(getReviewTarget());
    reviewFiles.forEach(file => {
      const tableIds = [currentBusinessTableId(file), ...(file.relatedTableIds || [])].filter(Boolean);
      tableIds.forEach(tableId => {
        const tableFields = metadataRegistry.fieldsForTable(getReviewTarget(), tableId);
        const fallbackGroups = metadataRegistry.tagGroupsForTable(getReviewTarget(), tableId);
        const candidates = tableFields.length ? tableFields : fallbackGroups.flatMap(group => group.tags || []);
        candidates.forEach(field => {
          if (field?.key && !fields.has(field.key)) fields.set(field.key, { ...field, tableId });
        });
      });
    });
    if (!fields.size) {
      (targetMeta?.tagGroups || []).forEach(group => (group.tags || []).forEach(field => {
        if (field?.key && !fields.has(field.key)) fields.set(field.key, { ...field });
      }));
    }
    return { fields: [...fields.values()] };
  }

  function imageMetadataStorageKey(): string {
    return `${IMAGE_METADATA_STORAGE_KEY_PREFIX}${getReviewTarget()}`;
  }

  /* ---------- 文档元数据草稿存取：统一走 createDocumentMetadataStateStore（唯一实现） ----------
   * key/读写/documentIds 恢复判定（有交集才恢复）全部由 store 收口；
   * 本层只保留 bootstrap 特有职责：metadataStateLoaded 会话缓存、imageMetadataDrafts 联动
   * 和 normalize 后的内存 documentExtractions。不再平行实现存储协议。 */
  const documentMetadataStore = createDocumentMetadataStateStore({
    target: getReviewTarget(),
    read: key => readJson<DocumentMetadataState | null>(key, null),
    write: (key, value) => writeJson(key, value),
    getDocuments: reviewDocuments,
    getSchema: documentMetadataSchema
  });

  function persistImageMetadataDrafts(): void {
    writeJson(imageMetadataStorageKey(), Object.fromEntries(imageMetadataDrafts));
  }

  function loadImageMetadataDrafts(): void {
    if (imageMetadataDrafts.size) return;
    const stored = readJson<Record<string, unknown> | null>(imageMetadataStorageKey(), null);
    if (!stored) return;
    Object.entries(stored).forEach(([documentId, value]) => {
      if (value && typeof value === 'object' && !Array.isArray(value)) {
        imageMetadataDrafts.set(documentId, value as MetadataExtractionResult);
      }
    });
  }

  function persistDocumentMetadata(): void {
    documentMetadataStore.persist(documentExtractions);
  }

  function revalidateDocumentMetadata({ persist = false }: { persist?: boolean } = {}): MetadataExtractionResult {
    documentExtractions = documentMetadataStore.normalize(documentExtractions);
    if (persist) persistDocumentMetadata();
    return documentExtractions;
  }

  function loadDocumentMetadataState(): MetadataExtractionResult {
    loadImageMetadataDrafts();
    if (metadataStateLoaded) return documentExtractions;
    metadataStateLoaded = true;
    // store.load：documentIds 有交集的可恢复快照 → normalize(stored)；
    // 否则 fallback（undefined → 按 registry Schema 注入空字段清单，值待提取）。
    documentExtractions = documentMetadataStore.load(undefined).value;
    return documentExtractions;
  }

  function setDocumentMetadataResults(
    value: unknown,
    { persist = true, render = true }: { persist?: boolean; render?: boolean } = {}
  ): MetadataExtractionResult {
    syncActiveReviewDocument();
    documentExtractions = documentMetadataStore.normalize(value);
    metadataStateLoaded = true;
    if (persist) persistDocumentMetadata();
    if (render && reviewFiles[activeReviewIndex]?.document) renderActiveFile();
    return documentExtractions;
  }

  function getDocumentMetadataResults(): MetadataExtractionResult {
    return documentExtractions;
  }

  function findEvidenceDocumentIndex(reference: MetadataEvidenceReference = {}): number {
    return reviewFiles.findIndex(file => {
      const document = file.document;
      if (!document) return false;
      if (reference.documentId && document.documentId === reference.documentId) return true;
      if (reference.fileId && (document.fileId === reference.fileId || document.documentId === reference.fileId)) return true;
      if (reference.fileName && document.fileName === reference.fileName) return true;
      return Boolean(reference.blockId && document.blocks?.some(block => block.blockId === reference.blockId));
    });
  }

  function focusDocumentEvidence(reference: MetadataEvidenceReference = {}): { found: boolean; reason?: string } {
    const targetIndex = findEvidenceDocumentIndex(reference);
    if (targetIndex < 0) return { found: false, reason: '未找到来源文档' };
    syncActiveReviewDocument();
    activeEvidenceFocus = reference;
    if (activeReviewIndex !== targetIndex) {
      activeReviewIndex = targetIndex;
      activeSheetIndex = 0;
      renderTabs();
      renderActiveFile();
    }
    const result = highlightEvidence(reviewContent, reference);
    if (!result.found) return { found: false, reason: '未找到来源块' };
    return result;
  }

  function focusMetadataEvidence(fieldIndex: number, evidenceIndex = 0): { found: boolean; reason?: string } {
    const active = activeViewFile();
    const extraction = active?.metadataExtractions || documentExtractions;
    const field = extraction.fields?.[Number(fieldIndex)];
    const reference = field?.evidence?.[Number(evidenceIndex)];
    if (!reference) return { found: false, reason: '字段没有来源证据' };
    return focusDocumentEvidence(reference);
  }

  function remarksStorageKey(): string {
    return `${DOCUMENT_REMARK_STORAGE_KEY_PREFIX}${getReviewTarget() || 'unknown'}`;
  }

  function loadDocumentRemarksState(): DocumentRemark[] {
    const data = readJson<unknown>(remarksStorageKey(), []);
    documentRemarks = Array.isArray(data) ? data as DocumentRemark[] : [];
    return documentRemarks;
  }

  function persistDocumentRemarks(): void {
    writeJson(remarksStorageKey(), documentRemarks);
  }

  function remarksCollapsedStorageKey(): string {
    return `${DOCUMENT_REMARK_COLLAPSED_STORAGE_KEY_PREFIX}${getReviewTarget() || 'unknown'}`;
  }

  function reviewSideExpandedStorageKey(): string {
    return `${REVIEW_SIDE_EXPANDED_STORAGE_KEY_PREFIX}${getReviewTarget() || 'unknown'}`;
  }

  function loadReviewSideExpandedState(): boolean {
    const stored = readJson<unknown>(reviewSideExpandedStorageKey(), null);
    reviewSideExpanded = stored == null ? false : Boolean(stored);
    return reviewSideExpanded;
  }

  function persistReviewSideExpandedState(): void {
    writeJson(reviewSideExpandedStorageKey(), reviewSideExpanded);
  }

  function setReviewSideExpanded(value: boolean, { persist = false }: { persist?: boolean } = {}): void {
    reviewSideExpanded = Boolean(value);
    if (persist) persistReviewSideExpandedState();
    if (reviewBody) reviewBody.classList.toggle('side-expanded', reviewSideExpanded);
    if (reviewSide) reviewSide.classList.toggle('is-expanded', reviewSideExpanded);
    if (reviewSideToggle) reviewSideToggle.textContent = '目录';
  }

  function toggleReviewSideExpanded(): void {
    setReviewSideExpanded(!reviewSideExpanded, { persist: true });
  }

  function handleReviewSideMouseEnter(): void {
    setReviewSideExpanded(true);
  }

  function handleReviewSideMouseLeave(): void {
    setReviewSideExpanded(false);
  }

  function loadDocumentRemarksCollapsedState(): boolean {
    // 批注栏进入文档时必须默认收起，避免 localStorage 中的历史展开状态污染新页面。
    documentRemarksCollapsed = true;
    return documentRemarksCollapsed;
  }

  function persistDocumentRemarksCollapsedState(): void {
    writeJson(remarksCollapsedStorageKey(), documentRemarksCollapsed);
  }

  function setDocumentRemarksCollapsed(value: boolean): void {
    documentRemarksCollapsed = Boolean(value);
    persistDocumentRemarksCollapsedState();
    if (reviewBody) reviewBody.classList.toggle('remark-collapsed', documentRemarksCollapsed);
    if (documentRemarkPanel) documentRemarkPanel.classList.toggle('is-collapsed', documentRemarksCollapsed);
    renderDocumentRemarks();
  }

  function toggleDocumentRemarksCollapsed(): void {
    setDocumentRemarksCollapsed(!documentRemarksCollapsed);
  }

  function visibleDocumentRemarks(): DocumentRemark[] {
    const documentId = reviewFiles[activeReviewIndex]?.document?.documentId || '';
    return documentRemarks.filter(item => !documentId || item.reference?.documentId === documentId);
  }

  function renderDocumentRemarks(): void {
    if (!documentRemarkPanel) return;
    const file = reviewFiles[activeReviewIndex];
    if (!file?.document) {
      documentRemarkPanel.hidden = true;
      documentRemarkPanel.innerHTML = '';
      return;
    }
    documentRemarkPanel.hidden = false;
    documentRemarkPanel.classList.toggle('is-collapsed', documentRemarksCollapsed);
    reviewBody?.classList.toggle('remark-collapsed', documentRemarksCollapsed);
    const remarks = visibleDocumentRemarks();
    const escape = (value: unknown): string => String(value || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
    documentRemarkPanel.innerHTML = `
      <div class="document-remark-head">
        <strong>批注</strong>
        <span>${remarks.length}</span>
        <button class="document-remark-toggle" type="button" data-action="toggle-remarks-collapse" aria-label="收起或展开批注栏">${documentRemarksCollapsed ? '批注' : '收起'}</button>
      </div>
      <div class="document-remark-content">
        ${remarks.length ? remarks.map(item => `
          <article class="document-remark-card ${item.id === activeRemarkId ? 'is-active' : ''}" data-remark-id="${escape(item.id)}">
            <div class="document-remark-quote" title="${escape(item.value || item.reference?.selectedText || item.reference?.quote || '')}">${escape(shortSelectionLabel(item.value || item.reference?.selectedText || item.reference?.quote || '', 54))}</div>
            <div class="document-remark-note">${escape(item.note || '无备注内容')}</div>
            <div class="document-remark-meta"><span>${escape(item.sectionTitle || '原文选区')}</span><button class="document-remark-remove" type="button" data-action="remove-remark">删除</button></div>
          </article>
        `).join('') : '<div class="document-remark-empty">选中正文后，可在弹窗中填写备注并加入这里；点击批注可回到原文位置。</div>'}
      </div>
    `;
  }

  function currentSectionTitle(reference: MetadataEvidenceReference = {}): string {
    const documentModel = reviewFiles[activeReviewIndex]?.document;
    const section = documentModel?.sections?.find(item => item.sectionId === reference.sectionId);
    return section?.title || '';
  }

  function addSelectionRemark(note = ''): DocumentRemark | null {
    const payload = activeTextSelection || buildTextSelectionPayload();
    const remarkNote = String(note || '').trim();
    if (!payload || !remarkNote) {
      appendGuideMessage('请先选中原文并填写备注内容。');
      return null;
    }
    const id = `remark-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const remark: DocumentRemark = {
      id,
      value: payload.value,
      note: remarkNote,
      reference: payload.reference,
      sectionTitle: currentSectionTitle(payload.reference),
      createdAt: new Date().toISOString()
    };
    documentRemarks = [remark, ...documentRemarks];
    activeRemarkId = id;
    persistDocumentRemarks();
    renderDocumentRemarks();
    focusDocumentEvidence(payload.reference);
    hideTextSelectionPopover();
    appendGuideMessage(`已添加批注：${shortSelectionLabel(remarkNote, 40)}`);
    return remark;
  }

  function removeDocumentRemark(id = ''): void {
    documentRemarks = documentRemarks.filter(item => item.id !== id);
    if (activeRemarkId === id) activeRemarkId = '';
    persistDocumentRemarks();
    renderDocumentRemarks();
  }

  function focusDocumentRemark(id = ''): void {
    const remark = documentRemarks.find(item => item.id === id);
    if (!remark?.reference) return;
    activeRemarkId = id;
    renderDocumentRemarks();
    focusDocumentEvidence(remark.reference);
  }

  function handleDocumentRemarkClick(event: MouseEvent): void {
    const target = event.target as Element | null;
    const toggle = target?.closest('[data-action="toggle-remarks-collapse"]');
    if (toggle) {
      event.preventDefault();
      toggleDocumentRemarksCollapsed();
      return;
    }
    const card = target?.closest<HTMLElement>('.document-remark-card');
    if (!card) return;
    const id = card.dataset.remarkId || '';
    if (target?.closest('[data-action="remove-remark"]')) {
      event.preventDefault();
      removeDocumentRemark(id);
      return;
    }
    event.preventDefault();
    focusDocumentRemark(id);
  }

  function handleReviewSideToggleClick(): void {
    toggleReviewSideExpanded();
  }

  function elementFromNode(node: Node | null | undefined): Element | null {
    if (!node) return null;
    return node.nodeType === Node.ELEMENT_NODE ? node as Element : node.parentElement;
  }

  function normalizeSelectedText(value = ''): string {
    return cleanText(value)
      .replace(/[ \t]+/g, ' ')
      .replace(/\n[ \t]+/g, '\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
  }

  function shortSelectionLabel(value = '', maxLength = 38): string {
    const text = normalizeSelectedText(value).replace(/\s+/g, ' ');
    return text.length > maxLength ? `${text.slice(0, maxLength)}…` : text;
  }

  function selectionBlockFromRange(range: Range, canvas: HTMLElement): HTMLElement | null {
    const common = elementFromNode(range.commonAncestorContainer);
    const nearest = common?.closest<HTMLElement>('[data-block-id]');
    if (nearest && canvas.contains(nearest)) return nearest;
    return [...canvas.querySelectorAll<HTMLElement>('[data-block-id]')].find(node => {
      try { return range.intersectsNode(node); }
      catch { return false; }
    }) || null;
  }

  function matchingEvidenceQuote(blockId: string, selectedText: string): string {
    const text = normalizeSelectedText(selectedText);
    const block = reviewFiles[activeReviewIndex]?.document?.blocks?.find(item => item.blockId === blockId);
    const blockText = cleanText(block?.text || '');
    if (!blockText || blockText.includes(text)) return text;
    const line = text.split(/\n+/).map(item => item.trim()).find(item => item && blockText.includes(item));
    if (line) return line;
    const token = text.split(/\s+/).find(item => item.length >= 2 && blockText.includes(item));
    return token || text;
  }

  function buildTextSelectionPayload(selection: Selection | null | undefined = globalThis.getSelection?.()): TextSelectionPayload | null {
    const file = reviewFiles[activeReviewIndex];
    const canvas = reviewContent.querySelector<HTMLElement>('.document-text-canvas');
    if (!file?.document || !canvas || !selection || !selection.rangeCount || selection.isCollapsed) return null;
    const range = selection.getRangeAt(0);
    const common = elementFromNode(range.commonAncestorContainer);
    if (!common || !canvas.contains(common) || common.closest('[data-metadata-review]')) return null;
    const value = normalizeSelectedText(selection.toString());
    if (!value) return null;
    const blockNode = selectionBlockFromRange(range, canvas);
    if (!blockNode) return null;
    syncActiveReviewDocument();
    const reference: MetadataEvidenceReference & { selectedText?: string; source?: string } = {
      source: 'manual_selection',
      documentId: file.document.documentId,
      fileId: file.document.fileId || file.uploadId || file.document.documentId,
      fileName: file.fileName,
      sectionId: blockNode.dataset.sectionId || '',
      blockId: blockNode.dataset.blockId || '',
      quote: matchingEvidenceQuote(blockNode.dataset.blockId || '', value),
      selectedText: value,
      valid: true,
      validationMessage: ''
    };
    return {
      schemaVersion: 'manual_text_selection_v1',
      value,
      label: shortSelectionLabel(value),
      reference,
      capturedAt: new Date().toISOString()
    };
  }

  function ensureTextSelectionPopover(): HTMLDivElement {
    if (textSelectionPopover) return textSelectionPopover;
    const popover = document.createElement('div');
    popover.className = 'text-selection-popover';
    popover.hidden = true;
    popover.innerHTML = `
      <span class="text-selection-hint">已生成原文标签，可拖到元数据字段，也可写备注加入右侧批注栏</span>
      <button class="text-selection-chip" type="button" draggable="true"></button>
      <button class="text-selection-close" type="button" aria-label="关闭选区标签">×</button>
      <textarea class="text-selection-note" rows="2" placeholder="添加备注，例如：需补充证明材料 / 与制度条款不一致"></textarea>
      <div class="text-selection-actions"><button class="text-selection-add-note" type="button">添加备注</button></div>
    `;
    const chip = popover.querySelector<HTMLElement>('.text-selection-chip');
    chip?.addEventListener('dragstart', event => {
      if (!activeTextSelection || !event.dataTransfer) return;
      event.dataTransfer.effectAllowed = 'copy';
      event.dataTransfer.setData(TEXT_SELECTION_TRANSFER_TYPE, JSON.stringify(activeTextSelection));
      event.dataTransfer.setData('text/plain', activeTextSelection.value || '');
    }, { signal: sessionEvents.signal });
    chip?.addEventListener('dragend', () => clearTextDropReady(), { signal: sessionEvents.signal });
    popover.querySelector<HTMLElement>('.text-selection-close')?.addEventListener('click', () => hideTextSelectionPopover(), { signal: sessionEvents.signal });
    popover.querySelector<HTMLElement>('.text-selection-add-note')?.addEventListener('click', () => {
      const noteInput = popover.querySelector<HTMLTextAreaElement>('.text-selection-note');
      addSelectionRemark(noteInput?.value || '');
    }, { signal: sessionEvents.signal });
    document.body.appendChild(popover);
    textSelectionPopover = popover;
    return popover;
  }

  function showTextSelectionPopover(payload: TextSelectionPayload, range: Range): void {
    const popover = ensureTextSelectionPopover();
    const chip = popover.querySelector<HTMLElement>('.text-selection-chip');
    if (chip) {
      chip.textContent = payload.label || payload.value;
      chip.title = payload.value;
    }
    const noteInput = popover.querySelector<HTMLTextAreaElement>('.text-selection-note');
    if (noteInput && noteInput.dataset.selectionValue !== payload.value) {
      noteInput.value = '';
      noteInput.dataset.selectionValue = payload.value;
    }
    const rect = range.getBoundingClientRect();
    const fallbackRect = range.getClientRects?.()[0] || rect;
    const width = 300;
    const left = Math.max(16, Math.min((fallbackRect.left || rect.left) + ((fallbackRect.width || rect.width) / 2) - width / 2, window.innerWidth - width - 16));
    const top = (fallbackRect.top || rect.top) > 72
      ? (fallbackRect.top || rect.top) - 58
      : (fallbackRect.bottom || rect.bottom) + 10;
    popover.style.left = `${left}px`;
    popover.style.top = `${Math.max(12, Math.min(top, window.innerHeight - 92))}px`;
    // 抽屉宿主：内容滚动时气泡位置不再有效，直接隐藏（与多数富文本编辑器一致）。
    scrollableAncestors(reviewContent).forEach(scroller => {
      if (trackedScrollContainers.has(scroller)) return;
      trackedScrollContainers.add(scroller);
      scroller.addEventListener('scroll', hideTextSelectionPopover, { signal: sessionEvents.signal, passive: true });
    });
    popover.hidden = false;
  }

  function hideTextSelectionPopover(): void {
    activeTextSelection = null;
    if (textSelectionPopover) textSelectionPopover.hidden = true;
  }

  function handleReviewContentMouseUp(event: MouseEvent): void {
    if (event.target instanceof Element && event.target.closest?.('.metadata-review-panel, .text-selection-popover')) return;
    window.requestAnimationFrame(() => {
      const selection = globalThis.getSelection?.();
      const payload = buildTextSelectionPayload(selection);
      if (!payload || !selection?.rangeCount) {
        hideTextSelectionPopover();
        return;
      }
      activeTextSelection = payload;
      showTextSelectionPopover(payload, selection.getRangeAt(0));
    });
  }

  function handleReviewContentKeyUp(): void {
    window.requestAnimationFrame(() => {
      const selection = globalThis.getSelection?.();
      const payload = buildTextSelectionPayload(selection);
      if (!payload || !selection?.rangeCount) return;
      activeTextSelection = payload;
      showTextSelectionPopover(payload, selection.getRangeAt(0));
    });
  }

  function handleReviewContentDragStart(event: DragEvent): void {
    if (!(event.target instanceof Element) || !event.target.closest?.('.document-text-canvas') || !event.dataTransfer) return;
    const selection = globalThis.getSelection?.();
    const payload = activeTextSelection || buildTextSelectionPayload(selection);
    if (!payload) return;
    activeTextSelection = payload;
    event.dataTransfer.effectAllowed = 'copy';
    event.dataTransfer.setData(TEXT_SELECTION_TRANSFER_TYPE, JSON.stringify(payload));
    event.dataTransfer.setData('text/plain', payload.value || '');
  }

  function metadataDropTarget(event: DragEvent): { node: Element; fieldIndex: number } | null {
    const target = event.target as Element | null;
    const node = target?.closest?.('[data-metadata-value], .metadata-card, .metadata-review-table tbody tr');
    if (!node) return null;
    const fieldIndex = node instanceof HTMLElement
      ? (node.dataset.metadataValue ?? node.dataset.fieldIndex)
      : undefined;
    if (fieldIndex != null && fieldIndex !== '') return { node, fieldIndex: Number(fieldIndex) };
    const valueNode = node.querySelector?.('[data-metadata-value]');
    const rowNode = node.closest?.('[data-field-index]');
    const valueIndex = valueNode instanceof HTMLElement ? valueNode.dataset.metadataValue : undefined;
    const rowIndex = rowNode instanceof HTMLElement ? rowNode.dataset.fieldIndex : undefined;
    const index = valueIndex ?? rowIndex;
    return index == null ? null : { node: valueNode || rowNode || node, fieldIndex: Number(index) };
  }

  function clearTextDropReady(): void {
    reviewContent?.querySelectorAll('.text-drop-ready').forEach(node => node.classList.remove('text-drop-ready'));
  }

  function hasTextSelectionDrag(event: DragEvent): boolean {
    const types = [...(event.dataTransfer?.types || [])];
    return types.includes(TEXT_SELECTION_TRANSFER_TYPE) || (types.includes('text/plain') && Boolean(activeTextSelection));
  }

  function payloadFromTextDrop(event: DragEvent): TextSelectionPayload | null {
    const raw = event.dataTransfer?.getData(TEXT_SELECTION_TRANSFER_TYPE) || '';
    if (raw) {
      try { return JSON.parse(raw) as TextSelectionPayload; }
      catch { /* ignore */ }
    }
    const text = normalizeSelectedText(event.dataTransfer?.getData('text/plain') || '');
    if (!text) return null;
    if (activeTextSelection && normalizeSelectedText(activeTextSelection.value) === text) return activeTextSelection;
    return {
      schemaVersion: 'manual_text_selection_v1',
      value: text,
      label: shortSelectionLabel(text),
      reference: activeTextSelection?.reference ? { ...activeTextSelection.reference, quote: text, selectedText: text } : null,
      capturedAt: new Date().toISOString()
    } as TextSelectionPayload;
  }

  function handleReviewContentDragOver(event: DragEvent): void {
    if (!hasTextSelectionDrag(event)) return;
    const target = metadataDropTarget(event);
    if (!target || !Number.isInteger(target.fieldIndex)) return;
    event.preventDefault();
    event.stopPropagation();
    if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy';
    clearTextDropReady();
    target.node.classList.add('text-drop-ready');
    target.node.closest?.('.metadata-card, tr')?.classList.add('text-drop-ready');
  }

  function handleReviewContentDragLeave(event: DragEvent): void {
    if (!event.relatedTarget || !(event.relatedTarget instanceof Node) || !reviewContent.contains(event.relatedTarget)) clearTextDropReady();
  }

  function applyTextSelectionToMetadata(fieldIndex: number, payload: TextSelectionPayload | null): boolean {
    const field = documentExtractions.fields?.[fieldIndex];
    const value = normalizeSelectedText(payload?.value || '');
    if (!field || !value) return false;
    syncActiveReviewDocument();
    const currentFile = reviewFiles[activeReviewIndex];
    const evidence: MetadataEvidenceReference & { selectedText?: string; source?: string } = {
      ...(payload?.reference || {}),
      source: 'manual_selection',
      documentId: payload?.reference?.documentId || currentFile?.document?.documentId || '',
      fileId: payload?.reference?.fileId || currentFile?.document?.fileId || currentFile?.uploadId || '',
      fileName: payload?.reference?.fileName || currentFile?.fileName || '',
      quote: payload?.reference?.quote || value,
      selectedText: value,
      valid: true,
      validationMessage: ''
    };
    field.value = value;
    field.normalizedValue = value;
    field.manuallyRevised = true;
    field.status = 'confirmed';
    field.confidence = 1;
    const evidenceList = Array.isArray(field.evidence) ? field.evidence : [];
    field.evidence = [
      evidence,
      ...evidenceList.filter(item => !(item.documentId === evidence.documentId && item.blockId === evidence.blockId && item.quote === evidence.quote))
    ].slice(0, 5);
    activeEvidenceFocus = evidence;
    revalidateDocumentMetadata({ persist: true });
    renderActiveFile();
    appendGuideMessage(`已写入元数据「${field.label || field.key}」：${shortSelectionLabel(value, 60)}`);
    return true;
  }

  function handleReviewContentDrop(event: DragEvent): void {
    if (!hasTextSelectionDrag(event)) return;
    const target = metadataDropTarget(event);
    if (!target || !Number.isInteger(target.fieldIndex)) return;
    event.preventDefault();
    event.stopPropagation();
    clearTextDropReady();
    const payload = payloadFromTextDrop(event);
    if (!payload) return;
    applyTextSelectionToMetadata(target.fieldIndex, payload);
    hideTextSelectionPopover();
  }

  function focusDocumentOutline(reference: MetadataEvidenceReference = {}): { found: boolean; reason?: string } {
    const targetIndex = findEvidenceDocumentIndex(reference);
    if (targetIndex < 0) return { found: false, reason: '未找到来源文档' };
    if (activeReviewIndex !== targetIndex) {
      syncActiveReviewDocument();
      activeReviewIndex = targetIndex;
      activeSheetIndex = 0;
      renderTabs();
      renderActiveFile();
    }
    const escape = (value: string): string => globalThis.CSS?.escape
      ? globalThis.CSS.escape(String(value))
      : String(value).replace(/["\\]/g, '\\\\$&');
    const selector = reference.blockId
      ? `[data-block-id="${escape(reference.blockId)}"]`
      : `[data-section-id="${escape(reference.sectionId || '')}"]`;
    const target = reviewContent.querySelector(selector);
    if (!target) return { found: false, reason: '未找到目录目标' };
    reviewContent.querySelectorAll('.document-outline-target').forEach(node => node.classList.remove('document-outline-target'));
    target.classList.add('document-outline-target');
    // 等画布展开动画结束后再定位，避免抽屉宿主下 smooth 滚动按中间态布局计算导致跳转不准。
    settleCanvasAnimations().then(() => {
      target.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
    return { found: true };
  }

  function handleDocumentOutlineClick(event: MouseEvent): void {
    const target = event.target as Element | null;
    const item = target?.closest<HTMLElement>('[data-action="focus-outline-block"], [data-action="focus-outline-section"]');
    if (!item) return;
    event.preventDefault();
    focusDocumentOutline({
      documentId: item.dataset.documentId,
      sectionId: item.dataset.sectionId,
      blockId: item.dataset.blockId || ''
    });
  }

  function handleReviewContentClick(event: MouseEvent): void {
    const target = event.target as Element | null;
    const jump = target?.closest<HTMLElement>('[data-action="focus-evidence"]');
    if (jump) {
      event.preventDefault();
      focusMetadataEvidence(Number(jump.dataset.fieldIndex), Number(jump.dataset.evidenceIndex || 0));
      return;
    }
    // 点击有来源证据的元数据卡片/行，直接跳到正文证据位置；点击可编辑值时仍保留编辑行为。
    if (target?.closest('[contenteditable="true"], button, a, input, textarea')) return;
    const metadataItem = target?.closest<HTMLElement>('.metadata-card[data-has-evidence="true"], .metadata-review-table tbody tr[data-has-evidence="true"]');
    if (!metadataItem) return;
    event.preventDefault();
    focusMetadataEvidence(Number(metadataItem.dataset.fieldIndex), Number(metadataItem.dataset.evidenceIndex || 0));
  }

  function handleReviewContentBlur(event: FocusEvent): void {
    if (event.target instanceof Element && event.target.classList.contains('key-input')) {
      saveMappingDraft();
      return;
    }
    const target = event.target as Element | null;
    const valueCell = target?.closest<HTMLElement>('[data-metadata-value]');
    if (valueCell && syncMetadataValueFromCell(valueCell, documentExtractions)) {
      persistDocumentMetadata();
      return;
    }
    if (!target?.closest('.document-text-canvas')) return;
    // 失焦时只同步模型，不重建 DOM，避免用户随后点击“定位来源”时目标节点被提前替换。
    syncActiveReviewDocument();
    revalidateDocumentMetadata({ persist: true });
  }

  function syncActiveReviewDocument(): UploadReviewDocumentModel | null {
    const file = reviewFiles[activeReviewIndex];
    if (!file?.document) return null;
    const canvas = reviewContent.querySelector<HTMLElement>('.document-text-canvas');
    if (!canvas) return file.document;
    const blocks = snapshotDocumentBlocks(canvas, file.document);
    file.document = rebuildDocumentModel(file.document, blocks);
    file.blocks = file.document.blocks;
    file.markdown = file.document.rawMarkdown;
    return file.document;
  }

  function renderReview(files: unknown[], append = false): void {
    const parsedFiles = files.map((rawFile, index) => {
      const file = (rawFile && typeof rawFile === 'object' ? rawFile : {}) as RenderReviewInput;
      const localSheets = Array.isArray(file.localSheets) ? file.localSheets : [];
      const spreadsheet = ['xlsx', 'xls', 'csv'].includes(extOf(file.fileName || '')) && localSheets.length > 0;
      const document = spreadsheet ? null : createDocumentModel({
        ...file,
        rawMarkdown: file.markdown || '',
        fileId: file.uploadId || '',
        parseMode: 'fastgpt-markdown'
      }, (append ? reviewFiles.length : 0) + index);
      return {
        ...file,
        document,
        blocks: document?.blocks || [],
        sheets: spreadsheet ? localSheets : [],
        warnings: []
      } as ReviewFile;
    });
    const startIndex = reviewFiles.length;
    if (!append) {
      reviewFiles = parsedFiles;
      activeReviewIndex = 0;
    } else {
      // 本地 PDF 占位先进入导航，远程正文返回后按 uploadId 替换，避免同一发票出现两张卡片。
      const nextFiles = [...reviewFiles];
      let replacedPending = false;
      parsedFiles.forEach(parsedFile => {
        const pendingIndex = nextFiles.findIndex(existing => (
          existing.uploadId
          && parsedFile.uploadId
          && existing.uploadId === parsedFile.uploadId
          && !existing.document?.blocks?.length
          && Boolean(existing.previewUrl)
        ));
        if (pendingIndex >= 0) {
          nextFiles[pendingIndex] = parsedFile;
          replacedPending = true;
        } else {
          nextFiles.push(parsedFile);
        }
      });
      reviewFiles = nextFiles;
      // 替换占位时保持用户当前文件，不因后台解析完成而强制跳到 PDF。
      if (!replacedPending) activeReviewIndex = startIndex;
    }
    mergedDocumentView = false;
    mergedTableView = false;
    activeSheetIndex = 0;
    loadDocumentMetadataState();
    loadDocumentRemarksState();
    loadReviewSideExpandedState();
    loadDocumentRemarksCollapsedState();
    revalidateDocumentMetadata({ persist: false });
    reviewCanvas.classList.add('show');
    uploadStage.classList.add('hidden-after-review');
    documentRemarksCollapsed = true;
    lastRenderedRemarkDocumentId = '';
    renderTabs();
    renderActiveFile();
  }

  function visibleReviewFiles(): Array<{ file: ReviewFile; index: number }> {
    const activeSlotId = reviewFiles[activeReviewIndex]?.slotId || '';
    return reviewFiles
      .map((file, index) => ({ file, index }))
      .filter(({ file }) => !activeSlotId || (file.slotId || '') === activeSlotId);
  }

  function spreadsheetViewSources(): ReviewFile[] {
    return visibleReviewFiles()
      .map(({ file }) => file)
      .filter(file => ['xlsx', 'xls', 'csv'].includes(extOf(file.fileName)) && file.sheets.length > 0);
  }

  /** 合并文档视图的元数据快照：保留正文 Section 与各源文件图片记录，避免合并后回退到空的 documentId。 */
  function mergeDocumentMetadataExtractions(
    extractions: MetadataExtractionResult[]
  ): MetadataExtractionResult {
    const fields = extractions.flatMap(item => Array.isArray(item.fields) ? item.fields : []);
    const recordPayloads = extractions
      .map(item => item.records)
      .filter((value): value is Record<string, unknown> => (
        Boolean(value) && typeof value === 'object' && !Array.isArray(value)
      ));
    const records = recordPayloads.flatMap(payload => (
      Array.isArray(payload.records) ? payload.records : []
    ));
    const filledFieldCount = fields.filter(field => String(field.normalizedValue ?? field.value ?? '').trim()).length;
    const pendingFieldCount = fields.filter(field => (
      field.status === 'pending' || !String(field.normalizedValue ?? field.value ?? '').trim()
    )).length;
    const invalidFieldCount = fields.filter(field => field.status === 'needs_review').length;
    return {
      schemaVersion: 'document_metadata_v1',
      records: {
        version: 'metadata_records_v1',
        owner: { fileName: '合并 DOCX' },
        records
      },
      fields,
      errors: extractions.flatMap(item => item.errors || []),
      filledFieldCount,
      pendingFieldCount,
      validFieldCount: fields.filter(field => field.evidence?.some(reference => reference.valid)).length,
      invalidFieldCount
    };
  }

  function activeImageMetadataExtractions(documents: ReviewFile[]): MetadataExtractionResult[] {
    return documents
      .map(item => item.document?.documentId || '')
      .map(documentId => imageMetadataDrafts.get(documentId))
      .filter((item): item is MetadataExtractionResult => Boolean(item));
  }

  function activeViewFile(): ReviewFile | undefined {
    const file = reviewFiles[activeReviewIndex];
    if (mergedTableView) {
      const sources = spreadsheetViewSources();
      const sheets = sources.flatMap(item => item.sheets || []);
      const merged = buildMergedSheet(sheets);
      if (merged && sources.length) {
        return {
          ...sources[0],
          fileName: '合并多表多 Sheet.xlsx',
          sourceKind: 'merged-table',
          tableId: 'merged-table',
          sheets: [merged],
          document: null,
          blocks: []
        };
      }
    }
    if (!mergedDocumentView) return file;
    const documents = visibleReviewFiles()
      .filter(({ file: item }) => Boolean(item.document))
      .map(({ file: item }) => item);
    if (documents.length < 2) return file;
    const documentIds = documents.map(item => item.document?.documentId || item.fileName).join('|');
    const markdown = documents.map(item => (
      `# ${item.fileName}\n\n${item.document?.rawMarkdown || item.markdown || ''}`
    )).join('\n\n---\n\n');
    const imageMarkers = documents.flatMap(item => item.document?.imageMarkers || []);
    const document = createDocumentModel({
      documentId: `merged-document-${documentIds}`,
      fileId: `merged-document-${documentIds}`,
      fileName: '合并 DOCX',
      rawMarkdown: markdown,
      imageMarkers,
      parseMode: 'merged-document'
    });
    const sourceImageExtractions = activeImageMetadataExtractions(documents);
    const metadataExtractions = mergeDocumentMetadataExtractions([
      documentExtractions,
      ...sourceImageExtractions
    ]);
    return {
      ...file,
      fileName: '合并 DOCX',
      sourceKind: 'merged-document',
      document,
      metadataExtractions,
      blocks: document.blocks,
      sheets: []
    };
  }

  /** 合并入口属于表格工具栏，不再注入顶部流程操作区。 */
  function renderTableMergeToolbar(): void {
    document.querySelector<HTMLButtonElement>('[data-merge-table-toolbar]')?.remove();
    mergeToolbarObserver?.disconnect();
    mergeToolbarObserver = null;
  }

  function renderDocumentMergeToolbar(): void {
    const isImageFile = (file: ReviewFile): boolean => ['png', 'jpg', 'jpeg', 'webp', 'bmp', 'gif'].includes(extOf(file.fileName));
    const documents = visibleReviewFiles()
      .map(({ file }) => file)
      .filter(file => Boolean(file.document) && !isImageFile(file));
    const activeFile = reviewFiles[activeReviewIndex];
    const activeIsDocument = mergedDocumentView || Boolean(
      activeFile?.document && !activeFile.sheets.length && !isImageFile(activeFile)
    );
    const existing = document.querySelector<HTMLButtonElement>('[data-merge-document-toolbar]');
    if (!activeIsDocument || documents.length <= 1) {
      existing?.remove();
      return;
    }
    const toolbarHost = document.querySelector<HTMLElement>('.db-actions') || reviewHeadCenter;
    const button = existing || document.createElement('button');
    if (!existing) {
      button.type = 'button';
      button.dataset.mergeDocumentToolbar = '1';
      button.className = 'review-head-merge-table';
      button.addEventListener('click', () => {
        saveMappingDraft();
        mergedDocumentView = true;
        mergedTableView = false;
        mergedSheetView = false;
        renderTabs();
        renderActiveFile();
      });
    }
    if (toolbarHost && button.parentElement !== toolbarHost) toolbarHost.appendChild(button);
    button.textContent = mergedDocumentView ? '已合并本包文档' : '合并本包文档';
    button.title = '仅合并当前资料包内的文档和图片';
    button.classList.toggle('active', mergedDocumentView);
  }

  function renderTabs(): void {
    fileTabs.replaceChildren();
    renderTableMergeToolbar();
    renderDocumentMergeToolbar();
    // 合并视图只保留一个返回入口，避免主导航被源文件页签淹没；源文件仍保留在当前包数据中。
    if (mergedTableView || mergedDocumentView) {
      const back = document.createElement('button');
      back.type = 'button';
      back.dataset.exitMergeView = '1';
      back.textContent = '返回本包源文件';
      back.className = 'merge-view-back-tab';
      fileTabs.appendChild(back);
      bindFileTabsEvents();
      return;
    }
    // 包维度：同 slot 文件归一个卡片包，页签只显示当前包内文件（包内文件在此选择，规格 §1.4）；
    // 无 slot（自由上传）时显示全部，保持兼容。dataset.index 保留全局真实下标，切换/关闭不受影响。
    const visible = visibleReviewFiles();
    visible.forEach(({ file, index }) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.classList.toggle('active', !mergedDocumentView && !mergedTableView && index === activeReviewIndex);
      button.dataset.index = String(index);
      const title = document.createElement('span');
      title.className = 'tab-title';
      title.textContent = file.fileName;
      button.appendChild(title);
      // AI 字段归一处理中的文件：标签旋转等待圈 + 「处理中」徽章，关闭入口让位给等待圈。
      const aiWorking = aiWorkingFiles.has(index);
      if (aiWorking) {
        button.classList.add('ai-working');
        const aiTag = document.createElement('em');
        aiTag.className = 'tab-ai-tag';
        aiTag.textContent = '处理中';
        title.appendChild(aiTag);
        const spin = document.createElement('span');
        spin.className = 'tab-spin';
        spin.setAttribute('aria-hidden', 'true');
        button.appendChild(spin);
      } else {
        const close = document.createElement('span');
        close.className = 'tab-close';
        close.dataset.close = String(index);
        close.setAttribute('aria-label', '关闭');
        close.textContent = '×';
        button.appendChild(close);
      }
      fileTabs.appendChild(button);
    });
    bindFileTabsEvents();
  }

  function renderSheetTabs(): void {
    sheetTabs.innerHTML = '';
  }

  function renderInlineSheetTabs(container: HTMLElement): void {
    const file = reviewFiles[activeReviewIndex];
    const sheets = file?.sheets || [];
    container.replaceChildren();
    // 合并多表视图已有文件导航返回入口，表格底部不再重复显示原始 Sheet。
    if (mergedTableView) return;
    // 合并当前工作簿后只保留返回动作，不再显示已经被合并的原始 Sheet。
    if (mergedSheetView) {
      const back = document.createElement('button');
      back.type = 'button';
      back.dataset.exitSheetMerge = '1';
      back.className = 'sheet-merge-back';
      back.textContent = '返回原始 Sheets';
      container.appendChild(back);
      bindInlineSheetTabsEvents(container);
      return;
    }
    // 初始只展示真实 Sheet；合并是当前表格工具栏动作。
    sheets.forEach((sheet, index) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.classList.toggle('active', !mergedSheetView && (sheets.length <= 1 || index === activeSheetIndex));
      button.dataset.sheet = String(index);
      button.textContent = sheet.sheetName;
      container.appendChild(button);
    });
    const spreadsheetSources = spreadsheetViewSources();
    if (sheets.length > 1 || spreadsheetSources.length > 1) {
      const merged = document.createElement('button');
      merged.type = 'button';
      if (sheets.length > 1 && spreadsheetSources.length <= 1) merged.dataset.mergeSheet = '1';
      if (spreadsheetSources.length > 1) merged.dataset.mergeTable = '1';
      merged.className = 'sheet-merge-action';
      merged.textContent = spreadsheetSources.length > 1 ? '合并本包多表多 Sheet' : '合并 Sheets';
      merged.title = spreadsheetSources.length > 1
        ? '合并当前资料包内的多个表格文件和 Sheet'
        : '合并当前工作簿内的多个 Sheet';
      container.appendChild(merged);
    }
    bindInlineSheetTabsEvents(container);
  }

  /** 图片场景通用布局：把元数据字段面板与图片并排（左图、右字段），值可手动填写。 */
  function arrangeImageMetadataLayout(container: HTMLElement): void {
    const canvas = container.querySelector<HTMLElement>('.document-text-canvas');
    const metadata = container.querySelector<HTMLElement>('.metadata-review-panel');
    if (!canvas || !metadata) return;
    const layout = document.createElement('div');
    layout.className = 'review-image-metadata-layout';
    const imageZone = document.createElement('div');
    imageZone.className = 'review-image-metadata-image';
    imageZone.appendChild(canvas);
    layout.append(imageZone, metadata);
    container.replaceChildren(layout);
    // 图片场景提示：无法选中原文标注，改为直接填写字段值。
    const hint = metadata.querySelector('.metadata-review-head p');
    if (hint) hint.textContent = '图片场景：无法选中原文标注，请在字段值中直接填写/修改，核对后保存；元数据以长条标签呈现。';
  }

  function renderActiveFile(): void {
    // AI 字段归一不再因切换文件/Sheet 取消：任务在后台跑完，结果写回发起时文件草稿，切回即可看到。
    // （渲染自身不取消请求；请求取消统一由 runAutoAlignForActiveTable 的 AbortController 与 finally 管理）
    hideCanvasLoading();
    clearEvidenceHighlight(reviewContent);
    hideTextSelectionPopover();
    const file = activeViewFile();
    if (!file) return;
    // 页面锁定：AI 字段归一处理中的文件暂停编辑（降饱和 + 禁交互，key-row 底色提示）。
    reviewContent.classList.toggle('ai-locked', aiWorkingFiles.has(activeReviewIndex));
    const type = extOf(file.fileName);
    const isSheet = ['xlsx', 'xls', 'csv'].includes(type) && file.sheets.length > 0;
    const isTextDocument = !isSheet && Boolean(file.document);
    reviewBody?.classList.remove('parse-error-mode');
    reviewBody?.classList.toggle('document-mode', isTextDocument);
    reviewCanvas?.classList.toggle('document-mode', isTextDocument);
    if (!isTextDocument) lastRenderedRemarkDocumentId = '';
    if (tagPanel) tagPanel.hidden = isTextDocument;
    if (documentOutlinePanel) documentOutlinePanel.hidden = !isTextDocument;
    if (documentRemarkPanel) documentRemarkPanel.hidden = !isTextDocument;
    if (isSheet) syncFieldTagGroups(file);
    fileInfoTitle.textContent = file.fileName;
    fileInfoSummary.textContent = isSheet
      ? `文件类型：${type || 'unknown'} · Excel/CSV 表格支持标准字段映射。`
      : `文件类型：${type || 'unknown'} · Markdown 已按标题、段落和表格建立可定位块索引。`;
    warningList.innerHTML = isSheet
      ? '<li>表格第一行上方已增加标准字段槽，可修改和添加字段。</li><li>原始表头和数据行只做展示，不由 AI 修改。</li>'
      : '<li>元数据由机器人页面提取，本画布负责表格化审阅、原文定位和跳转。</li>';
    reviewContent.innerHTML = '';
    renderSheetTabs();
    activeColumnIndex = 0;
    if (isSheet) {
      reviewBody?.classList.remove('remark-collapsed');
      documentRemarkPanel?.classList.remove('is-collapsed');
      // 合并视图：多 Sheet 纵向合并为「合并 Sheets」单表（字段归一合并审阅，不写回单一 sheet 草稿）；
      // 单 Sheet / 具体 sheet 视图保持原样（activeSheetIndex 切换）。
      const mergedSheet = mergedSheetView && file.sheets.length > 1 ? buildMergedSheet(file.sheets) : null;
      const sheet = mergedSheet || file.sheets[Math.min(activeSheetIndex, file.sheets.length - 1)];
      const h = document.createElement('h2');
      h.textContent = mergedSheet
        ? MERGED_SHEET_NAME
        : (mergedTableView ? '合并本包多表多 Sheet' : sheet.sheetName);
      h.contentEditable = 'true';
      h.className = 'editable-text';
      if (mergedSheet) h.dataset.mergedSheet = '1';
      reviewContent.appendChild(h);
      reviewContent.appendChild(renderTableBlock(sheet.block, type, file, sheet.sheetName));
      if (documentRemarkPanel) documentRemarkPanel.innerHTML = '';
      if (mergedSheet || mergedTableView) {
        // 合并视图不恢复单一 sheet 草稿：并集列位置与各 sheet 自身列序不一致，
        // 归一结果由 writeMergedSheetDrafts 按列名分发到各源文件草稿。
      } else {
        setTimeout(restoreMappingDraft, 0);
      }
      hydrateReviewImages(reviewContent);
      return;
    }
    // PDF 正文解析尚未返回时先显示本地预览；解析完成后 renderReview 会替换该占位文件。
    // FastGPT 远端地址直连 iframe 会被 XFO DENY / frame-ancestors 'self' / attachment 拦截，
    // 必须先拉为同源 blob objectURL 再嵌入（失败降级为下载链接）；本地 blob:/静态路径可直接嵌入。
    const isPendingPdf = type === 'pdf'
      && Boolean(file.previewUrl)
      && !file.document?.blocks?.length;
    if (isPendingPdf) {
      reviewBody?.classList.add('document-mode');
      reviewCanvas?.classList.add('document-mode');
      if (tagPanel) tagPanel.hidden = true;
      if (documentOutlinePanel) documentOutlinePanel.hidden = true;
      if (documentRemarkPanel) documentRemarkPanel.hidden = true;
      const previewUrl = String(file.previewUrl || '');
      const frame = document.createElement('iframe');
      frame.className = 'review-pdf-preview';
      frame.title = `${file.fileName} 预览`;
      frame.loading = 'eager';
      frame.setAttribute('referrerpolicy', 'no-referrer');
      if (!isFastGPTFileUrl(previewUrl)) frame.src = previewUrl;
      reviewContent.appendChild(frame);
      const pending = document.createElement('p');
      pending.className = 'review-pdf-pending';
      pending.textContent = 'PDF 正在解析，解析完成后将补充可定位正文。';
      reviewContent.appendChild(pending);
      if (isFastGPTFileUrl(previewUrl)) hydrateFastGPTPdfPreview(frame, pending, previewUrl);
      return;
    }
    renderDocumentOutline(documentOutline, file.document);
    const isImageFile = ['png', 'jpg', 'jpeg', 'webp', 'bmp', 'gif'].includes(extOf(file.fileName));
    const hasImageContent = isImageFile || Boolean(
      file.document?.imageMarkers?.length || file.document?.imageUrls?.length
    );
    const activeExtractions = file.metadataExtractions || (file.document
      ? imageMetadataDrafts.get(file.document.documentId) || documentExtractions
      : documentExtractions);
    renderMetadataReviewTable(reviewContent, activeExtractions, {
      activeDocumentId: file.document?.documentId || '',
      // 独立图片、混合文档和合并文档中的图片统一使用图片字段卡片布局。
      variant: hasImageContent ? 'bars' : undefined
    });
    renderDocumentCanvas(reviewContent, file.document, {
      renderTableBlock: block => renderTableBlock(block, type, file, '')
    });
    applyMetadataEvidenceMarkers(reviewContent, activeExtractions, { activeDocumentId: file.document?.documentId || '' });
    hydrateReviewImages(reviewContent);
    // 图片场景（通用）：图片无法选中原文标注，元数据字段面板作为「字段 + 值」校对，
    // 与图片并排展示（图片 2/3 宽，右侧空区放字段，值可手动填写）。
    if (hasImageContent) {
      arrangeImageMetadataLayout(reviewContent);
    }
    const remarkDocumentId = file.document?.documentId || '';
    if (remarkDocumentId && remarkDocumentId !== lastRenderedRemarkDocumentId) {
      lastRenderedRemarkDocumentId = remarkDocumentId;
    }
    // 每次进入/重渲染文档默认关闭批注抽屉；用户点击右侧「批注」tab 后再展开。
    documentRemarksCollapsed = true;
    renderDocumentRemarks();
    if (activeEvidenceFocus?.documentId === file.document?.documentId) {
      requestAnimationFrame(() => highlightEvidence(reviewContent, activeEvidenceFocus ?? undefined));
    }
  }

  function renderTableBlock(
    block: DocumentTableBlock,
    type: string,
    contextFile: ReviewFileLike | undefined = reviewFiles[activeReviewIndex],
    explicitSheetName = ''
  ): HTMLDivElement {
    const wrap = document.createElement('div');
    wrap.className = 'review-table-wrap';
    const table = document.createElement('table');
    table.className = 'review-table';
    const isSheet = ['xlsx', 'xls', 'csv'].includes(type);
    const keys = block.columns.map((header, index) => suggestKey(header, index, contextFile, explicitSheetName));
    if (isSheet) {
      const keyRow = table.insertRow();
      keyRow.className = 'key-row';
      keys.forEach(key => {
        const th = document.createElement('th');
        const field = metadataFieldByKey(key, contextFile, explicitSheetName);
        const label = field?.label || key;
        const tableId = currentBusinessTableId(contextFile, explicitSheetName);
        const mapping = document.createElement('span');
        mapping.className = 'mapping-cell';
        const input = document.createElement('input');
        input.className = 'key-input';
        input.value = label;
        input.dataset.key = key;
        input.dataset.label = label;
        input.dataset.metadataRef = field ? `${getReviewTarget()}:${tableId}:${key}` : '';
        input.dataset.type = field?.type || '';
        input.dataset.requirement = field?.requirement || '';
        input.setAttribute('aria-label', '标准字段');
        const remove = document.createElement('button');
        remove.className = 'field-mini-btn';
        remove.type = 'button';
        remove.dataset.action = 'remove-field';
        remove.title = '删除此字段';
        remove.textContent = '−';
        mapping.append(input, remove);
        th.appendChild(mapping);
        keyRow.appendChild(th);
      });
      const control = document.createElement('th');
      control.className = 'control-cell';
      control.innerHTML = '<button class="field-mini-btn" type="button" data-action="add-col" title="新增字段">+</button>';
      keyRow.appendChild(control);
    }
    // 文档模式表格（docx/pdf 转换产物常含 ** 与 <br> 残留）：沉浸布局下渲染行内 Markdown。
    // Excel/CSV 路径不受影响，仍按纯文本写入。
    const renderCellInline = !isSheet && isImmersiveLayout();
    const headRow = table.insertRow();
    headRow.className = 'original-head';
    block.columns.forEach(header => {
      const th = document.createElement('th');
      if (renderCellInline) th.innerHTML = renderInlineMarkdownHtml(header);
      else th.textContent = header;
      th.contentEditable = 'true';
      th.className = 'editable-cell';
      headRow.appendChild(th);
    });
    if (isSheet) {
      const controlHead = document.createElement('th');
      controlHead.className = 'control-cell';
      controlHead.textContent = '';
      headRow.appendChild(controlHead);
    }
    block.rows.forEach(row => {
      const tr = table.insertRow();
      block.columns.forEach((_, index) => {
        const td = tr.insertCell();
        if (renderCellInline) td.innerHTML = renderInlineMarkdownHtml(row[index] || '');
        else td.textContent = row[index] || '';
        td.contentEditable = 'true';
        td.className = 'editable-cell';
      });
      if (isSheet) {
        const controlCell = tr.insertCell();
        controlCell.className = 'control-cell';
        controlCell.innerHTML = '<button class="field-mini-btn row-remove-btn" type="button" data-action="remove-row" title="删除此行">−</button>';
      }
    });
    wrap.appendChild(table);
    if (isSheet) {
      const tools = document.createElement('div');
      tools.className = 'table-tools';
      renderInlineSheetTabs(tools);
      bindReviewTableEvents(table);
      wrap.appendChild(tools);
    }
    return wrap;
  }

  function addFieldColumn(table: HTMLTableElement): void {
    [...table.rows].forEach((row, rowIndex) => {
      const insertIndex = Math.max(0, row.cells.length - 1);
      const cell = rowIndex === 0 || rowIndex === 1 ? document.createElement('th') : document.createElement('td');
      if (rowIndex === 0) cell.innerHTML = `<span class="mapping-cell"><input class="key-input" value="field_${insertIndex + 1}" data-key="field_${insertIndex + 1}" data-label="field_${insertIndex + 1}" /><button class="field-mini-btn" type="button" data-action="remove-field" title="删除此字段">−</button></span>`;
      else if (rowIndex === 1) { cell.textContent = ''; cell.className = 'generated-col editable-cell'; cell.contentEditable = 'true'; }
      else { cell.textContent = ''; cell.className = 'generated-col editable-cell'; cell.contentEditable = 'true'; }
      row.insertBefore(cell, row.cells[insertIndex] || null);
    });
  }

  function removeFieldColumn(table: HTMLTableElement, index: number): void {
    [...table.rows].forEach(row => {
      if (index < 0 || index >= row.cells.length - 1) return;
      if (row.cells.length <= 2) return;
      row.deleteCell(index);
    });
  }

  function buildJsonFromTable(table: HTMLTableElement): Record<string, string>[] {
    const keyInputs = [...table.querySelectorAll<HTMLInputElement>('.key-row .key-input')];
    const keys = keyInputs.map(input => getMappingInputKey(input)).map((key, index) => key || `field_${index + 1}`);
    const rows = [...table.rows].slice(2);
    return rows.map(row => {
      const item: Record<string, string> = {};
      keys.forEach((key, index) => {
        if (key === '__ignore__') return;
        item[key] = row.cells[index]?.textContent?.trim() || '';
      });
      return item;
    });
  }

  function loadTemplates(): UploadReviewTemplate[] {
    return readJson<UploadReviewTemplate[]>(TEMPLATE_STORAGE_KEY, []);
  }

  function saveTemplates(templates: UploadReviewTemplate[]): void {
    writeJson(TEMPLATE_STORAGE_KEY, templates);
    renderTemplateSelect();
  }

  function normalizeTagGroups(value: unknown): FieldTagGroup[] {
    if (!Array.isArray(value) || !value.length) return structuredClone(DEFAULT_FIELD_TAG_GROUPS);
    if (value[0] && typeof value[0] === 'object' && !Array.isArray(value[0]) && (value[0] as { tags?: unknown }).tags) {
      return value.map((group) => {
        const record = (group && typeof group === 'object' && !Array.isArray(group) ? group : {}) as Record<string, unknown>;
        return {
          ...record,
          name: String(record.name ?? ''),
          tags: Array.isArray(record.tags) ? record.tags as MetadataTag[] : []
        };
      });
    }
    return [{ name: '自定义', tags: value as MetadataTag[] }];
  }

  function syncFieldTagGroups(file: ReviewFileLike | undefined = reviewFiles[activeReviewIndex]): FieldTagGroup[] {
    const tableId = currentBusinessTableId(file);
    const groups = metadataRegistry.tagGroupsForTable(getReviewTarget(), tableId);
    activeFieldTagGroups = normalizeTagGroups(groups.length ? groups : DEFAULT_FIELD_TAG_GROUPS);
    if (!activeTagGroupName) activeTagGroupName = '核心标签';
    renderFieldTags();
    return activeFieldTagGroups;
  }

  function loadFieldTagGroups(): FieldTagGroup[] {
    return normalizeTagGroups(activeFieldTagGroups.length ? activeFieldTagGroups : DEFAULT_FIELD_TAG_GROUPS);
  }

  // 标签来自目标 Agent 元数据，仅在本次页面会话内更新，不持久化为上传页业务配置。
  function saveFieldTagGroups(groups: Array<{ name: string; tags?: unknown[]; [key: string]: unknown }>): void {
    activeFieldTagGroups = normalizeTagGroups(groups);
  }

  function getStoredActiveTagGroupName(): string {
    return activeTagGroupName;
  }

  function setActiveTagGroupName(name: string): void {
    activeTagGroupName = name || '';
  }

  function tagMatchesSearch(tag: MetadataTag): boolean {
    if (!tagSearchKeyword) return false;
    const keyword = tagSearchKeyword.toLowerCase();
    return String(tag.label || '').toLowerCase().includes(keyword) || String(tag.key || '').toLowerCase().includes(keyword);
  }

  function groupMatchesSearch(group: FieldTagGroup): boolean {
    if (!tagSearchKeyword) return false;
    return (group.tags || []).some(tagMatchesSearch);
  }

  function externalTagScope(file: ReviewFileLike | undefined, sheetName = ''): string {
    const actualSheetName = sheetName || (file as ReviewFile | undefined)?.sheets?.[activeSheetIndex]?.sheetName || '';
    return [file?.uploadId || file?.fileName || '', currentBusinessTableId(file, actualSheetName), actualSheetName].join('::');
  }

  function registerExternalTag(tag: string, file?: ReviewFileLike, sheetName = ''): void {
    const label = cleanText(tag);
    if (!label || label === '__ignore__') return;
    const scope = externalTagScope(file || reviewFiles[activeReviewIndex], sheetName);
    const tags = externalTagsByScope.get(scope) || [];
    if (tags.some(item => item.label === label)) return;
    const suffix = label.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '') || String(tags.length + 1);
    tags.push({
      label,
      key: `__external__${suffix}`,
      displayLabel: label,
      tagCategory: 'external',
      metadataRef: '',
      visible: true,
      backendOnly: false,
      note: 'AI 返回但未匹配到前端元数据，不参与映射和计算。'
    });
    externalTagsByScope.set(scope, tags);
  }

  function externalTagsForActiveView(): MetadataTag[] {
    return externalTagsByScope.get(externalTagScope(activeViewFile())) || [];
  }

  function categorizedTagGroups(groups: FieldTagGroup[]): FieldTagGroup[] {
    const buckets: Record<'core' | 'secondary' | 'external', MetadataTag[]> = {
      core: [], secondary: [], external: externalTagsForActiveView()
    };
    const seen = new Set<string>();
    groups.forEach(group => (group.tags || []).forEach(tag => {
      const category = tag.tagCategory === 'core' ? 'core' : 'secondary';
      const identity = `${category}:${tag.metadataRef || tag.key}`;
      if (seen.has(identity)) return;
      seen.add(identity);
      buckets[category].push(tag);
    }));
    return [
      { name: '核心标签', tags: buckets.core, tagCategory: 'core' },
      { name: '次要标签', tags: buckets.secondary, tagCategory: 'secondary' },
      { name: '外置标签', tags: buckets.external, tagCategory: 'external' }
    ];
  }

  function bindTagGroupEvents(scope: ParentNode): void {
    window.uploadReviewPageApi?.bindTagGroupEvents?.(scope as Element);
  }

  function bindFileTabsEvents(): void {
    window.uploadReviewPageApi?.bindFileTabsEvents?.();
  }

  function bindInlineSheetTabsEvents(container: HTMLElement): void {
    window.uploadReviewPageApi?.bindInlineSheetTabsEvents?.(container);
  }

  function moveTagToGroup(data: TagDropData, targetGroupName: string): void {
    if (!data?.key || !targetGroupName) return;
    const groups = loadFieldTagGroups();
    const target = groups.find(group => group.name === targetGroupName);
    if (!target) return;
    if (data.sourceGroup && data.sourceGroup !== targetGroupName) {
      const source = groups.find(group => group.name === data.sourceGroup);
      if (source) source.tags = (source.tags || []).filter(tag => tag.key !== data.key);
    }
    if (!target.tags.some(tag => tag.key === data.key)) {
      target.tags.push({ label: data.label || data.key, key: data.key });
    }
    saveFieldTagGroups(groups);
    setActiveTagGroupName(targetGroupName);
    renderFieldTags();
  }

  function renderTagGroups(groups: FieldTagGroup[] = loadFieldTagGroups()): void {
    const displayGroups = categorizedTagGroups(groups);
    let activeName = displayGroups.some(group => group.name === activeTagGroupName)
      ? activeTagGroupName
      : '核心标签';
    if (tagSearchKeyword) {
      const matchedGroup = displayGroups.find(groupMatchesSearch);
      if (matchedGroup) activeName = matchedGroup.name;
    }
    tagGroupList.innerHTML = displayGroups.map(group => {
      const opened = group.name === activeName;
      const category = group.tagCategory || 'secondary';
      const tags = (group.tags || []).map((tag, index) => {
        const hit = tagMatchesSearch(tag);
        const requirement = tag.requirement || 'optional';
        const displayLabel = tag.displayLabel || tag.label;
        const external = category === 'external' || tag.tagCategory === 'external';
        const visibilityNote = external
          ? 'AI 已返回但未匹配前端元数据 · 不参与映射和计算'
          : tag.backendOnly ? '后台取数 · 不展示于台账' : tag.visible === false ? '解析标签 · 不展示于台账' : '最终台账抬头';
        return `<button class="field-tag ${hit ? 'search-hit' : ''} ${external ? 'field-tag-external' : ''}" type="button" ${external ? '' : 'draggable="true"'} data-index="${index}" data-group="${escapeHtml(group.name)}" data-label="${escapeHtml(tag.label)}" data-key="${escapeHtml(tag.key)}" data-external="${external}" data-metadata-ref="${escapeHtml(tag.metadataRef || '')}" data-type="${escapeHtml(tag.type || '')}" data-visible="${tag.visible !== false}" data-backend-only="${tag.backendOnly === true}" data-requirement="${escapeHtml(requirement)}" title="${escapeHtml(visibilityNote)} · ${external ? '仅提示' : requirement === 'required' ? '必填' : requirement === 'conditional' ? '条件必填' : '可选'} · ${escapeHtml(tag.key)}">${escapeHtml(displayLabel)}</button>`;
      }).join('');
      return `
        <div class="tag-group-item tag-group-${category}" data-group="${escapeHtml(group.name)}" data-tag-category="${category}">
          <div class="tag-group-head">
            <button class="tag-group-btn ${opened ? 'active' : ''}" type="button" data-group="${escapeHtml(group.name)}">${opened ? '▾' : '▸'} ${escapeHtml(group.name)} <span class="tag-group-count">${(group.tags || []).length}</span></button>
          </div>
          ${opened ? `<div class="tag-group-tags">${tags || '<span class="template-message">该分组暂无标签</span>'}</div>` : ''}
        </div>
      `;
    }).join('');
    tagList.innerHTML = '';

    bindTagGroupEvents(tagGroupList);
  }

  function renderFieldTags(): void {
    renderTagGroups(loadFieldTagGroups());
  }

  function addFieldTagToGroup(groupName: string): void {
    const value = window.prompt('请输入标签，可填“标签名:internalKey”，例如 应收余额:receivableBalance');
    const raw = String(value || '').trim();
    if (!raw) return;
    const parts = raw.split(/[:：\s]+/).filter(Boolean);
    const label = parts.length > 1 ? parts[0] : raw;
    const key = parts.length > 1 ? parts[1] : raw;
    const groups = loadFieldTagGroups();
    const group = groups.find(item => item.name === groupName);
    if (!group) return;
    if (!group.tags.some(tag => tag.key === key)) group.tags.push({ label, key });
    saveFieldTagGroups(groups);
    setActiveTagGroupName(groupName);
    renderFieldTags();
  }

  function addFieldTagGroup(): void {
    const name = tagGroupInput.value.trim();
    if (!name) return;
    const groups = loadFieldTagGroups();
    if (!groups.some(group => group.name === name)) groups.push({ name, tags: [] });
    saveFieldTagGroups(groups);
    setActiveTagGroupName(name);
    tagGroupInput.value = '';
    renderFieldTags();
  }

  function applyTagToColumn(columnIndex: number, key: string, label = ''): void {
    const table = getActiveTable();
    if (!table || !key) return;
    const inputs = [...table.querySelectorAll<HTMLInputElement>('.key-row .key-input')];
    const index = Math.max(0, Math.min(columnIndex, inputs.length - 1));
    if (!inputs[index]) return;
    setMappingInput(inputs[index], key, label || getTagLabelByKey(key));
    activeColumnIndex = index;
    inputs[index].classList.remove('ai-empty');
    setLowConfidenceBadge(inputs[index], false);
    markActiveColumn(table);
    appendGuideMessage(`已应用标签：第 ${index + 1} 列 → ${label || getTagLabelByKey(key)}（${key}）`);
  }

  function renderTemplateSelect(): void {
    const templates = loadTemplates();
    templateSelect.replaceChildren();
    if (!templates.length) {
      templateSelect.add(new Option('暂无模板', ''));
      return;
    }
    templates.forEach((template, index) => templateSelect.add(new Option(String(template.name || ''), String(index))));
  }

  function getReviewTarget(): string {
    const queryTarget = new URLSearchParams(window.__UPLOAD_REVIEW_QUERY__ || window.location.search).get('target') || '';
    const target = window.REVIEW_TARGET ?? queryTarget;
    return ['forecast', 'financing', 'analysis', 'audit', 'reimburse', 'bill'].includes(target) ? target : '';
  }

  function getReviewNextUrl(): string {
    const explicit = window.REVIEW_NEXT_PAGE_URL || nextStepBtn?.dataset?.nextUrl || '';
    if (explicit) return explicit;
    const target = getReviewTarget();
    // v3 为 hash 路由，跳转分析/业务页一律用 #/ 形式，避免落到旧的多页 HTML 路径。
    if (target === 'financing') return '#/financing';
    if (target === 'analysis') return '#/analysis';
    if (target === 'forecast') return '#/forecast';
    if (target === 'audit') return '#/audit';
    if (target === 'reimburse') return '#/reimburse';
    if (target === 'bill') return '#/bill';
    return '#';
  }

  function mappingsFromHeaders(
    headers: string[],
    file: ReviewFileLike | undefined,
    sheetName: string
  ): ColumnMappingItem[] {
    const tableId = currentBusinessTableId(file, sheetName);
    const draft = readJson<MappingDraft | null>(
      draftKey(file?.fileName, sheetName, tableId),
      ['xlsx', 'xls', 'csv'].includes(extOf(file?.fileName || ''))
        ? readJson<MappingDraft | null>(draftKey(sampleParsedFileName(file?.fileName || '', sheetName), sheetName, tableId), null)
        : null
    );
    const savedMappings = Array.isArray(draft?.mappings) ? draft.mappings : [];
    return headers.map((sourceHeader, columnIndex) => {
      const saved = savedMappings.find(item => item.columnIndex === columnIndex);
      const field = metadataRegistry.matchField(getReviewTarget(), tableId, sourceHeader);
      const savedKey = saved?.canonicalKey || (saved?.key ? resolveTagForDraft(saved.key, file, sheetName).key : '');
      const savedField = savedKey ? metadataFieldByKey(savedKey, file, sheetName) : null;
      const key = savedField?.key || field?.key || suggestKey(sourceHeader, columnIndex, file, sheetName);
      const metadata = savedField || field || metadataFieldByKey(key, file, sheetName);
      return {
        columnIndex,
        label: saved?.label || metadata?.label || getTagLabelByKey(key) || key,
        key,
        sourceHeader,
        metadataRef: metadata ? `${getReviewTarget()}:${tableId}:${metadata.key}` : '',
        type: metadata?.type || '',
        requirement: metadata?.requirement || 'optional',
        requiresReview: !metadata || /^field_\d+$/i.test(key)
      };
    });
  }

  function recordsFromRows(rows: string[][], mappings: ColumnMappingItem[]): Record<string, string>[] {
    // 剔除误入数据的表头/标题行，防止把表头当数值参与计算（银行/科目列等）。
    const { rows: dataRows, removedRowIndexes } = stripSheetHeaderRows(rows || [], mappings || []);
    if (removedRowIndexes.length) {
      console.debug(`[字段映射] 已剔除 ${removedRowIndexes.length} 行表头/标题行：`, removedRowIndexes);
    }
    return dataRows.map(row => {
      const record: Record<string, string> = {};
      mappings.forEach((mapping, columnIndex) => {
        if (mapping.key === '__ignore__') return;
        const key = mapping.key || `field_${columnIndex + 1}`;
        record[key] = cleanText(row?.[columnIndex] ?? '').trim();
      });
      return record;
    });
  }

  function serializeStoredSheet(
    file: ReviewFile,
    fileIndex: number,
    sheet: ReviewSheet,
    sheetIndex: number
  ): SerializedSheetTable {
    const headers = (sheet.block?.columns || []).map(value => cleanText(value).trim());
    const mappings = mappingsFromHeaders(headers, file, sheet.sheetName);
    return {
      fileIndex,
      sheetIndex,
      uploadId: file.uploadId || '',
      slotId: file.slotId || '',
      slotLabel: file.slotLabel || '',
      tableId: currentBusinessTableId(file, sheet.sheetName),
      relatedTableIds: file.relatedTableIds || [],
      fileName: file.fileName,
      sheetName: sheet.sheetName,
      mappings,
      records: recordsFromRows(sheet.block?.rows || [], mappings)
    };
  }

  function serializeVisibleTable(
    table: HTMLTableElement,
    file: ReviewFile,
    fileIndex: number,
    sheet: ReviewSheet,
    sheetIndex: number
  ): SerializedSheetTable {
    const headers = [...table.querySelectorAll('.original-head th, .original-head td')]
      .filter(cell => !cell.classList.contains('control-cell'))
      .map(cell => cell.textContent?.trim() || '');
    const keyInputs = [...table.querySelectorAll<HTMLInputElement>('.key-row .key-input')];
    const fallbackMappings = mappingsFromHeaders(headers, file, sheet.sheetName);
    const mappings = headers.map((sourceHeader, columnIndex) => {
      const input = keyInputs[columnIndex];
      if (!input) return fallbackMappings[columnIndex];
      const key = getMappingInputKey(input) || `field_${columnIndex + 1}`;
      const field = metadataFieldByKey(key, file, sheet.sheetName);
      const tableId = currentBusinessTableId(file, sheet.sheetName);
      return {
        columnIndex,
        label: input.value.trim() || field?.label || getTagLabelByKey(key) || key,
        key,
        sourceHeader,
        metadataRef: input.dataset.metadataRef || (field ? `${getReviewTarget()}:${tableId}:${key}` : ''),
        type: input.dataset.type || field?.type || '',
        requirement: input.dataset.requirement || field?.requirement || 'optional',
        requiresReview: !field || /^field_\d+$/i.test(key) || input.classList.contains('ai-review') || input.classList.contains('ai-empty')
      };
    });
    const rowOffset = table.querySelector('.key-row') ? 2 : 1;
    const rows = [...table.rows].slice(rowOffset).map(row =>
      mappings.map((_, columnIndex) => row.cells[columnIndex]?.textContent?.trim() || '')
    );
    return {
      fileIndex,
      sheetIndex,
      uploadId: file.uploadId || '',
      slotId: file.slotId || '',
      slotLabel: file.slotLabel || '',
      tableId: currentBusinessTableId(file, sheet.sheetName),
      relatedTableIds: file.relatedTableIds || [],
      fileName: file.fileName,
      sheetName: sheet.sheetName,
      mappings,
      records: recordsFromRows(rows, mappings)
    };
  }

  /**
   * 将用户确认后的源表头 → 归一字段写入学习词典。
   * AI 标记在确认动作中已清除，因此这里记录的是用户最终接受的映射；
   * field_N 和 __ignore__ 只是占位/忽略项，不进入学习词典。
   */
  function persistConfirmedLearningDictionary(tables: SerializedSheetTable[]): void {
    const storageKey = `bon_tag_learning_dict_v2_${getReviewTarget()}`;
    let dictionary: Record<string, string> = {};
    try {
      dictionary = JSON.parse(localStorage.getItem(storageKey) || '{}') || {};
    } catch {
      dictionary = {};
    }
    let changed = false;
    tables.forEach(table => {
      table.mappings.forEach(mapping => {
        const sourceHeader = String(mapping.sourceHeader || '').trim();
        const key = String(mapping.key || '').trim();
        if (!table.tableId || !sourceHeader || !key || key === '__ignore__' || /^field_\d+$/i.test(key)) return;
        const dictionaryKey = `${table.tableId}::${sourceHeader}`;
        if (dictionary[dictionaryKey] !== key) {
          dictionary[dictionaryKey] = key;
          changed = true;
        }
      });
    });
    if (changed) writeJson(storageKey, dictionary);
  }

  function collectConfirmedReviewData(): UploadReviewConfirmedData {
    saveMappingDraft();
    const visibleTables = [...reviewContent.querySelectorAll<HTMLTableElement>('.review-table')];
    const collectedTables = reviewFiles.flatMap((file, fileIndex) => {
      const spreadsheet = ['xlsx', 'xls', 'csv'].includes(extOf(file.fileName));
      return (file.sheets || []).map((sheet, sheetIndex) => {
        let visibleTable: HTMLTableElement | null = null;
        if (fileIndex === activeReviewIndex) {
          visibleTable = spreadsheet
            ? (sheetIndex === activeSheetIndex ? visibleTables[0] : null)
            : visibleTables[sheetIndex];
        }
        return visibleTable
          ? serializeVisibleTable(visibleTable, file, fileIndex, sheet, sheetIndex)
          : serializeStoredSheet(file, fileIndex, sheet, sheetIndex);
      });
    });
    // 经营分析纵向报表确认回流适配（项目行 → 标准记录）：仅 target=analysis 且命中行转置配置时生效。
    const adaptedTables = getReviewTarget() === 'analysis'
      ? adaptAnalysisSampleTables(collectedTables)
      : collectedTables;
    const tables = adaptedTables.map((table, tableIndex) => ({ tableIndex, ...table }));
    // 确认动作完成后立即固化当前映射，并让后续同类表头复用本次结果。
    persistConfirmedLearningDictionary(tables);
    const files = reviewFiles.map((file, fileIndex) => ({
      fileIndex,
      uploadId: file.uploadId || '',
      slotId: file.slotId || '',
      slotLabel: file.slotLabel || '',
      tableId: currentBusinessTableId(file),
      fileName: file.fileName,
      // 真实文件内容与 URL 必须随确认数据保留：场景组包（Audit/ReviewFileNav）直接读取这些字段，
      // 不再只靠「文件名 → documents」精确匹配回填（匹配失败即丢 previewUrl/markdown，预览变空态）。
      // blob: 是会话级资源（刷新即死），禁止持久化，否则下游预览必然 ERR_FILE_NOT_FOUND。
      previewUrl: durablePreviewUrl(file.document?.previewUrl || file.previewUrl),
      sourceKey: file.document?.sourceKey || file.sourceKey || '',
      markdown: file.document?.rawMarkdown || file.markdown || '',
      content: file.document?.rawMarkdown || file.markdown || '',
      documentId: file.document?.documentId || '',
      blockCount: file.document?.blocks?.length || 0,
      sheets: (file.sheets || []).map((sheet, sheetIndex) => {
        const table = tables.find(item => item.fileIndex === fileIndex && item.sheetIndex === sheetIndex);
        return {
          sheetIndex,
          sheetName: sheet.sheetName,
          columns: table?.mappings?.map(mapping => mapping.sourceHeader) || sheet.block?.columns || [],
          recordCount: table?.records?.length || 0
        };
      })
    }));
    const documents = reviewDocuments().map(document => {
      const serialized = serializeDocumentForStorage(document);
      return { ...serialized, previewUrl: durablePreviewUrl(serialized.previewUrl) };
    });
    revalidateDocumentMetadata({ persist: true });
    const reimburseMaterials = getReviewTarget() === 'reimburse'
      ? mergeConfirmedReimburseMaterials(attachReimburseMaterialMetadata(
          buildReimburseMaterialManifest(reviewFiles, tables),
          [documentExtractions, ...imageMetadataDrafts.values()]
        ))
      : undefined;
    return {
      version: 3,
      metadataVersion: metadataRegistry.version(),
      target: getReviewTarget(),
      confirmedAt: new Date().toISOString(),
      files,
      tables,
      documents,
      remarks: documentRemarks,
      extractions: documentExtractions,
      ...(reimburseMaterials ? { reimburseMaterials } : {})
    };
  }

  /**
   * 经营分析确认回流适配：把「项目行 + 本期/对比期金额列」纵向报表转置为标准记录。
   * analysis-model 需要每行记录携带 period + 语义字段键（revenue/operatingCost…）；
   * 纵向报表无法被标准列头映射消费，这里在确认回流时按 analysisRowTableConfig 转置：
   * 每个项目行按值列各生成一条 { period, [rowKeyMap[项目名]]: 单元格值 } 记录。
   * 命中转置但项目名无法映射的报表保持原记录，避免确认数据丢失。
   */
  function adaptAnalysisSampleTables(tables: SerializedSheetTable[]): SerializedSheetTable[] {
    return tables.map(table => {
      const rowConfig = analysisRowTableConfig[table.tableId];
      const valueColumns = rowConfig?.valueColumns || {};
      const valueHeaders = Object.keys(valueColumns);
      if (rowConfig && valueHeaders.length) {
        const columns = table.mappings.map(mapping => mapping.sourceHeader);
        // 值列：列头命中 valueColumns 的非首列（首列为项目名行键列）。
        const valueCols = columns
          .map((header, columnIndex) => ({ header, columnIndex }))
          .filter(item => item.columnIndex > 0 && valueColumns[item.header]);
        if (valueCols.length) {
          const keyOf = (columnIndex: number): string =>
            table.mappings[columnIndex]?.key || `field_${columnIndex + 1}`;
          // 合并转置：每个期间生成一条完整记录（{ period, revenue, operatingCost, … }），
          // 与 analysis 标准记录（standard-dataset）形状一致，供 sum/add 等直接消费。
          const merged: Record<string, Record<string, string>> = {};
          table.records.forEach(row => {
            const project = String(row[keyOf(0)] ?? '').trim();
            const fieldKey = rowConfig.rowKeyMap[project] || '';
            if (!fieldKey) return;
            valueCols.forEach(({ header, columnIndex }) => {
              const value = String(row[keyOf(columnIndex)] ?? '').trim();
              if (!value) return;
              const period = valueColumns[header];
              merged[period] = merged[period] || { period };
              merged[period][fieldKey] = value;
            });
          });
          const transposed = Object.values(merged);
          if (transposed.length) return { ...table, records: transposed };
        }
      }
      // 预算表等标准记录表：记录带预算期间但缺 period 时回填（示例预算期间与本期期间对齐）。
      if (table.tableId === 'budgetTable'
        && table.records.some(record => record.period == null && record.budgetPeriod)) {
        return {
          ...table,
          records: table.records.map(record => ({
            ...record,
            period: record.period ?? String(record.budgetPeriod)
          }))
        };
      }
      return table;
    });
  }

  /** 持久化专用：blob: URL 是会话级资源（刷新/重进即死），禁止进入确认数据集。
   * 远程 http(s) 地址保留（FastGPT 文件地址过期时由预览层 fail-visible 提示重试）。 */
  function durablePreviewUrl(url: string | undefined): string {
    const value = String(url ?? '').trim();
    return /^blob:/i.test(value) ? '' : value;
  }

  function saveConfirmedReviewData(): UploadReviewConfirmedData {
    const data = collectConfirmedReviewData();
    const source = new URLSearchParams(window.__UPLOAD_REVIEW_QUERY__ || window.location.search).get('source') || window.REVIEW_SOURCE || 'sheet';
    const auxiliaryFinancingSource = data.target === 'financing' && ['lpr', 'report-template'].includes(source);
    // LPR 与报告模板属于融资页的辅助资料，确认结果交给专用适配器保存，不能污染融资台账缓存。
    if (!auxiliaryFinancingSource) saveReviewDataset(data);
    window.__MERIDIAN_LAST_CONFIRMED_DATA__ = data;
    if (scope) {
      scope.dispatchEvent(new CustomEvent('meridian:review-confirmed', {
        bubbles: true,
        detail: {
          target: data.target,
          source,
          auxiliary: auxiliaryFinancingSource,
          data
        }
      }));
    }
    if (window.parent !== window) {
      window.parent.postMessage({
        type: 'meridian:review-confirmed',
        target: data.target,
        source,
        auxiliary: auxiliaryFinancingSource,
        scene: new URLSearchParams(window.__UPLOAD_REVIEW_QUERY__ || window.location.search).get('scene') || '',
        data
      }, window.location.origin);
    }
    return data;
  }

  function syncGlobalNavActive(): void {
    const target = getReviewTarget();
    document.querySelectorAll<HTMLElement>('.side-nav a').forEach(link => {
      link.classList.toggle('active', link.dataset.nav === target);
    });
  }

  function getActiveTable(): HTMLTableElement | null {
    return reviewContent.querySelector('.review-table');
  }

  function placeCanvasLoading(loading: HTMLElement): void {
    const target = getActiveTable() || reviewContent;
    const targetRect = target.getBoundingClientRect();
    const canvasRect = reviewContent.getBoundingClientRect();
    const left = Math.max(targetRect.left, canvasRect.left, 0);
    const top = Math.max(targetRect.top, canvasRect.top, 0);
    const right = Math.min(targetRect.right, canvasRect.right, window.innerWidth);
    const bottom = Math.min(targetRect.bottom, canvasRect.bottom, window.innerHeight);
    loading.style.left = `${left}px`;
    loading.style.top = `${top}px`;
    loading.style.width = `${Math.max(0, right - left)}px`;
    loading.style.height = `${Math.max(0, bottom - top)}px`;
  }

  function showCanvasLoading(text = '请等待...'): void {
    hideCanvasLoading();
    const loading = document.createElement('div');
    loading.className = 'canvas-loading';
    const logo = document.createElement('div');
    logo.className = 'canvas-loading-logo';
    const message = document.createElement('div');
    message.className = 'canvas-loading-text';
    message.textContent = text;
    loading.append(logo, message);
    document.body.appendChild(loading);
    placeCanvasLoading(loading);
    window.addEventListener('resize', syncCanvasLoadingPosition, { signal: sessionEvents.signal });
    window.addEventListener('scroll', syncCanvasLoadingPosition, { capture: true, signal: sessionEvents.signal });
    // 抽屉宿主：滚动发生在内容容器内，需跟随其 scroll 事件，否则 loading 覆盖层位置错位。
    scrollableAncestors(reviewContent).forEach(scroller => {
      if (trackedScrollContainers.has(scroller)) return;
      trackedScrollContainers.add(scroller);
      scroller.addEventListener('scroll', syncCanvasLoadingPosition, { signal: sessionEvents.signal, passive: true });
    });
  }

  function syncCanvasLoadingPosition(): void {
    document.querySelectorAll<HTMLElement>('.canvas-loading').forEach(placeCanvasLoading);
  }

  function hideCanvasLoading(): void {
    document.querySelectorAll('.canvas-loading').forEach(node => node.remove());
    window.removeEventListener('resize', syncCanvasLoadingPosition);
    window.removeEventListener('scroll', syncCanvasLoadingPosition, true);
  }

  function getTagLabelByKey(key: string): string {
    const groups = loadFieldTagGroups();
    for (const group of groups) {
      const found = (group.tags || []).find(tag => tag.key === key);
      if (found) return found.displayLabel || found.label || found.key;
    }
    return key;
  }

  function setMappingInput(input: HTMLInputElement, key: string, label: string): void {
    const internalKey = String(key || '').trim();
    const field = metadataFieldByKey(internalKey);
    const displayLabel = String(label || field?.label || getTagLabelByKey(internalKey) || internalKey).trim();
    input.value = displayLabel;
    input.dataset.key = internalKey || displayLabel;
    input.dataset.label = displayLabel;
    input.dataset.metadataRef = field ? `${getReviewTarget()}:${currentBusinessTableId()}:${internalKey}` : '';
    input.dataset.type = field?.type || '';
    input.dataset.requirement = field?.requirement || 'optional';
  }

  function getMappingInputKey(input: HTMLInputElement): string {
    const value = input.value.trim();
    const label = input.dataset.label || '';
    const key = input.dataset.key || '';
    return key && value === label ? key : value;
  }

  function markActiveColumn(table: HTMLTableElement | null = getActiveTable()): void {
    if (!table) return;
    const inputs = [...table.querySelectorAll<HTMLInputElement>('.key-row .key-input')];
    inputs.forEach((input, index) => input.classList.toggle('ai-current', index === activeColumnIndex));
  }

  function getActiveSheetInfo(): { file: ReviewFile | undefined; sheet: ReviewSheet | undefined } {
    const file = mergedTableView ? activeViewFile() : reviewFiles[activeReviewIndex];
    const sheet = file?.sheets?.[activeSheetIndex];
    return { file, sheet };
  }

  function setActiveBusinessTableId(tableId = ''): boolean {
    const normalized = String(tableId || '').trim();
    const { file, sheet } = getActiveSheetInfo();
    if (!normalized || !file || !sheet) return false;
    sheet.tableId = normalized;
    syncFieldTagGroups(file);
    return true;
  }

  /**
   * 已验证 field schema 解码的标签解析器：与 annotation-actions resolveTagToField 判定一致
   * （当前表字段 → 标签组 → 跨表单候选），保证解码统计与页面 DOM 应用同源不漂移。
   */
  function resolveFieldTagForDecode(tag = ''): { key: string; label: string; matched: boolean } {
    const raw = String(tag || '').trim();
    if (!raw) return { key: '', label: '', matched: false };
    if (raw === '__ignore__') return { key: '__ignore__', label: '__ignore__', matched: true };
    const target = getReviewTarget();
    const tableId = currentBusinessTableId(getActiveSheetInfo().file);
    const local = resolveMetadataTag(raw, {
      fields: metadataRegistry.fieldsForTable(target, tableId),
      tagGroups: loadFieldTagGroups() || [],
      matchField: value => metadataRegistry.matchField(target, tableId, value)
    });
    if (local.matched) return local;
    // 跨表候选：单一命中才采纳（避免把标签误落到多张表共有的字段）。
    const matches = (metadataRegistry.agent(target)?.tables || []).flatMap(table => {
      const field = metadataRegistry.matchField(target, table.id, raw);
      return field ? [field] : [];
    });
    if (matches.length === 1) {
      return { key: matches[0].key, label: matches[0].label || raw, matched: true };
    }
    return local;
  }

  const annotationActions = createUploadReviewAnnotationActions({
    getActiveTable,
    getActiveSheetInfo,
    getMappingInputKey,
    sanitizeFileName,
    currentBusinessTableId: ((file?: ReviewFileLike) => currentBusinessTableId(file)) as Parameters<typeof createUploadReviewAnnotationActions>[0]['currentBusinessTableId'],
    getReviewTarget,
    getActiveColumnIndex: () => activeColumnIndex,
    getActiveSheetIndex: () => activeSheetIndex,
    setActiveBusinessTableId,
    metadataFieldByKey,
    setMappingInput,
    getTagLabelByKey,
    markActiveColumn,
    setLowConfidenceBadge,
    setIgnoreBadge,
    loadFieldTagGroups
  });

  const {
    buildCurrentFieldPayload,
    listUnmappedFields,
    answerLocalGuideQuestion,
    applySchemaToActiveTable,
    callGuideQuestionStream,
    callFieldAnnotationStream,
    callImageFieldExtractionStream
  } = annotationActions;

  // PDF 文档解析超时后复用现有图片字段提取链路：先由 document-actions 产出 PNG 预览，
  // 再在这里调用既有 image Workflow 并回写同一份元数据状态，不修改后端协议。
  pdfFallbackHandler = async (rawItem: unknown, rawSection: unknown): Promise<void> => {
    const item = rawItem as { uploadFile?: File; uploadId?: string; originalName?: string };
    const section = rawSection as { uploadId?: string; markdown?: string };
    if (!(item.uploadFile instanceof File)) throw new Error('PDF 转 PNG 后未取得图片文件');
    const sourceFile = reviewFiles.find(file => file.uploadId === section.uploadId);
    if (!sourceFile) throw new Error('PDF 转 PNG 后找不到对应审阅文件');
    const result = await callImageFieldExtractionStream(
      [item.uploadFile],
      `${item.uploadId || item.originalName || sourceFile.fileName}-pdf-fallback`,
      () => {},
      { documentContext: section.markdown || '' }
    );
    if (!result) throw new Error('PDF 转 PNG 后未返回图片字段结果');
    applyImageExtractionToMetadata(result, sourceFile, { render: activeReviewIndex === reviewFiles.indexOf(sourceFile) });
  };

  function setLowConfidenceBadge(input: HTMLInputElement, show: boolean): void {
    const cell = input.closest('.mapping-cell');
    if (!cell) return;
    cell.querySelectorAll('.ai-review-badge').forEach(badge => badge.remove());
    if (!show) return;
    const badge = document.createElement('span');
    badge.className = 'ai-review-badge';
    badge.textContent = '待确认';
    input.insertAdjacentElement('afterend', badge);
  }

  /** 未能识别列（__ignore__）小字徽标：保留原始标签，标注该列未归一、导出时跳过。 */
  function setIgnoreBadge(input: HTMLInputElement, show: boolean): void {
    const cell = input.closest('.mapping-cell');
    if (!cell) return;
    cell.querySelectorAll('.ai-ignore-badge').forEach(badge => badge.remove());
    if (!show) return;
    const badge = document.createElement('span');
    badge.className = 'ai-ignore-badge';
    badge.textContent = '未能识别';
    input.insertAdjacentElement('afterend', badge);
  }

  function createStreamingGuideMessage(runtime: BotRuntimeLike | null | undefined = uploadReviewBotRuntime): (chunk: string) => void {
    if (!runtime) return () => {};
    const msg = runtime.appendMessage('', 'bot');
    let markdown = '';
    return chunk => {
      markdown += chunk;
      msg.innerHTML = renderGuideMarkdown(markdown);
      if (runtime.messages) runtime.messages.scrollTop = runtime.messages.scrollHeight;
    };
  }

  function isImageReviewFile(file: ReviewFile | undefined): boolean {
    return Boolean(file && (
      ['png', 'jpg', 'jpeg', 'webp', 'bmp', 'gif'].includes(extOf(file.fileName))
      || file.sourceKind === 'image'
    ));
  }

  /** 收集当前视图中的全部图片输入；本地 blob 优先回到原始 File，再由服务上传为 file_url。 */
  /** 只从文档模型和上传队列收集图片，禁止从 DOM 或 blob URL 推断图片。 */
  function collectActiveImageFiles(file: ReviewFile | undefined): Array<File | FastGPTFilePart> {
    const inputs: Array<File | FastGPTFilePart> = [];
    const seen = new Set<string>();
    const localFiles = window.uploadSlotManager?.getFiles?.() || [];
    const addFile = (value: File | undefined): void => {
      if (!value) return;
      const key = `file:${value.name}:${value.size}`;
      if (seen.has(key)) return;
      seen.add(key);
      inputs.push(value);
    };
    const addUrl = (url: unknown, name: unknown): void => {
      const normalized = String(url || '').trim();
      if (!/^https?:\/\//i.test(normalized) || seen.has(`url:${normalized}`)) return;
      seen.add(`url:${normalized}`);
      inputs.push({
        type: 'file_url',
        name: String(name || file?.fileName || 'image').trim() || 'image',
        url: normalized,
        fileType: 'file'
      });
    };
    const markers = file?.document?.imageMarkers || [];
    markers.forEach(marker => {
      if (marker.url) addUrl(marker.url, marker.filename);
      else {
        const local = localFiles.find(item => item.name === marker.filename);
        if (local) addFile(local);
      }
    });
    // Excel/WPS 内嵌图片不属于 document.imageMarkers：按 sheet 保留的 cellRef/imageId
    // 动态加入 VLM 输入，名称携带稳定来源，后续元数据可回挂到原始行。
    (file?.sheets || []).forEach(sheet => {
      const embeddedImages = Array.isArray(sheet.embeddedImages) ? sheet.embeddedImages : [];
      embeddedImages.forEach(image => {
        if (!image || typeof image !== 'object') return;
        const imageRecord = image as Record<string, unknown>;
        addUrl(
          imageRecord.url,
          `${file?.fileName || '工作簿'}·${sheet.sheetName || ''}·${imageRecord.cellRef || imageRecord.imageId || '图片'}`
        );
      });
    });
    if (!markers.length && !(file?.sheets || []).some(sheet => Array.isArray(sheet.embeddedImages) && sheet.embeddedImages.length)) {
      (file?.document?.imageUrls || []).forEach(url => addUrl(url, file?.fileName));
      // 普通 PDF/DOCX 的 previewUrl 是文档预览地址，不是图片，禁止兜底送入图片 VLM。
      // 只有独立图片文件才允许从原始 File 或预览地址构造图片输入。
      if (!inputs.length && isImageReviewFile(file)) {
        const local = localFiles.find(item => item.name === file?.fileName);
        if (local) addFile(local);
        else addUrl(file?.previewUrl || file?.document?.previewUrl, file?.fileName);
      }
    }
    return inputs;
  }

  async function uploadPendingImageFiles(
    inputs: Array<File | FastGPTFilePart>,
    signal?: AbortSignal
  ): Promise<FastGPTFilePart[]> {
    // 当前图片 VLM App 的文件上传开关关闭；使用已启用的 MinIO 存储上传，但只把 URL
    // 传给 VLM，不携带属于其他 App 的 key，避免 Workflow file key 跨 App 校验失败。
    const config = resolveDocumentParseConfig();
    if (!config.baseUrl || !config.apiKey || !config.appId) {
      throw new Error('图片上传服务未配置 baseUrl/apiKey/appId');
    }
    const uploadOptions = {
      appId: config.appId,
      chatId: `ai-image-upload-${Date.now()}-${Math.random().toString(16).slice(2)}`,
      fileSelectConfig: {
        maxFiles: 80,
        canSelectFile: true,
        canSelectImg: true,
        canSelectCustomFileExtension: true,
        customFileExtensionList: ['.png', '.jpg', '.jpeg', '.webp', '.bmp', '.gif']
      }
    };
    // 图片上传使用受限并发：避免几十张回单同时请求导致网关/MinIO 限流，
    // 同时保留输入顺序，保证后续 imageId 与原始图片来源稳定对应。
    const uploaded = new Array<FastGPTFilePart>(inputs.length);
    let nextIndex = 0;
    const concurrency = Math.min(4, Math.max(1, inputs.length));
    const worker = async (): Promise<void> => {
      while (true) {
        const index = nextIndex;
        nextIndex += 1;
        if (index >= inputs.length) return;
        if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
        const input = inputs[index];
        if (!(input instanceof File)) {
          if (!/^https?:\/\//i.test(input.url || '')) {
            throw new Error(`图片地址不可访问：${input.url || ''}`);
          }
          uploaded[index] = input;
          continue;
        }
        // 一键归一的第一阶段：先上传并拿到 MinIO URL，第二阶段才允许进入 VLM。
        const filePart = await uploadChatFile(config, input, uploadOptions);
        if (!/^https?:\/\//i.test(filePart.url || '')) {
          throw new Error(`图片上传未返回 MinIO URL：${input.name}`);
        }
        // 不透传 filePart.key/size：key 属于文档解析 App，VLM 只接收可访问的 MinIO URL。
        uploaded[index] = {
          type: 'file_url',
          name: filePart.name || input.name,
          url: filePart.url,
          fileType: 'file'
        };
      }
    };
    await Promise.all(Array.from({ length: concurrency }, () => worker()));
    return uploaded;
  }

  function persistImageUrls(file: ReviewFile | undefined, uploaded: FastGPTFilePart[]): void {
    const document = file?.document;
    if (!document) return;
    const urls = [...new Set([
      ...(document.imageUrls || []),
      ...uploaded.map(item => item.url).filter(url => /^https?:\/\//i.test(url || ''))
    ])];
    const uploadedByName = new Map(uploaded.map(item => [item.name || '', item.url]));
    document.imageMarkers = (document.imageMarkers || []).map(marker => {
      if (marker.url) return marker;
      const url = uploadedByName.get(marker.filename) || '';
      return url ? { ...marker, url, uploadStatus: 'ready' as const } : marker;
    });
    document.imageUrls = urls;
    const markdown = document.rawMarkdown.replace(
      /!\[([^\]]*)\]\(([^)\s]+)\)/g,
      (full, alt) => uploadedByName.get(String(alt || '').trim())
        ? `![${alt}](${uploadedByName.get(String(alt || '').trim())})`
        : full
    );
    const nextDocument = createDocumentModel({
      ...document,
      rawMarkdown: markdown,
      imageUrls: urls,
      imageMarkers: document.imageMarkers
    });
    file!.document = nextDocument;
    file!.blocks = nextDocument.blocks;
    file!.markdown = nextDocument.rawMarkdown;
  }

  /** 将图片 VLM 的 field_extraction_collection 适配到现有右侧元数据面板。 */
  function applyImageExtractionToMetadata(
    result: FieldExtractionCollection,
    file: ReviewFile,
    { render = true }: { render?: boolean } = {}
  ): MetadataExtractionResult {
    const fields = (Array.isArray(result.fields) ? result.fields : []).map((field, index) => {
      const tag = typeof field.tag === 'string' ? field.tag : typeof field.key === 'string' ? field.key : '';
      const values = Array.isArray(field.values) ? field.values.filter(Boolean).map(String) : [];
      const value = values.length <= 1 ? (values[0] || '') : values.join('、');
      const confidence = typeof field.confidence === 'number' ? field.confidence : null;
      const imageRef = field.imageRef && typeof field.imageRef === 'object'
        ? field.imageRef as Record<string, unknown>
        : {};
      return {
        fieldId: typeof field.fieldId === 'string' ? field.fieldId : `${file.fileName}-image-field-${index + 1}`,
        key: tag,
        label: typeof field.label === 'string' && field.label ? field.label : tag,
        value,
        normalizedValue: value,
        valueType: 'string',
        unit: '',
        requirement: 'optional',
        note: typeof field.reason === 'string' ? field.reason : '',
        confidence,
        status: field.requiresReview === true ? 'needs_review' : 'auto',
        manuallyRevised: false,
        evidence: [{
          source: 'image',
          fileName: String(imageRef.filename || file.fileName),
          quote: typeof field.evidence === 'string' ? field.evidence : '',
          imageId: imageRef.imageId,
          url: imageRef.url
        }]
      };
    });
    const filledFieldCount = fields.filter(field => Boolean(field.value)).length;
    const pendingFieldCount = fields.filter(field => field.status === 'needs_review').length;
    const next = {
      schemaVersion: 'document_metadata_v1',
      // 保留后方按 imageId/recordId 分组的结构，旧 fields 仍用于兼容既有面板。
      records: result.records,
      fields,
      errors: [],
      filledFieldCount,
      pendingFieldCount,
      validFieldCount: fields.length - pendingFieldCount,
      invalidFieldCount: pendingFieldCount
    } as unknown as MetadataExtractionResult;
    const documentId = file.document?.documentId || file.sourceId || file.fileName;
    imageMetadataDrafts.set(documentId, next);
    metadataStateLoaded = true;
    persistImageMetadataDrafts();
    if (render && reviewFiles[activeReviewIndex] === file) {
      documentExtractions = next;
      renderActiveFile();
    }
    return next;
  }

  async function runAutoAlignForActiveTable(
    { runtime = uploadReviewBotRuntime }: { source?: string; runtime?: BotRuntimeLike | null } = {}
  ): Promise<unknown> {
    if (autoAlignRunning || !autoAlignEnabled) return null;
    const activeFile = activeViewFile();
    const activeDocument = activeFile?.document;
    const activeTable = getActiveTable();
    const isSheet = Boolean(activeTable?.querySelector('.key-row'));
    const imageInputs = collectActiveImageFiles(activeFile);
    const hasViewImages = imageInputs.length > 0;
    const isImage = isImageReviewFile(activeFile);
    const isDocument = Boolean(activeDocument && !isSheet && !isImage);
    if (!isSheet && !isDocument && !hasViewImages) {
      runtime?.appendMessage('当前没有可供 AI 辅助对齐的表格、文档或图片视图。', 'bot');
      return null;
    }

    const startReviewIndex = activeReviewIndex;
    const startSheetIndex = activeSheetIndex;
    const startMergedView = mergedSheetView;
    const startMergedTableView = mergedTableView;
    const startMergedTableSources = startMergedTableView ? spreadsheetViewSources() : [];
    const startMergedDocumentView = mergedDocumentView;
    autoAlignRunning = true;
    activeAnnotationController = new AbortController();
    if (isDocument || hasViewImages) {
      // 文档/图片元数据提取：保留全屏遮罩；图片任务同时复用字段归一的文件级处理中态，
      // 切换文件后源文件页签仍显示“处理中”，结果回写源文件而不是当前文件。
      showCanvasLoading(hasViewImages ? 'AI 图片元数据识别中...' : 'AI 文档要素提取中...');
      if (hasViewImages) {
        aiWorkingFiles.add(startReviewIndex);
        renderTabs();
      }
    } else {
      // 字段归一（表格）：不使用全屏蒙版，改用标签旋转等待圈 + 编辑锁定（页面锁定）表达处理态；
      // 任务在后台继续运行，切换文件/Sheet 不取消，结果写回发起时文件草稿。
      hideCanvasLoading();
      aiWorkingFiles.add(startReviewIndex);
      renderTabs();
      renderActiveFile();
    }
    try {
      if (hasViewImages) {
        runtime?.appendMessage(`正在上传当前视图图片：共 ${imageInputs.length} 张...`, 'bot');
        const uploadedImages = await uploadPendingImageFiles(imageInputs, activeAnnotationController.signal);
        persistImageUrls(activeFile, uploadedImages);
        runtime?.appendMessage(`图片上传完成，正在统一识别：共 ${uploadedImages.length} 张图片...`, 'bot');
        const result = await callImageFieldExtractionStream(
          uploadedImages,
          activeFile?.sourceId || activeFile?.uploadId || activeFile?.fileName || 'image-view',
          () => {},
          {
            signal: activeAnnotationController.signal,
            documentContext: activeFile?.document?.rawMarkdown || activeFile?.markdown || ''
          }
        );
        if (!result) throw new Error('未从图片 VLM 工作流获取到 field_extraction_collection schema');
        const sourceFile = startMergedDocumentView
          ? activeFile
          : (reviewFiles[startReviewIndex] || activeFile);
        if (!sourceFile) throw new Error('图片识别完成，但发起任务的源文件已不存在');
        const switchedFile = activeReviewIndex !== startReviewIndex;
        applyImageExtractionToMetadata(result, sourceFile as ReviewFile, { render: !switchedFile });
        const reviewCount = (result.fields || []).filter(field => field.requiresReview === true).length;
        runtime?.appendMessage(
          switchedFile
            ? `图片统一识别完成：识别 ${(result.fields || []).length} 个字段，结果已写回「${sourceFile.fileName}」；切回该文件即可查看。`
            : `图片统一识别完成：识别 ${(result.fields || []).length} 个字段${reviewCount ? `，${reviewCount} 个字段待确认` : ''}。`,
          'bot'
        );
        if (!isDocument) return result;
        // 混合 DOCX：图片会话完成后，正文继续走独立 document 会话，两个协议不混发。
        runtime?.appendMessage(`正在按 Section 分段识别文档要素：${activeDocument?.sections?.filter(section => section.blockIds?.length).length || 0} 个 Section...`, 'bot');
        const documentResult = await extractActiveDocumentMetadata(activeDocument, {
          signal: activeAnnotationController.signal,
          onProgress: progress => {
            const titleOf = (sectionId: string) => (
              activeDocument?.sections?.find(section => section.sectionId === sectionId)?.title || sectionId
            );
            const sections = progress.sectionIds.map(titleOf).join('、');
            runtime?.appendMessage(
              `已识别第 ${progress.completedBatches}/${progress.totalBatches} 批 Section：${sections}${progress.error ? `（${progress.error}）` : ''}`,
              'bot'
            );
          }
        });
        if (activeReviewIndex !== startReviewIndex) {
          runtime?.appendMessage('混合文档识别已完成，但当前已切换文件，结果未写入当前视图。', 'bot');
          return null;
        }
        const decodedDocument = decodeDocumentExtractionsBySection(documentResult, activeDocument);
        runtime?.appendMessage(summarizeDocumentSections(decodedDocument), 'bot');
        return { image: result, document: documentResult };
      }

      if (isDocument) {
        runtime?.appendMessage(`正在按 Section 分段识别文档要素：${activeDocument?.sections?.filter(section => section.blockIds?.length).length || 0} 个 Section...`, 'bot');
        // AI 对齐只展示进度与结果摘要，不把 Workflow 的原始 JSON/解释性流输出到聊天窗口。
        const result = await extractActiveDocumentMetadata(activeDocument, {
          signal: activeAnnotationController.signal,
          // 按批渐进汇报（保留 sectionId 定位）：每批 Section 完成即回填消息，不做全局汇总。
          onProgress: progress => {
            const titleOf = (sectionId: string) => (
              activeDocument?.sections?.find(section => section.sectionId === sectionId)?.title || sectionId
            );
            const sections = progress.sectionIds.map(titleOf).join('、');
            runtime?.appendMessage(
              `已识别第 ${progress.completedBatches}/${progress.totalBatches} 批 Section：${sections}${progress.error ? `（${progress.error}）` : ''}`,
              'bot'
            );
          }
        });
        if (activeReviewIndex !== startReviewIndex) {
          runtime?.appendMessage('AI 文档要素提取已完成，但当前已切换文件，结果未写入当前视图。', 'bot');
          return null;
        }
        // 已验证 document schema 解码：按 Section 渐进回填（保留 sectionId 定位，禁止全局汇总）。
        // 机器人消息与页面状态共用同一解码结果（decodeDocumentExtractionsBySection）。
        const decoded = decodeDocumentExtractionsBySection(result, activeDocument);
        runtime?.appendMessage(summarizeDocumentSections(decoded), 'bot');
        return result;
      }

      const payload = buildCurrentFieldPayload(activeColumnIndex);
      runtime?.appendMessage(`正在对齐当前表格字段：共 ${payload.columns?.length || 0} 列...`, 'bot');
      // AI 对齐只展示进度与结果摘要，避免把原始 schema 流直接展示给用户。
      const schema = await callFieldAnnotationStream(payload, () => {}, { signal: activeAnnotationController.signal });
      if (!schema) throw new Error('未从工作流事件中获取到 schema');

      // 已验证 field schema 解码：页面「标签 / 待确认 / ignore」与机器人消息共用同一解码结果。
      const decoded = decodeFieldAnnotationCollection(schema, {
        resolve: resolveFieldTagForDecode,
        lowConfidenceThreshold: 0.6
      });

      if (activeReviewIndex !== startReviewIndex || activeSheetIndex !== startSheetIndex || mergedSheetView !== startMergedView || mergedTableView !== startMergedTableView || mergedDocumentView !== startMergedDocumentView) {
        // 用户已切换文件/Sheet/合并视图：把 AI 结果写入发起时文件的映射草稿，切回该文件即可看到
        // （restoreMappingDraft 在 renderActiveFile 时自动应用草稿）。
        const targetFile = reviewFiles[startReviewIndex];
        const targetSheet = targetFile?.sheets?.[startSheetIndex];
        const mappings = buildMappingsFromSchema(schema, targetFile, targetSheet?.sheetName || '');
        if (startMergedTableView) writeMergedTableDrafts(schema, startMergedTableSources);
        if (mappings.length && targetFile) {
          writeJson(draftKey(targetFile.fileName, targetSheet?.sheetName || '', targetFile.tableId || ''), {
            tableId: targetFile.tableId || '',
            sheetName: targetSheet?.sheetName || '',
            savedAt: Date.now(),
            mappings,
            origin: 'ai'
          });
          mappingDraftRevision += 1;
          runtime?.appendMessage(`AI 字段归一已完成，并已保存到「${targetFile.fileName}」的归一结果；切回该文件即可查看。`, 'bot');
        } else {
          runtime?.appendMessage('AI 字段归一已完成，但当前已切换文件或 Sheet，结果未写入视图。', 'bot');
        }
        return schema;
      }

      const activeFileForTags = reviewFiles[activeReviewIndex];
      const activeSheetForTags = activeFileForTags?.sheets?.[activeSheetIndex];
      const schemaColumns = Array.isArray(schema.schemas?.[0]?.columns)
        ? schema.schemas[0].columns
        : Array.isArray(schema.columns) ? schema.columns : [];
      schemaColumns.forEach(column => {
        const tag = cleanText(String(column.tag || column.key || column.label || ''));
        const resolved = resolveTagForDraft(tag, activeFileForTags, activeSheetForTags?.sheetName || '');
        if (!resolved.matched && tag !== '__ignore__') registerExternalTag(tag, activeFileForTags, activeSheetForTags?.sheetName || '');
      });
      applySchemaToActiveTable(schema);
      // AI 结果先写入当前文件/Sheet 草稿，再允许后续渲染或切换页签读取，避免旧草稿回灌覆盖。
      saveMappingDraft('ai');
      syncFieldTagGroups(activeFileForTags);
      // 合并视图：把归一结果按并集列名分发写回各 sheet 草稿，切回具体 sheet 仍可见归一结果。
      const activeSheetFile = reviewFiles[activeReviewIndex];
      if (!mergedDocumentView && mergedTableView) {
        writeMergedTableDrafts(schema, startMergedTableSources);
      } else if (!mergedDocumentView && mergedSheetView && activeSheetFile?.sheets.length > 1) {
        writeMergedSheetDrafts(activeSheetFile, schema);
      }
      // 消息统计与页面状态同源（同一解码结果），不再单独数 schema.reviewFields。
      runtime?.appendMessage(summarizeFieldAlignment(decoded), 'bot');
      return schema;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error || '未知错误');
      if (message === 'AbortError' || (error instanceof Error && error.name === 'AbortError')) {
        runtime?.appendMessage('AI 辅助对齐已取消。', 'bot');
        return null;
      }
      runtime?.appendMessage(`AI 辅助对齐失败：${message}`, 'bot');
      return null;
    } finally {
      aiWorkingFiles.delete(startReviewIndex);
      autoAlignRunning = false;
      activeAnnotationController = null;
      hideCanvasLoading();
      // 不整表重渲染：AI 结果已直接写入当前视图的标签行；仅解除处理中锁定并刷新页签。
      if (!isDocument && !hasViewImages && !mergedDocumentView && activeReviewIndex === startReviewIndex && activeSheetIndex === startSheetIndex && mergedSheetView === startMergedView) {
        reviewContent.classList.toggle('ai-locked', aiWorkingFiles.has(activeReviewIndex));
        renderTabs();
      } else {
        renderTabs();
        renderActiveFile();
      }
    }
  }

  /** 按目标文件/Sheet 将 AI 返回的中文 tag 归一为 canonical key 后再写入草稿。 */
  function resolveTagForDraft(
    tag: string,
    file?: ReviewFileLike,
    sheetName = ''
  ): { key: string; label: string; matched: boolean } {
    const target = getReviewTarget();
    const tableId = currentBusinessTableId(file, sheetName);
    const local = resolveMetadataTag(tag, {
      fields: metadataRegistry.fieldsForTable(target, tableId),
      tagGroups: metadataRegistry.tagGroupsForTable(target, tableId),
      matchField: value => metadataRegistry.matchField(target, tableId, value)
    });
    if (local.matched) return local;
    const matches = (metadataRegistry.agent(target)?.tables || []).flatMap(table => {
      const field = metadataRegistry.matchField(target, table.id, tag);
      return field ? [{ key: field.key, label: field.label || tag }] : [];
    });
    return matches.length === 1
      ? { ...matches[0], matched: true }
      : { key: '', label: tag, matched: false };
  }

  /** AI schema → 映射草稿；未匹配字段保留人工复核状态。 */
  function buildMappingsFromSchema(schema: {
    schemas?: Array<{ columns?: unknown[] }>;
    columns?: unknown[];
  }, file?: ReviewFileLike, sheetName = ''): MappingDraft['mappings'] {
    const columns = Array.isArray(schema.schemas?.[0]?.columns)
      ? schema.schemas[0].columns
      : Array.isArray(schema.columns) ? schema.columns : [];
    return columns
      .map((raw, index) => {
        const column = (raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {}) as Record<string, unknown>;
        const tag = cleanText(String(column.tag || column.key || column.label || ''));
        const sourceHeader = cleanText(String(column.name || column.sourceHeader || ''));
        const resolved = resolveTagForDraft(tag, file, sheetName);
        if (!resolved.matched && tag !== '__ignore__') registerExternalTag(tag, file, sheetName);
        const columnIndex = Number(column.columnIndex);
        return {
          columnIndex: Number.isInteger(columnIndex) ? columnIndex : index,
          // key 保留原始 tag 供草稿兼容，canonicalKey 才是恢复和 records 生成使用的业务键。
          key: tag,
          sourceTag: tag,
          canonicalKey: resolved.matched ? resolved.key : '',
          label: cleanText(String(column.label || resolved.label || sourceHeader || tag)),
          requiresReview: tag !== '__ignore__' && (!resolved.matched || Boolean(column.requiresReview))
        };
      })
      .filter(item => Boolean(item.key || item.label));
  }

  /** 合并视图归一分发：按并集列名把 mappings 写回各 sheet 草稿（列位置随各 sheet 自身列序）。 */
  function writeMergedSheetDrafts(
    file: ReviewFile | undefined,
    schema: { schemas?: Array<{ columns?: unknown[] }>; columns?: unknown[] }
  ): void {
    if (!file || !Array.isArray(file.sheets) || file.sheets.length < 1) return;
    const merged = buildMergedSheet(file.sheets);
    if (!merged) return;
    const mappings = buildMappingsFromSchema(schema, file, file.sheets[0]?.sheetName || '');
    file.sheets.forEach(sheet => {
      const sheetMappings = mappings
        .map(mapping => {
          const columnName = merged.block.columns[mapping.columnIndex];
          const sheetIndex = columnName == null ? -1 : sheet.block.columns.indexOf(columnName);
          return sheetIndex >= 0 ? { ...mapping, columnIndex: sheetIndex } : null;
        })
        .filter((item): item is MappingDraft['mappings'][number] => Boolean(item));
      if (!sheetMappings.length) return;
      writeJson(draftKey(file.fileName, sheet.sheetName, file.tableId), {
        tableId: file.tableId || '',
        sheetName: sheet.sheetName || '',
        savedAt: Date.now(),
        mappings: sheetMappings,
        origin: 'ai'
      });
      mappingDraftRevision += 1;
    });
  }

  /** 多表多 Sheet 合并视图归一分发：每个源文件按自身列序保存草稿。 */
  function writeMergedTableDrafts(
    schema: { schemas?: Array<{ columns?: unknown[] }>; columns?: unknown[] },
    sources: ReviewFile[] = spreadsheetViewSources()
  ): void {
    sources.forEach(file => writeMergedSheetDrafts(file, schema));
  }

  function currentTemplateName(): string {
    const name = templateNameInput.value.trim();
    if (!name) throw new Error('请先填写模板名称');
    return name;
  }

  function buildTemplateFromActiveTable(): UploadReviewTemplate {
    const table = getActiveTable();
    if (!table) throw new Error('当前没有可保存的表格');
    const file = reviewFiles[activeReviewIndex];
    const sheet = file?.sheets?.[activeSheetIndex];
    const keyInputs = [...table.querySelectorAll<HTMLInputElement>('.key-row .key-input')];
    const originalHeaders = [...table.querySelectorAll('.original-head th')].slice(0, keyInputs.length);
    return {
      version: 1,
      name: currentTemplateName(),
      fileType: extOf(file?.fileName || ''),
      sheetName: sheet?.sheetName || '',
      createdAt: new Date().toISOString(),
      columnMappings: keyInputs.map((input, index) => ({
        columnIndex: index,
        key: getMappingInputKey(input) || `field_${index + 1}`,
        label: input.value.trim() || getMappingInputKey(input) || `field_${index + 1}`,
        originalHeader: originalHeaders[index]?.textContent?.trim() || ''
      }))
    };
  }

  function sanitizeFileName(name: string): string {
    return name.replace(/[\\/:*?"<>|\s]+/g, '_').replace(/^_+|_+$/g, '') || '字段映射模板';
  }

  function downloadJson(data: unknown, filename: string): void {
    downloadBlob(JSON.stringify(data, null, 2), `${sanitizeFileName(filename)}.json`, 'application/json;charset=utf-8');
  }

  function storeTemplate(template: UploadReviewTemplate): void {
    const templates = loadTemplates();
    const index = templates.findIndex(item => item.name === template.name);
    if (index >= 0) templates[index] = template;
    else templates.push(template);
    saveTemplates(templates);
  }

  function applyTemplate(template: UploadReviewTemplate): void {
    const table = getActiveTable();
    if (!table) throw new Error('当前没有可应用模板的表格');
    const targetCount = template.columnMappings.length;
    while (table.querySelectorAll('.key-row .key-input').length < targetCount) addFieldColumn(table);
    while (table.querySelectorAll('.key-row .key-input').length > targetCount) removeFieldColumn(table, table.querySelectorAll('.key-row .key-input').length - 1);
    const inputs = [...table.querySelectorAll<HTMLInputElement>('.key-row .key-input')];
    template.columnMappings.forEach(mapping => {
      const record = (mapping && typeof mapping === 'object' && !Array.isArray(mapping) ? mapping : {}) as { columnIndex?: number; key?: string; label?: string };
      if (inputs[record.columnIndex ?? -1]) setMappingInput(inputs[record.columnIndex ?? -1], record.key || '', record.label || getTagLabelByKey(record.key || ''));
    });
    templateMessage.textContent = `已应用模板：${template.name}`;
  }

  async function runDocumentReview(sources: UploadReviewSourceInput[]): Promise<void> {
    try {
      await runDocumentReviewAction(sources);
    } catch (error) {
      reviewCanvas.classList.add('show');
      reviewCanvas.classList.remove('document-mode');
      uploadStage.classList.add('hidden-after-review');
      reviewBody?.classList.remove('document-mode', 'side-expanded', 'remark-collapsed');
      reviewBody?.classList.add('parse-error-mode');
      if (tagPanel) tagPanel.hidden = true;
      if (documentOutlinePanel) documentOutlinePanel.hidden = true;
      if (documentRemarkPanel) {
        documentRemarkPanel.hidden = true;
        documentRemarkPanel.innerHTML = '';
        documentRemarkPanel.classList.remove('is-collapsed');
      }
      reviewSubtitle.textContent = '文档解析失败';
      const errorNode = document.createElement('pre');
      errorNode.className = 'raw-pre';
      errorNode.textContent = error instanceof Error ? error.message : String(error || '未知错误');
      reviewContent.replaceChildren(errorNode);
      return;
    }
    const hasTextDocuments = reviewFiles.some(file => (
      Boolean(file.document)
      && !['png', 'jpg', 'jpeg', 'webp', 'bmp', 'gif'].includes(extOf(file.fileName))
    ));
    const hasImageMarkers = reviewFiles.some(file => Boolean(file.document?.imageMarkers?.length));
    if (!hasTextDocuments || hasImageMarkers) {
      // 含 image 标记的文档统一延迟到点击时按 document/image 分流，解析阶段禁止抢先发送 document_metadata。
      loadDocumentMetadataState();
      // 纯表格（Excel/CSV）上传没有图片与文稿：保留 document-actions 已写入的「已解析 N 个文件」提示，
      // 不再误报「图片已解析，请点击 AI 辅助对齐」。
      const hasSpreadsheets = reviewFiles.some(file => (file.sheets?.length || 0) > 0);
      if (hasImageMarkers || !hasSpreadsheets) {
        reviewSubtitle.textContent = hasImageMarkers
          ? '文档图片已解析，请点击「AI 辅助对齐」统一识别'
          : '图片已解析，请点击「AI 辅助对齐」统一识别元数据';
      }
      renderActiveFile();
      return;
    }
    try {
      await extractAllDocumentMetadata();
    } catch (error) {
      documentExtractions.errors = [...(documentExtractions.errors || []), `文稿元数据抽取失败：${error instanceof Error ? error.message : String(error || '未知错误')}`];
      persistDocumentMetadata();
      reviewSubtitle.textContent = '文档已解析，元数据抽取待重试';
    }
  }

  /* 测试专用文档注入：不进入生产页面，只用于前端审阅链路测试。 */
  function loadTestDocument({ fileName = '测试原文.md', markdown = '' }: { fileName?: string; markdown?: string } = {}): boolean {
    const text = String(markdown || '').trim();
    if (!text) return false;
    const stableName = String(fileName || '测试原文.md').trim() || '测试原文.md';
    const testId = `test-document-${getReviewTarget() || 'review'}-${stableName}`;
    reviewSubtitle.textContent = '已加载测试文档，可选中文字并添加批注。';
    renderReview([{
      fileName: stableName,
      uploadedName: stableName,
      uploadId: testId,
      sourceKey: testId,
      sourceKind: 'test',
      markdown: text,
      localSheets: []
    }], false);
    return true;
  }

  function handleFiles(files: File[] | UploadReviewSourceInput[] | FileList): void {
    const currentFile = reviewFiles[activeReviewIndex];
    const inheritPackage = reviewCanvas.classList.contains('show') && currentFile?.slotId
      ? {
          slotId: currentFile.slotId,
          slotIndex: currentFile.slotIndex ?? null,
          slotLabel: currentFile.slotLabel || ''
        }
      : null;
    const sources = [...files]
      .map(normalizeUploadSource)
      .filter((source): source is UploadReviewSourceInput => Boolean(source))
      .map(source => (
        inheritPackage && !source.slotId
          ? { ...source, ...inheritPackage }
          : source
      ));
    if (!sources.length) return;
    if (!reviewCanvas.classList.contains('show')) startQueue(sources);
    runDocumentReview(sources);
  }

  function setTagSearchKeyword(value: string): void {
    tagSearchKeyword = value;
  }

  function setActiveColumnIndex(value: number): void {
    activeColumnIndex = value;
  }

  function getActiveColumnIndex(): number {
    return activeColumnIndex;
  }

  function getReviewFiles(): ReviewFile[] {
    return reviewFiles;
  }

  function getActiveReviewIndex(): number {
    return activeReviewIndex;
  }

  function setActiveReviewIndex(value: number): void {
    activeReviewIndex = value;
  }

  function setActiveSheetIndex(value: number): void {
    activeSheetIndex = value;
  }

  function bindReviewTableEvents(table: HTMLTableElement): void {
    window.uploadReviewPageApi?.bindReviewTableEvents?.(table);
  }

  renderTemplateSelect();
  syncGlobalNavActive();

  function renderGuideMarkdown(text = ''): string {
    return window.uploadReviewPageApi?.renderGuideMarkdown?.(text) || '';
  }

  function appendGuideMessage(text: string, role = ''): unknown {
    return window.uploadReviewPageApi?.appendGuideMessage?.(text, role);
  }

  window.uploadReviewPageDeps = {
    uploadBox,
    fileInput,
    handleFiles,
    saveMappingDraft,
    syncCanvasLoadingPosition,
    getReviewFiles,
    getActiveReviewIndex,
    setActiveReviewIndex,
    setActiveSheetIndex,
    renderTabs,
    renderActiveFile,
    handleReviewContentClick,
    handleDocumentOutlineClick,
    handleReviewContentBlur,
    showCanvasLoading,
    hideCanvasLoading,
    buildCurrentFieldPayload,
    createStreamingGuideMessage,
    runAutoAlignForActiveTable,
    callFieldAnnotationStream,
    applySchemaToActiveTable,
    answerLocalGuideQuestion,
    callGuideQuestionStream,
    listUnmappedFields,
    getActiveSheetInfo,
    reviewContent,
    reviewSubtitle,
    reviewCanvas,
    uploadStage,
    fileTabs,
    sheetTabs,
    confirmReviewBtn,
    nextStepBtn,
    buildJsonFromTable,
    saveConfirmedReviewData,
    getReviewNextUrl,
    tagInput,
    setTagSearchKeyword,
    setActiveColumnIndex,
    getActiveColumnIndex,
    renderFieldTags,
    addFieldTagGroup,
    addFieldTagToGroup,
    getStoredActiveTagGroupName,
    setActiveTagGroupName,
    loadFieldTagGroups,
    saveFieldTagGroups,
    moveTagToGroup,
    DEFAULT_FIELD_TAG_GROUPS,
    markActiveColumn,
    addFieldColumn,
    removeFieldColumn,
    applyTagToColumn,
    getTagLabelByKey,
    templateFileInput,
    templateSelect,
    templateMessage,
    buildTemplateFromActiveTable,
    storeTemplate,
    downloadJson,
    loadTemplates,
    applyTemplate,
    // 字段归一交互状态（AI 处理态 / 合并视图）：供宿主同步与测试断言。
    setMergedSheetView: (value: boolean) => { mergedSheetView = Boolean(value); },
    getMergedSheetView: () => mergedSheetView,
    setMergedTableView: (value: boolean) => { mergedTableView = Boolean(value); },
    getMergedTableView: () => mergedTableView,
    setMergedDocumentView: (value: boolean) => { mergedDocumentView = Boolean(value); },
    getMergedDocumentView: () => mergedDocumentView,
    getAiWorkingFiles: () => [...aiWorkingFiles],
    buildMappingsFromSchema
  };

  window.uploadReviewPageApi = {
    saveMappingDraft,
    syncCanvasLoadingPosition,
    handleFiles,
    handleReviewContentClick,
    handleDocumentOutlineClick,
    handleReviewContentBlur,
    handleReviewContentMouseUp,
    handleReviewContentKeyUp,
    handleReviewContentDragStart,
    handleReviewContentDragOver,
    handleReviewContentDragLeave,
    handleReviewContentDrop,
    handleDocumentRemarkClick,
    removeDocumentRemark,
    handleReviewSideToggleClick,
    handleReviewSideMouseEnter,
    handleReviewSideMouseLeave,
    getDocumentMetadataResults,
    setDocumentMetadataResults,
    focusDocumentEvidence: focusDocumentEvidence as UploadReviewPageApi['focusDocumentEvidence'],
    focusMetadataEvidence,
    focusDocumentOutline: focusDocumentOutline as unknown as UploadReviewPageApi['focusDocumentOutline'],
    getActiveBusinessTableId: () => currentBusinessTableId(),
    setActiveBusinessTableId,
    applyTagToColumn,
    // AI 辅助对齐（供 audit-bridge 从审核页触发，与机器人按钮同一实现）
    runAutoAlignForActiveTable
  };

  // 测试夹具入口只在 Vitest 环境暴露，生产构建不提供文档注入协议。
  if (import.meta.env.MODE === 'test') {
    window.uploadReviewPageApi!.loadTestDocument = loadTestDocument;
  }

  Object.assign(window.uploadReviewPageApi!, createUploadReviewBotActions(window.uploadReviewPageDeps as unknown as Parameters<typeof createUploadReviewBotActions>[0]));
  Object.assign(window.uploadReviewPageApi!, createUploadReviewFileActions(window.uploadReviewPageDeps as unknown as Parameters<typeof createUploadReviewFileActions>[0]));
  Object.assign(window.uploadReviewPageApi!, createUploadReviewFlowActions(window.uploadReviewPageDeps as unknown as Parameters<typeof createUploadReviewFlowActions>[0]));
  Object.assign(window.uploadReviewPageApi!, createUploadReviewTagActions(window.uploadReviewPageDeps as unknown as Parameters<typeof createUploadReviewTagActions>[0]));
  Object.assign(window.uploadReviewPageApi!, createUploadReviewTableEvents(window.uploadReviewPageDeps as unknown as Parameters<typeof createUploadReviewTableEvents>[0]));
  Object.assign(window.uploadReviewPageApi!, createUploadReviewTabEvents(window.uploadReviewPageDeps as unknown as Parameters<typeof createUploadReviewTabEvents>[0]));
  Object.assign(window.uploadReviewPageApi!, createUploadReviewTemplateActions(window.uploadReviewPageDeps as unknown as Parameters<typeof createUploadReviewTemplateActions>[0]));

  // 标签区依赖 uploadReviewPageApi 中的 bindTagGroupEvents / bindFieldTagEvents。
  // 必须在标签动作注册完成后再初始渲染，否则初始分组和“+”按钮没有点击事件。
  renderFieldTags();

  // 机器人页面可通过同源脚本调用 API，也可用自定义事件回传结构化元数据。
  function handleDocumentMetadataResults(event: Event): void {
    const detail = (event as CustomEvent).detail;
    if (!detail || disposed) return;
    setDocumentMetadataResults(detail);
  }
  window.addEventListener('meridian:document-metadata-results', handleDocumentMetadataResults, {
    signal: sessionEvents.signal
  });

  return function disposeUploadReviewBootstrap(): void {
    if (disposed) return;
    disposed = true;
    sessionEvents.abort();
    window.clearInterval(timer ?? undefined);
    activeAnnotationController?.abort();
    activeAnnotationController = null;
    hideCanvasLoading();
    textSelectionPopover?.remove();
    textSelectionPopover = null;
    clearEvidenceHighlight(reviewContent);
    reviewFiles = [];
  };
}
