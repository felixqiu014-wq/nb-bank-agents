// 上传审阅页 Bootstrap：承载页面初始化与遗留业务逻辑，后续继续拆分到 Feature。

import { createUploadReviewAnnotationActions } from './upload-review-annotation-actions.js';
import { createUploadReviewDocumentMetadataActions } from './upload-review-document-metadata-actions.js';
import { createUploadReviewDocumentActions } from './upload-review-document-actions.js';
import { createUploadReviewBotActions } from './upload-review-bot-actions.js';
import { createUploadReviewFileActions } from './upload-review-file-actions.js';
import { createUploadReviewFlowActions } from './upload-review-flow-actions.js';
import { createUploadReviewTagActions } from './upload-review-tag-actions.js';
import { createUploadReviewTableEvents } from './upload-review-table-events.js';
import { createUploadReviewTabEvents } from './upload-review-tab-events.js';
import { createUploadReviewTemplateActions } from './upload-review-template-actions.js';
import { cleanText, escapeHtml, trimCleanText } from '../../utils/text';
import { extOf } from '../../utils/file';
import { downloadBlob } from '../../utils/download.js';
import { readJson, writeJson } from '../../utils/storage';
import { saveReviewDataset } from '../../services/storage/review-dataset-store';
import { metadataRegistry } from '../../services/metadata/metadata-registry';
import { stripSheetHeaderRows } from '../../utils/sheet-header-rows';
import {
  createDocumentModel,
  rebuildDocumentModel,
  serializeDocumentForStorage,
  normalizeMetadataExtractions
} from './upload-review-document-model.js';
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
} from './upload-review-text-canvas.js';
import { hydrateReviewImages } from '../../utils/review-image-loader';
import { isSupportedUploadReviewTarget } from './upload-review-targets';

function scrollableAncestors(element) {
  const result = [];
  let node = element?.parentElement;
  while (node && node !== document.documentElement) {
    const style = getComputedStyle(node);
    if (/(auto|scroll|overlay)/.test(style.overflowY)) result.push(node);
    node = node.parentElement;
  }
  return result;
}

export function mountUploadReviewBootstrap({ scope = null } = {}) {
  const sessionEvents = new AbortController();
  let disposed = false;
  // 组件化宿主等场景兜底：确保沉浸式文本审阅布局已声明，避免文档正文退化为纯文本。
  if (globalThis.UPLOAD_REVIEW_TEXT_LAYOUT !== 'immersive') {
    globalThis.UPLOAD_REVIEW_TEXT_LAYOUT = 'immersive';
  }
  // 抽屉宿主：跟踪内容滚动容器，覆盖层与选中气泡需跟随滚动或隐藏。
  const trackedScrollContainers = new Set();
  const uploadStage = document.querySelector('.upload-stage');
    const uploadBox = document.getElementById('uploadBox');
    const fileInput = document.getElementById('fileInput');
    const taskQueue = document.getElementById('taskQueue');
    const rollerWindow = document.getElementById('rollerWindow');
    const rollerTrack = document.getElementById('rollerTrack');
    const taskTexts = ['正在接收上传文件', '正在识别文件类型', '正在建立上传任务', '正在推送至智能体工作流', '文件已进入处理队列'];
    const taskCards = taskTexts.map((text) => {
      const item = document.createElement('div');
      item.className = 'roller-card is-hidden';
      item.textContent = text;
      rollerTrack.appendChild(item);
      return item;
    });
    const uploadMain = document.getElementById('uploadMain');
    const uploadSub = document.getElementById('uploadSub');
    const fileName = document.getElementById('fileName');
    const reviewCanvas = document.getElementById('reviewCanvas');
    const sideAddFile = document.getElementById('sideAddFile');
    let uploadReviewBotRuntime = null;
    const reviewSubtitle = document.getElementById('reviewSubtitle');
    const fileTabs = document.getElementById('fileTabs');
    const fileInfoTitle = document.getElementById('fileInfoTitle');
    const fileInfoSummary = document.getElementById('fileInfoSummary');
    const warningList = document.getElementById('warningList');
    const reviewContent = document.getElementById('reviewContent');
    const reviewBody = document.getElementById('reviewBody');
    const reviewSide = document.getElementById('reviewSide');
    const reviewSideToggle = document.getElementById('reviewSideToggle');
    const tagPanel = document.getElementById('tagPanel');
    const documentOutlinePanel = document.getElementById('documentOutlinePanel');
    const documentOutline = document.getElementById('documentOutline');
    const documentRemarkPanel = document.getElementById('documentRemarkPanel');
    const metadataReviewModal = document.getElementById('metadataReviewModal');
    const metadataReviewHost = document.getElementById('metadataReviewHost');
    const metadataToggleBtn = document.getElementById('metadataToggleBtn');
    const confirmReviewBtn = document.getElementById('confirmReviewBtn');
    const nextStepBtn = document.getElementById('nextStepBtn');
    const sheetTabs = document.getElementById('sheetTabs');
    const templateNameInput = document.getElementById('templateNameInput');
    const templateSelect = document.getElementById('templateSelect');
    const templateFileInput = document.getElementById('templateFileInput');
    const templateMessage = document.getElementById('templateMessage');
    const tagInput = document.getElementById('tagInput');
    const tagList = document.getElementById('tagList');
    const tagGroupList = document.getElementById('tagGroupList');
    const tagGroupInput = document.getElementById('tagGroupInput');
    const addTagGroupBtn = document.getElementById('addTagGroupBtn');
    let timer = null;
    let reviewFiles = [];
    let documentExtractions = {
      schemaVersion: 'document_metadata_v1',
      fields: [],
      errors: [],
      validFieldCount: 0,
      invalidFieldCount: 0
    };
    let metadataStateLoaded = false;
    let activeEvidenceFocus = null;
    let activeTextSelection = null;
    let textSelectionPopover = null;
    let documentRemarks = [];
    let documentRemarksCollapsed = true;
    let reviewSideExpanded = false;
    let activeRemarkId = '';
    let lastRenderedRemarkDocumentId = '';
    let activeReviewIndex = 0;
    let activeSheetIndex = 0;
    let activeColumnIndex = 0;
    let autoAlignEnabled = true;
    let autoAlignRunning = false;
    /** 提取流程进行中的标志：内部渲染更新不取消自身请求（避免 AbortError 吞掉对齐结果）。 */
    let extractingMetadata = false;
    let activeAnnotationController = null;
    let tagSearchKeyword = '';
    let activeFieldTagGroups = [];
    let activeTagGroupName = '';
    const TEMPLATE_STORAGE_KEY = `bon_field_mapping_templates_v2_${getReviewTarget() || 'unknown'}`;
    const DOCUMENT_METADATA_STORAGE_KEY_PREFIX = 'bon_document_metadata_extractions_v1_';
    const DRAFT_KEY_PREFIX = 'bon_mapping_draft_v2_';
    const TEXT_SELECTION_TRANSFER_TYPE = 'application/x-meridian-text-selection';
    const DOCUMENT_REMARK_STORAGE_KEY_PREFIX = 'bon_document_selection_remarks_v1_';
    const DOCUMENT_REMARK_COLLAPSED_STORAGE_KEY_PREFIX = 'bon_document_remarks_collapsed_v1_';
    const REVIEW_SIDE_EXPANDED_STORAGE_KEY_PREFIX = 'bon_review_side_expanded_v1_';

    function closeMetadataReview() {
      if (!metadataReviewModal || !metadataToggleBtn) return;
      metadataReviewModal.hidden = true;
      metadataToggleBtn.setAttribute('aria-expanded', 'false');
      const fields = Array.isArray(documentExtractions.fields) ? documentExtractions.fields : [];
      metadataToggleBtn.textContent = fields.length ? `查看元数据（${fields.length} 项）` : '查看元数据';
    }

    function toggleMetadataReview() {
      if (!metadataReviewModal || !metadataToggleBtn || metadataToggleBtn.hidden) return;
      const expanded = metadataReviewModal.hidden;
      metadataReviewModal.hidden = !expanded;
      metadataToggleBtn.setAttribute('aria-expanded', String(expanded));
      const fields = Array.isArray(documentExtractions.fields) ? documentExtractions.fields : [];
      metadataToggleBtn.textContent = expanded
        ? '关闭元数据'
        : (fields.length ? `查看元数据（${fields.length} 项）` : '查看元数据');
    }

    function syncMetadataReviewControl() {
      if (!metadataReviewModal || !metadataToggleBtn) return;
      const fields = Array.isArray(documentExtractions.fields) ? documentExtractions.fields : [];
      const available = Boolean(reviewBody?.classList.contains('document-mode') && fields.length);
      metadataToggleBtn.hidden = !available;
      if (available) {
        metadataToggleBtn.textContent = metadataReviewModal.hidden
          ? `查看元数据（${fields.length} 项）`
          : '关闭元数据';
      } else {
        closeMetadataReview();
      }
    }

    function draftKey(fileName, sheetName, tableId = '') {
      return `${DRAFT_KEY_PREFIX}${getReviewTarget()}::${tableId || 'unscoped'}::${fileName || ''}::${sheetName || ''}`;
    }

    function snapshotTable(table) {
      const columns = [...table.querySelectorAll('.original-head th, .original-head td')]
        .filter(cell => !cell.classList.contains('control-cell'))
        .map(cell => cell.textContent.trim());
      const rowOffset = table.querySelector('.key-row') ? 2 : 1;
      const rows = [...table.rows].slice(rowOffset).map(row =>
        columns.map((_, columnIndex) => row.cells[columnIndex]?.textContent?.trim() || '')
      );
      return { columns, rows };
    }

    function saveSheetDraft(file, sheet, table) {
      if (!file || !sheet || !table) return;
      sheet.block = snapshotTable(table);
      const inputs = [...table.querySelectorAll('.key-row .key-input')];
      const mappings = inputs.map((input, index) => ({
        columnIndex: index,
        key: getMappingInputKey(input) || '',
        label: input.value.trim() || ''
      })).filter(mapping => mapping.key || mapping.label);
      if (!mappings.length) return;
      writeJson(draftKey(file.fileName, sheet.sheetName, file.tableId), {
        tableId: file.tableId || '',
        sheetName: sheet.sheetName || '',
        savedAt: Date.now(),
        mappings
      });
    }

    function saveMappingDraft() {
      const file = reviewFiles[activeReviewIndex];
      if (!file) return;
      const tables = [...reviewContent.querySelectorAll('.review-table')];
      if (['xlsx', 'xls', 'csv'].includes(extOf(file.fileName))) {
        saveSheetDraft(file, file.sheets?.[activeSheetIndex], tables[0]);
        return;
      }
      syncActiveReviewDocument();
      persistDocumentMetadata();
    }

    // JSON 映射模板：读取优先级高于 localStorage 草稿缓存（静态文件可随时调整，绕开缓存/key 对不上的问题）。
    let forecastMappingTemplatesCache = null;
    let forecastMappingTemplatesLoading = null;
    function loadForecastMappingTemplates() {
      if (forecastMappingTemplatesCache) return Promise.resolve(forecastMappingTemplatesCache);
      if (!forecastMappingTemplatesLoading) {
        forecastMappingTemplatesLoading = fetch(`${import.meta.env.BASE_URL}data/forecast-mapping-templates.json`)
          .then(response => (response.ok ? response.json() : null))
          .then(data => { forecastMappingTemplatesCache = data; return data; })
          .catch(() => null)
          .finally(() => { forecastMappingTemplatesLoading = null; });
      }
      return forecastMappingTemplatesLoading;
    }

    async function restoreMappingDraft() {
      const file = reviewFiles[activeReviewIndex];
      const sheet = file?.sheets?.[activeSheetIndex];
      let data = null;
      try {
        // 读取优先级：JSON 模板 > localStorage 草稿缓存
        const templates = await loadForecastMappingTemplates();
        const templateMappings = templates?.tables?.[file?.tableId]?.[sheet?.sheetName];
        if (Array.isArray(templateMappings) && templateMappings.length) {
          data = { tableId: file?.tableId || '', sheetName: sheet?.sheetName || '', savedAt: Date.now(), mappings: templateMappings, fromTemplate: true };
        }
      } catch { /* JSON 读取失败则走缓存 */ }
      if (!data) data = readJson(draftKey(file?.fileName, sheet?.sheetName, file?.tableId), null);
      if (!data) return;
      try {
        if (!data.mappings?.length) return;
        const table = getActiveTable();
        if (!table) return;
        const inputs = [...table.querySelectorAll('.key-row .key-input')];
        const hasCanonicalTable = Boolean(metadataRegistry.table(getReviewTarget(), currentBusinessTableId(file)));
        data.mappings.forEach(m => {
          if (!inputs[m.columnIndex]) return;
          const validField = metadataFieldByKey(m.key, file);
          if (hasCanonicalTable && !validField && m.key !== '__ignore__') return;
          setMappingInput(inputs[m.columnIndex], m.key, validField?.label || m.label || getTagLabelByKey(m.key));
        });
        templateMessage.textContent = data.fromTemplate ? '已应用映射模板' : `已恢复映射草稿（${new Date(data.savedAt).toLocaleTimeString()}）`;
        setTimeout(() => { if (templateMessage.textContent.includes('草稿') || templateMessage.textContent.includes('模板')) templateMessage.textContent = ''; }, 3000);
      } catch { /* ignore */ }
    }
    const DEFAULT_FIELD_TAG_GROUPS = [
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


    function resetTasks() {
      window.clearInterval(timer);
      taskQueue.classList.remove('hide');
      taskCards.forEach(card => card.className = 'roller-card is-hidden');
    }

    function renderWheel(index) {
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

    function sourceFileOf(source) {
      return source?.file instanceof File ? source.file : source;
    }

    function normalizeUploadSource(source, index = 0) {
      const file = sourceFileOf(source);
      if (!(file instanceof File)) return null;
      return {
        file,
        uploadId: source?.uploadId || `${Date.now()}-${index}-${Math.random().toString(36).slice(2, 8)}`,
        slotId: source?.slotId || '',
        slotIndex: Number.isInteger(source?.slotIndex) ? source.slotIndex : null,
        slotLabel: source?.slotLabel || '',
        tableId: source?.tableId || '',
        relatedTableIds: Array.isArray(source?.relatedTableIds) ? source.relatedTableIds : []
      };
    }

    function startQueue(sources) {
      const files = sources.map(sourceFileOf).filter(Boolean);
      resetTasks();
      taskQueue.classList.remove('hide');
      taskQueue.classList.add('show');
      uploadBox.classList.add('processing');
      uploadMain.textContent = '文件处理中';
      uploadSub.textContent = '正在准备上传任务，请稍候';
      fileName.textContent = files.length === 1 ? files[0].name : `${files.length} 个文件已选择`;

      let step = 0;
      const run = () => {
        renderWheel(step);
        if (step >= taskTexts.length - 1) {
          window.clearInterval(timer);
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


    const documentActions = createUploadReviewDocumentActions({
      reviewSubtitle,
      uploadSub,
      getReviewFiles,
      renderReview,
      parseMarkdownBlocks,
      looksLikeSheetSummaryTable
    });

    const { runDocumentReview: runDocumentReviewAction } = documentActions;
    const documentMetadataActions = createUploadReviewDocumentMetadataActions({
      getReviewFiles,
      getReviewTarget,
      getDocumentTableId: document => {
        const sourceFile = reviewFiles.find(file => file.document?.documentId === document.documentId);
        return currentBusinessTableId(sourceFile || document);
      },
      getMetadataFields: (target, tableId) => metadataRegistry.fieldsForTable(target, tableId),
      getMetadataTagGroups: (target, tableId) => metadataRegistry.tagGroupsForTable(target, tableId),
      matchMetadataField: (target, tableId, value) => metadataRegistry.matchField(target, tableId, value),
      getDocumentMetadataResults,
      setDocumentMetadataResults
    });
    const { extractActiveDocumentMetadata, extractAllDocumentMetadata } = documentMetadataActions;

    function parseMarkdownBlocks(markdown, fileName = '解析结果.md') {
      return createDocumentModel({ fileName, rawMarkdown: markdown }).blocks;
    }

    function currentBusinessTableId(file = reviewFiles[activeReviewIndex], explicitSheetName = '') {
      const target = getReviewTarget();
      const sheet = explicitSheetName
        ? file?.sheets?.find(item => item.sheetName === explicitSheetName)
        : file?.sheets?.[activeSheetIndex];
      const sheetName = explicitSheetName || sheet?.sheetName || '';
      const sheetTableId = metadataRegistry.tableIdForSheet(target, sheetName, '');
      if (sheetTableId) return sheetTableId;
      if (sheet?.tableId) return sheet.tableId;
      if (file?.tableId) return file.tableId;
      // 审核页按 scene 路由到对应要素表，避免所有文档默认落到开户字段表。
      if (target === 'audit') {
        const scene = new URLSearchParams(window.__UPLOAD_REVIEW_QUERY__ || window.location.search).get('scene') || 'open';
        const routedTableId = metadataRegistry.agent(target)?.sceneRouting?.[scene];
        if (routedTableId) return routedTableId;
      }
      return metadataRegistry.agent(target)?.tables?.[0]?.id || '';
    }

    function metadataFieldByKey(key, file = reviewFiles[activeReviewIndex], explicitSheetName = '') {
      const tableId = currentBusinessTableId(file, explicitSheetName);
      return metadataRegistry.fieldsForTable(getReviewTarget(), tableId).find(field => field.key === key) || null;
    }

    function suggestKey(header, index, file = reviewFiles[activeReviewIndex], explicitSheetName = '') {
      if (!autoAlignEnabled) return `field_${index + 1}`;
      const tableId = currentBusinessTableId(file, explicitSheetName);
      const field = metadataRegistry.matchField(getReviewTarget(), tableId, header);
      if (metadataRegistry.table(getReviewTarget(), tableId)) return field?.key || `field_${index + 1}`;
      const key = field?.key || suggestKeyFromHeader(header);
      return key || `field_${index + 1}`;
    }

    // canonical 元数据未加载或当前文件没有 tableId 时，保留旧字典作兼容兜底。
    function suggestKeyFromHeader(header = '') {
      const normalized = String(header || '').replace(/\s+/g, '').trim();
      const map = {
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

    function looksLikeFileName(text = '') {
      return /\.(docx?|xlsx?|csv|pdf|md|txt)\b/i.test(text) || /_[a-z0-9]{4,}\.(xlsx?|csv|docx?)$/i.test(text);
    }

    function looksLikeSheetSummaryTable(block) {
      const headers = (block.columns || []).map(item => cleanText(item).replace(/\*+/g, '').trim().toLowerCase());
      return headers.length <= 3 && headers.some(item => item === 'sheet' || item === '工作表' || item === 'sheet名' || item === 'sheet名称');
    }

    function reviewDocuments() {
      return reviewFiles.map(file => file.document).filter(Boolean);
    }

    function documentMetadataSchema() {
      const fields = new Map();
      const targetMeta = metadataRegistry.get(getReviewTarget()) || {};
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
        (targetMeta.tagGroups || []).forEach(group => (group.tags || []).forEach(field => {
          if (field?.key && !fields.has(field.key)) fields.set(field.key, { ...field });
        }));
      }
      return { fields: [...fields.values()] };
    }

    function metadataStorageKey() {
      return `${DOCUMENT_METADATA_STORAGE_KEY_PREFIX}${getReviewTarget()}`;
    }

    function persistDocumentMetadata() {
      writeJson(metadataStorageKey(), {
        ...documentExtractions,
        target: getReviewTarget(),
        documentIds: reviewDocuments().map(document => document.documentId),
        updatedAt: new Date().toISOString()
      });
    }

    function revalidateDocumentMetadata({ persist = false } = {}) {
      documentExtractions = normalizeMetadataExtractions(documentExtractions, reviewDocuments(), documentMetadataSchema());
      if (persist) persistDocumentMetadata();
      return documentExtractions;
    }

    function loadDocumentMetadataState() {
      if (metadataStateLoaded) return documentExtractions;
      metadataStateLoaded = true;
      const stored = readJson(metadataStorageKey(), null);
      const currentIds = new Set(reviewDocuments().map(document => document.documentId));
      const storedIds = Array.isArray(stored?.documentIds) ? stored.documentIds : [];
      const sameDocumentSet = !storedIds.length || storedIds.some(documentId => currentIds.has(documentId));
      if (stored && sameDocumentSet) {
        documentExtractions = normalizeMetadataExtractions(stored, reviewDocuments(), documentMetadataSchema());
      } else {
        // 无已保存快照时，先按当前 Agent 的 registry Schema 注入完整字段清单（值待提取），
        // 避免文档模式元数据面板显示「当前 Agent 尚未提供字段定义」。
        documentExtractions = normalizeMetadataExtractions(
          { schemaVersion: 'document_metadata_v1', fields: [] },
          reviewDocuments(),
          documentMetadataSchema()
        );
      }
      return documentExtractions;
    }

    function setDocumentMetadataResults(value, { persist = true, render = true } = {}) {
      syncActiveReviewDocument();
      documentExtractions = normalizeMetadataExtractions(value, reviewDocuments(), documentMetadataSchema());
      metadataStateLoaded = true;
      if (persist) persistDocumentMetadata();
      if (render && reviewFiles[activeReviewIndex]?.document) renderActiveFile();
      return documentExtractions;
    }

    function getDocumentMetadataResults() {
      return documentExtractions;
    }

    function findEvidenceDocumentIndex(reference = {}) {
      return reviewFiles.findIndex(file => {
        const document = file.document;
        if (!document) return false;
        if (reference.documentId && document.documentId === reference.documentId) return true;
        if (reference.fileId && (document.fileId === reference.fileId || document.documentId === reference.fileId)) return true;
        if (reference.fileName && document.fileName === reference.fileName) return true;
        return reference.blockId && document.blocks?.some(block => block.blockId === reference.blockId);
      });
    }

    function focusDocumentEvidence(reference = {}) {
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

    function focusMetadataEvidence(fieldIndex, evidenceIndex = 0) {
      const field = documentExtractions.fields?.[Number(fieldIndex)];
      const reference = field?.evidence?.[Number(evidenceIndex)];
      if (!reference) return { found: false, reason: '字段没有来源证据' };
      return focusDocumentEvidence(reference);
    }

    function remarksStorageKey() {
      return `${DOCUMENT_REMARK_STORAGE_KEY_PREFIX}${getReviewTarget() || 'unknown'}`;
    }

    function loadDocumentRemarksState() {
      const data = readJson(remarksStorageKey(), []);
      documentRemarks = Array.isArray(data) ? data : [];
      return documentRemarks;
    }

    function persistDocumentRemarks() {
      writeJson(remarksStorageKey(), documentRemarks);
    }

    function remarksCollapsedStorageKey() {
      return `${DOCUMENT_REMARK_COLLAPSED_STORAGE_KEY_PREFIX}${getReviewTarget() || 'unknown'}`;
    }

    function reviewSideExpandedStorageKey() {
      return `${REVIEW_SIDE_EXPANDED_STORAGE_KEY_PREFIX}${getReviewTarget() || 'unknown'}`;
    }

    function loadReviewSideExpandedState() {
      const stored = readJson(reviewSideExpandedStorageKey(), null);
      reviewSideExpanded = stored == null ? false : Boolean(stored);
      return reviewSideExpanded;
    }

    function persistReviewSideExpandedState() {
      writeJson(reviewSideExpandedStorageKey(), reviewSideExpanded);
    }

    function setReviewSideExpanded(value, { persist = false } = {}) {
      reviewSideExpanded = Boolean(value);
      if (persist) persistReviewSideExpandedState();
      if (reviewBody) reviewBody.classList.toggle('side-expanded', reviewSideExpanded);
      if (reviewSide) reviewSide.classList.toggle('is-expanded', reviewSideExpanded);
      if (reviewSideToggle) reviewSideToggle.textContent = '目录';
    }

    function toggleReviewSideExpanded() {
      setReviewSideExpanded(!reviewSideExpanded, { persist: true });
    }

    function handleReviewSideMouseEnter() {
      setReviewSideExpanded(true);
    }

    function handleReviewSideMouseLeave() {
      setReviewSideExpanded(false);
    }

    function loadDocumentRemarksCollapsedState() {
      // 批注栏进入文档时必须默认收起，避免 localStorage 中的历史展开状态污染新页面。
      documentRemarksCollapsed = true;
      return documentRemarksCollapsed;
    }

    function persistDocumentRemarksCollapsedState() {
      writeJson(remarksCollapsedStorageKey(), documentRemarksCollapsed);
    }

    function setDocumentRemarksCollapsed(value) {
      documentRemarksCollapsed = Boolean(value);
      persistDocumentRemarksCollapsedState();
      if (reviewBody) reviewBody.classList.toggle('remark-collapsed', documentRemarksCollapsed);
      if (documentRemarkPanel) documentRemarkPanel.classList.toggle('is-collapsed', documentRemarksCollapsed);
      renderDocumentRemarks();
    }

    function toggleDocumentRemarksCollapsed() {
      setDocumentRemarksCollapsed(!documentRemarksCollapsed);
    }

    function visibleDocumentRemarks() {
      const documentId = reviewFiles[activeReviewIndex]?.document?.documentId || '';
      return documentRemarks.filter(item => !documentId || item.reference?.documentId === documentId);
    }

    function renderDocumentRemarks() {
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
      const escape = value => String(value || '')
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

    function currentSectionTitle(reference = {}) {
      const documentModel = reviewFiles[activeReviewIndex]?.document;
      const section = documentModel?.sections?.find(item => item.sectionId === reference.sectionId);
      return section?.title || '';
    }

    function addSelectionRemark(note = '') {
      const payload = activeTextSelection || buildTextSelectionPayload();
      const remarkNote = String(note || '').trim();
      if (!payload || !remarkNote) {
        appendGuideMessage('请先选中原文并填写备注内容。');
        return null;
      }
      const id = `remark-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      const remark = {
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

    function removeDocumentRemark(id = '') {
      documentRemarks = documentRemarks.filter(item => item.id !== id);
      if (activeRemarkId === id) activeRemarkId = '';
      persistDocumentRemarks();
      renderDocumentRemarks();
    }

    function focusDocumentRemark(id = '') {
      const remark = documentRemarks.find(item => item.id === id);
      if (!remark?.reference) return;
      activeRemarkId = id;
      renderDocumentRemarks();
      focusDocumentEvidence(remark.reference);
    }

    function handleDocumentRemarkClick(event) {
      const toggle = event.target.closest('[data-action="toggle-remarks-collapse"]');
      if (toggle) {
        event.preventDefault();
        toggleDocumentRemarksCollapsed();
        return;
      }
      const card = event.target.closest('.document-remark-card');
      if (!card) return;
      const id = card.dataset.remarkId || '';
      if (event.target.closest('[data-action="remove-remark"]')) {
        event.preventDefault();
        removeDocumentRemark(id);
        return;
      }
      event.preventDefault();
      focusDocumentRemark(id);
    }

    function handleReviewSideToggleClick() {
      toggleReviewSideExpanded();
    }

    function elementFromNode(node) {
      if (!node) return null;
      return node.nodeType === Node.ELEMENT_NODE ? node : node.parentElement;
    }

    function normalizeSelectedText(value = '') {
      return cleanText(value)
        .replace(/[ \t]+/g, ' ')
        .replace(/\n[ \t]+/g, '\n')
        .replace(/\n{3,}/g, '\n\n')
        .trim();
    }

    function shortSelectionLabel(value = '', maxLength = 38) {
      const text = normalizeSelectedText(value).replace(/\s+/g, ' ');
      return text.length > maxLength ? `${text.slice(0, maxLength)}…` : text;
    }

    function selectionBlockFromRange(range, canvas) {
      const common = elementFromNode(range.commonAncestorContainer);
      const nearest = common?.closest('[data-block-id]');
      if (nearest && canvas.contains(nearest)) return nearest;
      return [...canvas.querySelectorAll('[data-block-id]')].find(node => {
        try { return range.intersectsNode(node); }
        catch { return false; }
      }) || null;
    }

    function matchingEvidenceQuote(blockId, selectedText) {
      const text = normalizeSelectedText(selectedText);
      const block = reviewFiles[activeReviewIndex]?.document?.blocks?.find(item => item.blockId === blockId);
      const blockText = cleanText(block?.text || '');
      if (!blockText || blockText.includes(text)) return text;
      const line = text.split(/\n+/).map(item => item.trim()).find(item => item && blockText.includes(item));
      if (line) return line;
      const token = text.split(/\s+/).find(item => item.length >= 2 && blockText.includes(item));
      return token || text;
    }

    function buildTextSelectionPayload(selection = globalThis.getSelection?.()) {
      const file = reviewFiles[activeReviewIndex];
      const canvas = reviewContent.querySelector('.document-text-canvas');
      if (!file?.document || !canvas || !selection || !selection.rangeCount || selection.isCollapsed) return null;
      const range = selection.getRangeAt(0);
      const common = elementFromNode(range.commonAncestorContainer);
      if (!common || !canvas.contains(common) || common.closest('[data-metadata-review]')) return null;
      const value = normalizeSelectedText(selection.toString());
      if (!value) return null;
      const blockNode = selectionBlockFromRange(range, canvas);
      if (!blockNode) return null;
      syncActiveReviewDocument();
      const reference = {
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

    function ensureTextSelectionPopover() {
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
      const chip = popover.querySelector('.text-selection-chip');
      chip?.addEventListener('dragstart', event => {
        if (!activeTextSelection || !event.dataTransfer) return;
        event.dataTransfer.effectAllowed = 'copy';
        event.dataTransfer.setData(TEXT_SELECTION_TRANSFER_TYPE, JSON.stringify(activeTextSelection));
        event.dataTransfer.setData('text/plain', activeTextSelection.value || '');
      }, { signal: sessionEvents.signal });
      chip?.addEventListener('dragend', () => clearTextDropReady(), { signal: sessionEvents.signal });
      popover.querySelector('.text-selection-close')?.addEventListener('click', () => hideTextSelectionPopover(), { signal: sessionEvents.signal });
      popover.querySelector('.text-selection-add-note')?.addEventListener('click', () => {
        const noteInput = popover.querySelector('.text-selection-note');
        addSelectionRemark(noteInput?.value || '');
      }, { signal: sessionEvents.signal });
      document.body.appendChild(popover);
      textSelectionPopover = popover;
      return popover;
    }

    function showTextSelectionPopover(payload, range) {
      const popover = ensureTextSelectionPopover();
      const chip = popover.querySelector('.text-selection-chip');
      if (chip) {
        chip.textContent = payload.label || payload.value;
        chip.title = payload.value;
      }
      const noteInput = popover.querySelector('.text-selection-note');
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

    function hideTextSelectionPopover() {
      activeTextSelection = null;
      if (textSelectionPopover) textSelectionPopover.hidden = true;
    }

    function handleReviewContentMouseUp(event) {
      if (event.target?.closest?.('.metadata-review-panel, .text-selection-popover')) return;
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

    function handleReviewContentKeyUp() {
      window.requestAnimationFrame(() => {
        const selection = globalThis.getSelection?.();
        const payload = buildTextSelectionPayload(selection);
        if (!payload || !selection?.rangeCount) return;
        activeTextSelection = payload;
        showTextSelectionPopover(payload, selection.getRangeAt(0));
      });
    }

    function handleReviewContentDragStart(event) {
      if (!event.target?.closest?.('.document-text-canvas') || !event.dataTransfer) return;
      const selection = globalThis.getSelection?.();
      const payload = activeTextSelection || buildTextSelectionPayload(selection);
      if (!payload) return;
      activeTextSelection = payload;
      event.dataTransfer.effectAllowed = 'copy';
      event.dataTransfer.setData(TEXT_SELECTION_TRANSFER_TYPE, JSON.stringify(payload));
      event.dataTransfer.setData('text/plain', payload.value || '');
    }

    function metadataDropTarget(event) {
      const node = event.target?.closest?.('[data-metadata-value], .metadata-card, .metadata-review-table tbody tr');
      if (!node) return null;
      const fieldIndex = node.dataset.metadataValue ?? node.dataset.fieldIndex;
      if (fieldIndex != null && fieldIndex !== '') return { node, fieldIndex: Number(fieldIndex) };
      const valueNode = node.querySelector?.('[data-metadata-value]');
      const rowNode = node.closest?.('[data-field-index]');
      const index = valueNode?.dataset?.metadataValue ?? rowNode?.dataset?.fieldIndex;
      return index == null ? null : { node: valueNode || rowNode || node, fieldIndex: Number(index) };
    }

    function clearTextDropReady() {
      reviewContent?.querySelectorAll('.text-drop-ready').forEach(node => node.classList.remove('text-drop-ready'));
    }

    function hasTextSelectionDrag(event) {
      const types = [...(event.dataTransfer?.types || [])];
      return types.includes(TEXT_SELECTION_TRANSFER_TYPE) || (types.includes('text/plain') && Boolean(activeTextSelection));
    }

    function payloadFromTextDrop(event) {
      const raw = event.dataTransfer?.getData(TEXT_SELECTION_TRANSFER_TYPE) || '';
      if (raw) {
        try { return JSON.parse(raw); }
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
      };
    }

    function handleReviewContentDragOver(event) {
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

    function handleReviewContentDragLeave(event) {
      if (!event.relatedTarget || !(event.relatedTarget instanceof Node) || !reviewContent.contains(event.relatedTarget)) clearTextDropReady();
    }

    function applyTextSelectionToMetadata(fieldIndex, payload) {
      const field = documentExtractions.fields?.[fieldIndex];
      const value = normalizeSelectedText(payload?.value || '');
      if (!field || !value) return false;
      syncActiveReviewDocument();
      const currentFile = reviewFiles[activeReviewIndex];
      const evidence = {
        ...(payload.reference || {}),
        source: 'manual_selection',
        documentId: payload.reference?.documentId || currentFile?.document?.documentId || '',
        fileId: payload.reference?.fileId || currentFile?.document?.fileId || currentFile?.uploadId || '',
        fileName: payload.reference?.fileName || currentFile?.fileName || '',
        quote: payload.reference?.quote || value,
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

    function handleReviewContentDrop(event) {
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

    function focusDocumentOutline(reference = {}) {
      const targetIndex = findEvidenceDocumentIndex(reference);
      if (targetIndex < 0) return { found: false, reason: '未找到来源文档' };
      if (activeReviewIndex !== targetIndex) {
        syncActiveReviewDocument();
        activeReviewIndex = targetIndex;
        activeSheetIndex = 0;
        renderTabs();
        renderActiveFile();
      }
      const escape = value => globalThis.CSS?.escape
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

    function handleDocumentOutlineClick(event) {
      const item = event.target.closest('[data-action="focus-outline-block"], [data-action="focus-outline-section"]');
      if (!item) return;
      event.preventDefault();
      focusDocumentOutline({
        documentId: item.dataset.documentId,
        sectionId: item.dataset.sectionId,
        blockId: item.dataset.blockId || ''
      });
    }

    function handleReviewContentClick(event) {
      const jump = event.target.closest('[data-action="focus-evidence"]');
      if (jump) {
        event.preventDefault();
        focusMetadataEvidence(jump.dataset.fieldIndex, jump.dataset.evidenceIndex);
        return;
      }
      // 点击有来源证据的元数据卡片/行，直接跳到正文证据位置；点击可编辑值时仍保留编辑行为。
      if (event.target.closest('[contenteditable="true"], button, a, input, textarea')) return;
      const metadataItem = event.target.closest('.metadata-card[data-has-evidence="true"], .metadata-review-table tbody tr[data-has-evidence="true"]');
      if (!metadataItem) return;
      event.preventDefault();
      focusMetadataEvidence(metadataItem.dataset.fieldIndex, metadataItem.dataset.evidenceIndex || 0);
    }

    function handleReviewContentBlur(event) {
      if (event.target.classList.contains('key-input')) {
        saveMappingDraft();
        return;
      }
      const valueCell = event.target.closest('[data-metadata-value]');
      if (valueCell && syncMetadataValueFromCell(valueCell, documentExtractions)) {
        persistDocumentMetadata();
        return;
      }
      if (!event.target.closest('.document-text-canvas')) return;
      // 失焦时只同步模型，不重建 DOM，避免用户随后点击“定位来源”时目标节点被提前替换。
      syncActiveReviewDocument();
      revalidateDocumentMetadata({ persist: true });
    }

    function syncActiveReviewDocument() {
      const file = reviewFiles[activeReviewIndex];
      if (!file?.document) return null;
      const canvas = reviewContent.querySelector('.document-text-canvas');
      if (!canvas) return file.document;
      const blocks = snapshotDocumentBlocks(canvas, file.document);
      file.document = rebuildDocumentModel(file.document, blocks);
      file.blocks = file.document.blocks;
      file.markdown = file.document.rawMarkdown;
      return file.document;
    }

    function renderReview(files, append = false) {
      const parsedFiles = files.map((file, index) => {
        const localSheets = Array.isArray(file.localSheets) ? file.localSheets : [];
        const spreadsheet = ['xlsx', 'xls', 'csv'].includes(extOf(file.fileName)) && localSheets.length > 0;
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
        };
      });
      const startIndex = reviewFiles.length;
      reviewFiles = append ? [...reviewFiles, ...parsedFiles] : parsedFiles;
      activeReviewIndex = append ? startIndex : 0;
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

    function renderTabs() {
      fileTabs.replaceChildren();
      reviewFiles.forEach((file, index) => {
        const button = document.createElement('button');
        button.type = 'button';
        button.classList.toggle('active', index === activeReviewIndex);
        button.dataset.index = String(index);
        const title = document.createElement('span');
        title.className = 'tab-title';
        title.textContent = file.fileName;
        const close = document.createElement('span');
        close.className = 'tab-close';
        close.dataset.close = String(index);
        close.setAttribute('aria-label', '关闭');
        close.textContent = '×';
        button.append(title, close);
        fileTabs.appendChild(button);
      });
      bindFileTabsEvents();
    }

    function renderSheetTabs() {
      sheetTabs.innerHTML = '';
    }

    function renderInlineSheetTabs(container) {
      const file = reviewFiles[activeReviewIndex];
      const sheets = file?.sheets || [];
      container.replaceChildren();
      sheets.forEach((sheet, index) => {
        const button = document.createElement('button');
        button.type = 'button';
        button.classList.toggle('active', sheets.length <= 1 || index === activeSheetIndex);
        button.dataset.sheet = String(index);
        button.textContent = sheet.sheetName;
        container.appendChild(button);
      });
      bindInlineSheetTabsEvents(container);
    }

    function renderActiveFile() {
      if (autoAlignRunning && !extractingMetadata) activeAnnotationController?.abort();
      hideCanvasLoading();
      clearEvidenceHighlight(reviewContent);
      hideTextSelectionPopover();
      const file = reviewFiles[activeReviewIndex];
      if (!file) return;
      const type = extOf(file.fileName);
      const isSheet = ['xlsx', 'xls', 'csv'].includes(type) && file.sheets.length;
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
      if (metadataReviewHost) metadataReviewHost.replaceChildren();
      closeMetadataReview();
      renderSheetTabs(file, type);
      activeColumnIndex = 0;
      if (isSheet) {
        reviewBody?.classList.remove('remark-collapsed');
        documentRemarkPanel?.classList.remove('is-collapsed');
        const sheet = file.sheets[Math.min(activeSheetIndex, file.sheets.length - 1)];
        const h = document.createElement('h2');
        h.textContent = sheet.sheetName;
        h.contentEditable = 'true';
        h.className = 'editable-text';
        reviewContent.appendChild(h);
        reviewContent.appendChild(renderTableBlock(sheet.block, type, file, sheet.sheetName));
        if (documentRemarkPanel) documentRemarkPanel.innerHTML = '';
        setTimeout(restoreMappingDraft, 0);
        hydrateReviewImages(reviewContent);
        return;
      }
      renderDocumentOutline(documentOutline, file.document);
      renderMetadataReviewTable(metadataReviewHost, documentExtractions, { activeDocumentId: file.document?.documentId || '' });
      syncMetadataReviewControl();
      renderDocumentCanvas(reviewContent, file.document, {
        renderTableBlock: block => renderTableBlock(block, type, file, '')
      });
      applyMetadataEvidenceMarkers(reviewContent, documentExtractions, { activeDocumentId: file.document?.documentId || '' });
      hydrateReviewImages(reviewContent);
      const remarkDocumentId = file.document?.documentId || '';
      if (remarkDocumentId && remarkDocumentId !== lastRenderedRemarkDocumentId) {
        lastRenderedRemarkDocumentId = remarkDocumentId;
      }
      // 每次进入/重渲染文档默认关闭批注抽屉；用户点击右侧「批注」tab 后再展开。
      documentRemarksCollapsed = true;
      renderDocumentRemarks();
      if (activeEvidenceFocus?.documentId === file.document?.documentId) {
        requestAnimationFrame(() => highlightEvidence(reviewContent, activeEvidenceFocus));
      }
    }

    function renderTableBlock(block, type, contextFile = reviewFiles[activeReviewIndex], explicitSheetName = '') {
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

    function addFieldColumn(table) {
      [...table.rows].forEach((row, rowIndex) => {
        const insertIndex = Math.max(0, row.cells.length - 1);
        const cell = rowIndex === 0 || rowIndex === 1 ? document.createElement('th') : document.createElement('td');
        if (rowIndex === 0) cell.innerHTML = `<span class="mapping-cell"><input class="key-input" value="field_${insertIndex + 1}" data-key="field_${insertIndex + 1}" data-label="field_${insertIndex + 1}" /><button class="field-mini-btn" type="button" data-action="remove-field" title="删除此字段">−</button></span>`;
        else if (rowIndex === 1) { cell.textContent = ''; cell.className = 'generated-col editable-cell'; cell.contentEditable = 'true'; }
        else { cell.textContent = ''; cell.className = 'generated-col editable-cell'; cell.contentEditable = 'true'; }
        row.insertBefore(cell, row.cells[insertIndex] || null);
      });
    }

    function removeFieldColumn(table, index) {
      [...table.rows].forEach(row => {
        if (index < 0 || index >= row.cells.length - 1) return;
        if (row.cells.length <= 2) return;
        row.deleteCell(index);
      });
    }

    function buildJsonFromTable(table) {
      const keyInputs = [...table.querySelectorAll('.key-row .key-input')];
      const keys = keyInputs.map(input => getMappingInputKey(input)).map((key, index) => key || `field_${index + 1}`);
      const rows = [...table.rows].slice(2);
      return rows.map(row => {
        const item = {};
        keys.forEach((key, index) => {
          if (key === '__ignore__') return;
          item[key] = row.cells[index]?.textContent?.trim() || '';
        });
        return item;
      });
    }

    function loadTemplates() {
      return readJson(TEMPLATE_STORAGE_KEY, []);
    }

    function saveTemplates(templates) {
      writeJson(TEMPLATE_STORAGE_KEY, templates);
      renderTemplateSelect();
    }


    function normalizeTagGroups(value) {
      if (!Array.isArray(value) || !value.length) return structuredClone(DEFAULT_FIELD_TAG_GROUPS);
      if (value[0]?.tags) return value.map(group => ({ ...group, name: group.name, tags: Array.isArray(group.tags) ? group.tags : [] }));
      return [{ name: '自定义', tags: value }];
    }

    function syncFieldTagGroups(file = reviewFiles[activeReviewIndex]) {
      const tableId = currentBusinessTableId(file);
      const groups = metadataRegistry.tagGroupsForTable(getReviewTarget(), tableId);
      activeFieldTagGroups = normalizeTagGroups(groups.length ? groups : DEFAULT_FIELD_TAG_GROUPS);
      if (!activeFieldTagGroups.some(group => group.name === activeTagGroupName)) {
        activeTagGroupName = activeFieldTagGroups[0]?.name || '';
      }
      renderFieldTags();
      return activeFieldTagGroups;
    }

    function loadFieldTagGroups() {
      return normalizeTagGroups(activeFieldTagGroups.length ? activeFieldTagGroups : DEFAULT_FIELD_TAG_GROUPS);
    }

    // 标签来自目标 Agent 元数据，仅在本次页面会话内更新，不持久化为上传页业务配置。
    function saveFieldTagGroups(groups) {
      activeFieldTagGroups = normalizeTagGroups(groups);
    }

    function getStoredActiveTagGroupName() {
      return activeTagGroupName;
    }

    function getActiveTagGroupName(groups = loadFieldTagGroups()) {
      return groups.some(group => group.name === activeTagGroupName) ? activeTagGroupName : '';
    }

    function setActiveTagGroupName(name) {
      activeTagGroupName = name || '';
    }

    function tagMatchesSearch(tag) {
      if (!tagSearchKeyword) return false;
      const keyword = tagSearchKeyword.toLowerCase();
      return String(tag.label || '').toLowerCase().includes(keyword) || String(tag.key || '').toLowerCase().includes(keyword);
    }

    function groupMatchesSearch(group) {
      if (!tagSearchKeyword) return false;
      return (group.tags || []).some(tagMatchesSearch);
    }

    function bindFieldTagEvents(scope = document) {
      window.uploadReviewPageApi?.bindFieldTagEvents(scope);
    }

    function bindTagGroupEvents(scope) {
      window.uploadReviewPageApi?.bindTagGroupEvents(scope);
    }

    function bindFileTabsEvents() {
      window.uploadReviewPageApi?.bindFileTabsEvents();
    }

    function bindInlineSheetTabsEvents(container) {
      window.uploadReviewPageApi?.bindInlineSheetTabsEvents(container);
    }

    function moveTagToGroup(data, targetGroupName) {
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

    function renderTagGroups(groups = loadFieldTagGroups()) {
      let activeName = getActiveTagGroupName(groups);
      if (tagSearchKeyword) {
        const matchedGroup = groups.find(groupMatchesSearch);
        if (matchedGroup) activeName = matchedGroup.name;
      }
      tagGroupList.innerHTML = groups.map(group => {
        const opened = group.name === activeName;
        const tags = (group.tags || []).map((tag, index) => {
          const hit = tagMatchesSearch(tag);
          const requirement = tag.requirement || 'optional';
          const displayLabel = tag.displayLabel || tag.label;
          const visibilityNote = tag.backendOnly ? '后台取数 · 不展示于台账' : tag.visible === false ? '解析标签 · 不展示于台账' : '最终台账抬头';
          return `<button class="field-tag ${hit ? 'search-hit' : ''}" type="button" draggable="true" data-index="${index}" data-group="${escapeHtml(group.name)}" data-label="${escapeHtml(tag.label)}" data-key="${escapeHtml(tag.key)}" data-metadata-ref="${escapeHtml(tag.metadataRef || '')}" data-type="${escapeHtml(tag.type || '')}" data-visible="${tag.visible !== false}" data-backend-only="${tag.backendOnly === true}" data-requirement="${escapeHtml(requirement)}" title="${escapeHtml(visibilityNote)} · ${requirement === 'required' ? '必填' : requirement === 'conditional' ? '条件必填' : '可选'} · ${escapeHtml(tag.key)}">${escapeHtml(displayLabel)}</button>`;
        }).join('');
        return `
          <div class="tag-group-item" data-group="${escapeHtml(group.name)}">
            <div class="tag-group-head">
              <button class="tag-group-btn ${opened ? 'active' : ''}" type="button" data-group="${escapeHtml(group.name)}">${opened ? '▾' : '▸'} ${escapeHtml(group.name)}</button>
            </div>
            ${opened ? `<div class="tag-group-tags">${tags || '<span class="template-message">该分组暂无标签</span>'}</div>` : ''}
          </div>
        `;
      }).join('');
      tagList.innerHTML = '';

      bindTagGroupEvents(tagGroupList);

    }

    function renderFieldTags() {
      renderTagGroups(loadFieldTagGroups());
    }

    function addFieldTagToGroup(groupName) {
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

    function addFieldTagGroup() {
      const name = tagGroupInput.value.trim();
      if (!name) return;
      const groups = loadFieldTagGroups();
      if (!groups.some(group => group.name === name)) groups.push({ name, tags: [] });
      saveFieldTagGroups(groups);
      setActiveTagGroupName(name);
      tagGroupInput.value = '';
      renderFieldTags();
    }

    function applyTagToColumn(columnIndex, key, label = '') {
      const table = getActiveTable();
      if (!table || !key) return;
      const inputs = [...table.querySelectorAll('.key-row .key-input')];
      const index = Math.max(0, Math.min(columnIndex, inputs.length - 1));
      if (!inputs[index]) return;
      setMappingInput(inputs[index], key, label || getTagLabelByKey(key));
      activeColumnIndex = index;
      inputs[index].classList.remove('ai-empty');
      setLowConfidenceBadge(inputs[index], false);
      markActiveColumn(table);
      appendGuideMessage(`已应用标签：第 ${index + 1} 列 → ${label || getTagLabelByKey(key)}（${key}）`);
    }

    function renderTemplateSelect() {
      const templates = loadTemplates();
      templateSelect.replaceChildren();
      if (!templates.length) {
        templateSelect.add(new Option('暂无模板', ''));
        return;
      }
      templates.forEach((template, index) => templateSelect.add(new Option(String(template.name || ''), String(index))));
    }

    function getReviewTarget() {
      const queryTarget = new URLSearchParams(window.__UPLOAD_REVIEW_QUERY__ || window.location.search).get('target') || '';
      const target = window.REVIEW_TARGET ?? queryTarget;
      return isSupportedUploadReviewTarget(target) ? target : '';
    }

    function getReviewNextUrl() {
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

    function mappingsFromHeaders(headers, file, sheetName) {
      const tableId = currentBusinessTableId(file, sheetName);
      const draft = readJson(draftKey(file?.fileName, sheetName, tableId), null);
      const savedMappings = Array.isArray(draft?.mappings) ? draft.mappings : [];
      return headers.map((sourceHeader, columnIndex) => {
        const saved = savedMappings.find(item => item.columnIndex === columnIndex);
        const field = metadataRegistry.matchField(getReviewTarget(), tableId, sourceHeader);
        const savedField = saved?.key ? metadataFieldByKey(saved.key, file, sheetName) : null;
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

    function recordsFromRows(rows, mappings) {
      // 剔除误入数据的表头/标题行，防止把表头当数值参与计算（银行/科目列等）。
      const { rows: dataRows, removedRowIndexes } = stripSheetHeaderRows(rows || [], mappings || []);
      if (removedRowIndexes.length) {
        console.debug(`[字段映射] 已剔除 ${removedRowIndexes.length} 行表头/标题行：`, removedRowIndexes);
      }
      return dataRows.map(row => {
        const record = {};
        mappings.forEach((mapping, columnIndex) => {
          if (mapping.key === '__ignore__') return;
          const key = mapping.key || `field_${columnIndex + 1}`;
          record[key] = cleanText(row?.[columnIndex] ?? '').trim();
        });
        return record;
      });
    }

    function serializeStoredSheet(file, fileIndex, sheet, sheetIndex) {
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

    function serializeVisibleTable(table, file, fileIndex, sheet, sheetIndex) {
      const headers = [...table.querySelectorAll('.original-head th, .original-head td')]
        .filter(cell => !cell.classList.contains('control-cell'))
        .map(cell => cell.textContent.trim());
      const keyInputs = [...table.querySelectorAll('.key-row .key-input')];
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

    function collectConfirmedReviewData() {
      saveMappingDraft();
      const visibleTables = [...reviewContent.querySelectorAll('.review-table')];
      const collectedTables = reviewFiles.flatMap((file, fileIndex) => {
        const spreadsheet = ['xlsx', 'xls', 'csv'].includes(extOf(file.fileName));
        return (file.sheets || []).map((sheet, sheetIndex) => {
          let visibleTable = null;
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
      const tables = collectedTables.map((table, tableIndex) => ({ tableIndex, ...table }));
      const files = reviewFiles.map((file, fileIndex) => ({
        fileIndex,
        uploadId: file.uploadId || '',
        slotId: file.slotId || '',
        slotLabel: file.slotLabel || '',
        tableId: currentBusinessTableId(file),
        fileName: file.fileName,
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
      const documents = reviewDocuments().map(serializeDocumentForStorage);
      revalidateDocumentMetadata({ persist: true });
      return {
        version: 3,
        metadataVersion: metadataRegistry.version(),
        target: getReviewTarget(),
        confirmedAt: new Date().toISOString(),
        files,
        tables,
        documents,
        remarks: documentRemarks,
        extractions: documentExtractions
      };
    }

    function saveConfirmedReviewData() {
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

    function syncGlobalNavActive() {
      const target = getReviewTarget();
      document.querySelectorAll('.side-nav a').forEach(link => {
        link.classList.toggle('active', link.dataset.nav === target);
      });
    }

    function getActiveTable() {
      return reviewContent.querySelector('.review-table');
    }

    function placeCanvasLoading(loading) {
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

    function showCanvasLoading(text = '请等待...') {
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

    function syncCanvasLoadingPosition() {
      document.querySelectorAll('.canvas-loading').forEach(placeCanvasLoading);
    }

    function hideCanvasLoading() {
      document.querySelectorAll('.canvas-loading').forEach(node => node.remove());
      window.removeEventListener('resize', syncCanvasLoadingPosition);
      window.removeEventListener('scroll', syncCanvasLoadingPosition, true);
    }


    function getTagLabelByKey(key) {
      const groups = loadFieldTagGroups();
      for (const group of groups) {
        const found = (group.tags || []).find(tag => tag.key === key);
        if (found) return found.displayLabel || found.label || found.key;
      }
      return key;
    }

    function setMappingInput(input, key, label) {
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

    function getMappingInputKey(input) {
      const value = input.value.trim();
      const label = input.dataset.label || '';
      const key = input.dataset.key || '';
      return key && value === label ? key : value;
    }

    function markActiveColumn(table = getActiveTable()) {
      if (!table) return;
      const inputs = [...table.querySelectorAll('.key-row .key-input')];
      inputs.forEach((input, index) => input.classList.toggle('ai-current', index === activeColumnIndex));
    }

    function getActiveSheetInfo() {
      const file = reviewFiles[activeReviewIndex];
      const sheet = file?.sheets?.[activeSheetIndex];
      return { file, sheet };
    }

    function setActiveBusinessTableId(tableId = '') {
      const normalized = String(tableId || '').trim();
      const { file, sheet } = getActiveSheetInfo();
      if (!normalized || !file || !sheet) return false;
      sheet.tableId = normalized;
      syncFieldTagGroups(file);
      return true;
    }

    const annotationActions = createUploadReviewAnnotationActions({
      getActiveTable,
      getActiveSheetInfo,
      getMappingInputKey,
      sanitizeFileName,
      currentBusinessTableId,
      getReviewTarget,
      getActiveColumnIndex: () => activeColumnIndex,
      getActiveSheetIndex: () => activeSheetIndex,
      setActiveBusinessTableId,
      metadataFieldByKey,
      setMappingInput,
      getTagLabelByKey,
      markActiveColumn,
      setLowConfidenceBadge,
      loadFieldTagGroups
    });

    const {
      buildCurrentFieldPayload,
      listUnmappedFields,
      answerLocalGuideQuestion,
      applySchemaToActiveTable,
      callGuideQuestionStream,
      callFieldAnnotationStream
    } = annotationActions;

    function setLowConfidenceBadge(input, show) {
      const cell = input.closest('.mapping-cell');
      if (!cell) return;
      cell.querySelectorAll('.ai-review-badge').forEach(badge => badge.remove());
      if (!show) return;
      const badge = document.createElement('span');
      badge.className = 'ai-review-badge';
      badge.textContent = '待确认';
      input.insertAdjacentElement('afterend', badge);
    }

    function createStreamingGuideMessage(runtime = uploadReviewBotRuntime) {
      if (!runtime) return () => {};
      const msg = runtime.appendMessage('', 'bot');
      let markdown = '';
      return chunk => {
        markdown += chunk;
        msg.innerHTML = renderGuideMarkdown(markdown);
        runtime.messages.scrollTop = runtime.messages.scrollHeight;
      };
    }


    async function runAutoAlignForActiveTable({ source = 'manual', runtime = uploadReviewBotRuntime } = {}) {
      if (autoAlignRunning || !autoAlignEnabled) return null;
      const activeFile = reviewFiles[activeReviewIndex];
      const activeDocument = activeFile?.document;
      const activeTable = getActiveTable();
      const isSheet = Boolean(activeTable?.querySelector('.key-row'));
      const isDocument = Boolean(activeDocument && !isSheet);
      if (!isSheet && !isDocument) {
        runtime?.appendMessage('当前没有可供 AI 辅助对齐的表格或文档。', 'bot');
        return null;
      }

      const startReviewIndex = activeReviewIndex;
      const startSheetIndex = activeSheetIndex;
      autoAlignRunning = true;
      extractingMetadata = true;
      activeAnnotationController = new AbortController();
      showCanvasLoading(isDocument ? 'AI 文档要素提取中...' : 'AI 辅助对齐中...');
      try {
        if (isDocument) {
          runtime?.appendMessage(`正在按 Section 分段识别文档要素：${activeDocument.sections?.filter(section => section.blockIds?.length).length || 0} 个 Section...`, 'bot');
          // AI 对齐只展示进度与结果摘要，不把 Workflow 的原始 JSON/解释性流输出到聊天窗口。
          const result = await extractActiveDocumentMetadata(activeDocument, {
            signal: activeAnnotationController.signal
          });
          if (activeReviewIndex !== startReviewIndex) {
            runtime?.appendMessage('AI 文档要素提取已完成，但当前已切换文件，结果未写入当前视图。', 'bot');
            return null;
          }
          const fields = result?.fields || [];
          const filledCount = fields.filter(field => String(field.normalizedValue ?? field.value ?? '').trim()).length;
          runtime?.appendMessage(`已完成当前文档的 Section 要素提取：识别 ${filledCount} 条，待确认 ${fields.length - filledCount} 条。`, 'bot');
          return result;
        }

        const payload = buildCurrentFieldPayload(activeColumnIndex);
        runtime?.appendMessage(`正在对齐当前表格字段：共 ${payload.columns?.length || 0} 列...`, 'bot');
        // AI 对齐只展示进度与结果摘要，避免把原始 schema 流直接展示给用户。
        const schema = await callFieldAnnotationStream(payload, () => {}, { signal: activeAnnotationController.signal });
        if (!schema) throw new Error('未从工作流事件中获取到 schema');

        if (activeReviewIndex !== startReviewIndex || activeSheetIndex !== startSheetIndex) {
          runtime?.appendMessage('AI 辅助对齐已完成，但当前已切换文件或 Sheet，结果未写入当前视图。', 'bot');
          return null;
        }

        const applyResult = applySchemaToActiveTable(schema);
        const mappedCount = applyResult.appliedCount || 0;
        const reviewCount = schema.reviewFields?.length || 0;
        runtime?.appendMessage(`已完成当前表格字段归一：AI 回填 ${mappedCount} 列，待确认 ${reviewCount} 列。`, 'bot');
        return schema;
      } catch (error) {
        if (error.name === 'AbortError') {
          runtime?.appendMessage('AI 辅助对齐已取消。', 'bot');
          return null;
        }
        runtime?.appendMessage(`AI 辅助对齐失败：${error.message}`, 'bot');
        return null;
      } finally {
        autoAlignRunning = false;
        extractingMetadata = false;
        activeAnnotationController = null;
        hideCanvasLoading();
      }
    }

    function currentTemplateName() {
      const name = templateNameInput.value.trim();
      if (!name) throw new Error('请先填写模板名称');
      return name;
    }

    function buildTemplateFromActiveTable() {
      const table = getActiveTable();
      if (!table) throw new Error('当前没有可保存的表格');
      const file = reviewFiles[activeReviewIndex];
      const sheet = file?.sheets?.[activeSheetIndex];
      const keyInputs = [...table.querySelectorAll('.key-row .key-input')];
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

    function sanitizeFileName(name) {
      return name.replace(/[\\/:*?"<>|\s]+/g, '_').replace(/^_+|_+$/g, '') || '字段映射模板';
    }

    function downloadJson(data, filename) {
      downloadBlob(JSON.stringify(data, null, 2), `${sanitizeFileName(filename)}.json`, 'application/json;charset=utf-8');
    }

    function storeTemplate(template) {
      const templates = loadTemplates();
      const index = templates.findIndex(item => item.name === template.name);
      if (index >= 0) templates[index] = template;
      else templates.push(template);
      saveTemplates(templates);
    }

    function applyTemplate(template) {
      const table = getActiveTable();
      if (!table) throw new Error('当前没有可应用模板的表格');
      const currentCount = table.querySelectorAll('.key-row .key-input').length;
      const targetCount = template.columnMappings.length;
      while (table.querySelectorAll('.key-row .key-input').length < targetCount) addFieldColumn(table);
      while (table.querySelectorAll('.key-row .key-input').length > targetCount) removeFieldColumn(table, table.querySelectorAll('.key-row .key-input').length - 1);
      const inputs = [...table.querySelectorAll('.key-row .key-input')];
      template.columnMappings.forEach(mapping => {
        if (inputs[mapping.columnIndex]) setMappingInput(inputs[mapping.columnIndex], mapping.key, mapping.label || getTagLabelByKey(mapping.key));
      });
      templateMessage.textContent = `已应用模板：${template.name}`;
    }

    async function runDocumentReview(sources) {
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
      try {
        await extractAllDocumentMetadata();
      } catch (error) {
        documentExtractions.errors = [...(documentExtractions.errors || []), `文稿元数据抽取失败：${error.message}`];
        persistDocumentMetadata();
        reviewSubtitle.textContent = '文档已解析，元数据抽取待重试';
      }
    }

    /* 测试专用文档注入：不进入生产页面，只用于前端审阅链路测试。 */
    function loadTestDocument({ fileName = '测试原文.md', markdown = '' } = {}) {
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

    function handleFiles(files) {
      const sources = [...files].map(normalizeUploadSource).filter(Boolean);
      if (!sources.length) return;
      if (!reviewCanvas.classList.contains('show')) startQueue(sources);
      runDocumentReview(sources);
    }

    function setTagSearchKeyword(value) {
      tagSearchKeyword = value;
    }

    function setActiveColumnIndex(value) {
      activeColumnIndex = value;
    }

    function getActiveColumnIndex() {
      return activeColumnIndex;
    }

    function getReviewFiles() {
      return reviewFiles;
    }

    function getActiveReviewIndex() {
      return activeReviewIndex;
    }

    function setActiveReviewIndex(value) {
      activeReviewIndex = value;
    }

    function setActiveSheetIndex(value) {
      activeSheetIndex = value;
    }

    function bindReviewTableEvents(table) {
      window.uploadReviewPageApi?.bindReviewTableEvents(table);
    }

    renderTemplateSelect();
    syncGlobalNavActive();

    function renderGuideMarkdown(text = '') {
      return window.uploadReviewPageApi?.renderGuideMarkdown(text) || '';
    }

    function appendGuideMessage(text, role = '') {
      return window.uploadReviewPageApi?.appendGuideMessage(text, role);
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
      applyTemplate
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
      focusDocumentEvidence,
      focusMetadataEvidence,
      focusDocumentOutline,
      closeMetadataReview,
      toggleMetadataReview,
      getActiveBusinessTableId: () => currentBusinessTableId(),
      setActiveBusinessTableId,
      applyTagToColumn,
      // AI 辅助对齐（供 audit-bridge 从审核页触发，与机器人按钮同一实现）
      runAutoAlignForActiveTable
    };

    // 测试夹具入口只在 Vitest 环境暴露，生产构建不提供文档注入协议。
    if (import.meta.env?.MODE === 'test') {
      window.uploadReviewPageApi.loadTestDocument = loadTestDocument;
    }

    Object.assign(window.uploadReviewPageApi, createUploadReviewBotActions(window.uploadReviewPageDeps));
    Object.assign(window.uploadReviewPageApi, createUploadReviewFileActions(window.uploadReviewPageDeps));
    Object.assign(window.uploadReviewPageApi, createUploadReviewFlowActions(window.uploadReviewPageDeps));
    Object.assign(window.uploadReviewPageApi, createUploadReviewTagActions(window.uploadReviewPageDeps));
    Object.assign(window.uploadReviewPageApi, createUploadReviewTableEvents(window.uploadReviewPageDeps));
    Object.assign(window.uploadReviewPageApi, createUploadReviewTabEvents(window.uploadReviewPageDeps));
    Object.assign(window.uploadReviewPageApi, createUploadReviewTemplateActions(window.uploadReviewPageDeps));

    // 标签区依赖 uploadReviewPageApi 中的 bindTagGroupEvents / bindFieldTagEvents。
    // 必须在标签动作注册完成后再初始渲染，否则初始分组和“+”按钮没有点击事件。
    renderFieldTags();

    // 机器人页面可通过同源脚本调用 API，也可用自定义事件回传结构化元数据。
    function handleDocumentMetadataResults(event) {
      if (!event.detail || disposed) return;
      setDocumentMetadataResults(event.detail);
    }
    window.addEventListener('meridian:document-metadata-results', handleDocumentMetadataResults, {
      signal: sessionEvents.signal
    });

    return function disposeUploadReviewBootstrap() {
      if (disposed) return;
      disposed = true;
      sessionEvents.abort();
      window.clearInterval(timer);
      activeAnnotationController?.abort();
      activeAnnotationController = null;
      hideCanvasLoading();
      textSelectionPopover?.remove();
      textSelectionPopover = null;
      clearEvidenceHighlight(reviewContent);
      reviewFiles = [];
    };
}
