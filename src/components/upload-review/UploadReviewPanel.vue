<template>
  <div ref="root" class="upload-review-panel" :class="panelClasses">
    <main class="upload-stage" aria-label="文件上传引导">
      <div v-if="loadError" class="upload-load-error" role="alert">上传审阅模块加载失败：{{ loadError }}</div>
      <input class="sr-only" id="fileInput" type="file" multiple accept=".pdf,.doc,.docx,.xls,.xlsx,.csv,.txt,.jpg,.jpeg,.png" />
      <div class="upload-box" id="uploadBox" role="button" tabindex="0" aria-label="点击上传文件">
        <div class="upload-inner">
          <div class="upload-brief">
            <div>
              <div class="upload-kicker" id="uploadKicker">资料包</div>
              <h1 id="packageTitle">上传资料包</h1>
              <button
                v-if="showExampleData"
                class="example-data-link"
                type="button"
                :disabled="exampleLoading"
                :aria-busy="exampleLoading"
                @click.stop="loadExampleData"
              >
                {{ exampleLoading ? '示例数据加载中…' : '加载示例数据' }}
              </button>
              <p v-if="exampleStatus" class="example-data-status" role="status">{{ exampleStatus }}</p>
            </div>
            <!-- 静态引导文案已移除；该节点仅承载 legacy 动态写入的错误提示（如缺 target 参数） -->
            <p class="package-hint" id="packageHint"></p>
          </div>
          <div class="upload-slots" id="uploadSlots" aria-label="资料上传入口"></div>
          <div class="task-queue" id="taskQueue" aria-live="polite">
            <div class="roller-window" id="rollerWindow"><div class="roller-focus" aria-hidden="true"></div><div id="rollerTrack"></div></div>
          </div>
          <div class="upload-status">
            <div><div class="plus" aria-hidden="true"></div></div>
            <div>
              <p class="upload-main" id="uploadMain">选择资料卡或拖拽文件</p>
              <p class="upload-sub" id="uploadSub">上传任意 1 份文件后，点击「开始解析」进入审阅</p>
            </div>
            <div class="upload-status-actions">
              <button class="upload-start-btn is-disabled" id="startReviewBtn" type="button" aria-disabled="true">开始解析</button>
              <p class="file-name" id="fileName"></p>
            </div>
          </div>
        </div>
      </div>
    </main>

    <section class="review-canvas" id="reviewCanvas" aria-label="文档解析审阅画布">
      <div class="review-shell">
        <div class="review-head">
          <div class="review-head-main">
            <h2>文档解析审阅</h2>
          <p id="reviewSubtitle">上传完成后，将在此处审阅解析后的文本 / 表格内容。</p>
          </div>
          <div class="review-head-center">
            <button class="review-head-add-file" id="sideAddFile" type="button"><span class="side-add-circle" aria-hidden="true"></span><span>添加文件</span></button>
            <button class="metadata-toggle-btn" id="metadataToggleBtn" type="button" aria-expanded="false" hidden>查看元数据</button>
          </div>
          <div class="review-actions">
            <button class="primary" type="button" id="oneClickConfirmBtn">确认审阅</button>
            <button class="primary" type="button" id="confirmReviewBtn" hidden>确认无误</button>
            <button class="next-step-btn" type="button" id="nextStepBtn" title="进入分析页" aria-label="进入分析页" hidden>进入分析页 →</button>
          </div>
        </div>
        <div class="file-tabs" id="fileTabs"></div>
        <div class="review-body" id="reviewBody">
          <aside class="review-side" id="reviewSide">
            <button class="review-side-toggle" id="reviewSideToggle" type="button" aria-label="展开或收起左侧目录">目录</button>
            <div class="template-panel" id="templatePanel">
              <section class="tag-panel" id="tagPanel" aria-label="字段标签集">
                <h4>标签集</h4>
                <div class="tag-add-row tag-search-row"><input id="tagInput" placeholder="搜索标签" /></div>
                <div class="tag-group-list" id="tagGroupList"></div>
                <div class="tag-list" id="tagList"></div>
                <div class="tag-group-add-row" hidden><input id="tagGroupInput" placeholder="添加分组" /><button type="button" id="addTagGroupBtn">分组</button></div>
              </section>
              <section class="document-outline-panel" id="documentOutlinePanel" aria-label="文档目录" hidden>
                <div class="document-outline-head"><h4>文档目录</h4><span>章节 / 内容块</span></div>
                <nav class="document-outline" id="documentOutline" aria-label="文档章节和内容块"></nav>
              </section>
              <div class="sr-only"><h3 id="fileInfoTitle">字段映射模板</h3><p id="fileInfoSummary">模板按列位置保存字段映射，可快速应用到相同结构的工作表。</p><ul class="warning-list" id="warningList"></ul></div>
              <section class="template-section" hidden>
                <h4>保存模板</h4>
                <input class="template-input" id="templateNameInput" placeholder="模板名称，例如：贷款合同字段" required />
                <div class="template-buttons"><button class="primary" type="button" id="saveTemplateBtn">保存模板</button><button type="button" id="exportTemplateBtn">导出选中</button></div>
              </section>
              <section class="template-section" hidden>
                <h4>套用模板</h4>
                <select class="template-select" id="templateSelect"></select>
                <div class="template-buttons"><button class="primary" type="button" id="applyTemplateBtn">应用模板</button><button type="button" id="importTemplateBtn">导入模板</button></div>
                <input class="sr-only" id="templateFileInput" type="file" accept="application/json,.json" />
              </section>
              <p class="template-message" id="templateMessage"></p>
            </div>
          </aside>
          <article class="review-content" id="reviewContent"></article>
          <aside class="document-remark-panel" id="documentRemarkPanel" aria-label="文档批注栏" hidden></aside>
        </div>
        <div class="sheet-tabs" id="sheetTabs"></div>
      </div>
    </section>

    <div class="metadata-review-modal" id="metadataReviewModal" hidden>
      <div class="metadata-review-backdrop" aria-hidden="true"></div>
      <section
        class="metadata-review-modal-panel"
        role="dialog"
        aria-modal="true"
        aria-labelledby="metadataReviewModalTitle"
      >
        <header class="metadata-review-modal-head">
          <div>
            <h2 id="metadataReviewModalTitle">元数据</h2>
            <p>查看当前材料的完整字段提取结果</p>
          </div>
          <button
            class="metadata-review-modal-close"
            id="metadataReviewCloseBtn"
            type="button"
            aria-label="关闭元数据"
          >
            <span aria-hidden="true">×</span>
          </button>
        </header>
        <div class="metadata-review-modal-body" id="metadataReviewHost"></div>
      </section>
    </div>

    <div id="guideRoot" data-bot-key="upload-review"></div>
    <div class="v2-toast" id="v2Toast"></div>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from 'vue';
import { loadUploadReviewLegacy } from '../../legacy/upload-review-loader';
import type {
  UploadReviewAlignPayload,
  UploadReviewConfirmedPayload,
  UploadReviewRemarkPayload,
  UploadReviewTarget,
  UploadReviewDocumentSectionsPayload,
  UploadReviewDocumentText,
  UploadReviewDocumentSnapshot,
  UploadReviewFileSnapshot,
  UploadReviewRemarkSnapshot
} from '../../types/upload-review';
import '../../styles/upload-review.css';
import '../../styles/tour.css';

export type {
  UploadReviewAlignPayload,
  UploadReviewConfirmedPayload,
  UploadReviewRemarkPayload,
  UploadReviewTarget
};

interface Props {
  target: UploadReviewTarget;
  source?: string;
  scene?: string;
  mode?: 'page' | 'drawer' | 'inline';
  embedded?: boolean;
  auditBridge?: boolean;
}

const props = withDefaults(defineProps<Props>(), {
  source: '',
  scene: '',
  mode: 'inline',
  embedded: false,
  auditBridge: false
});

const emit = defineEmits<{
  ready: [];
  confirmed: [payload: UploadReviewConfirmedPayload];
  error: [error: Error];
  'remark-added': [payload: UploadReviewRemarkPayload];
  'remark-removed': [payload: { remarkId: string; quote: string }];
  'align-done': [payload: UploadReviewAlignPayload];
}>();

const root = ref<HTMLElement | null>(null);
const loadError = ref('');
const exampleLoading = ref(false);
const exampleStatus = ref('');
let legacyCleanup: (() => void) | null = null;
let loadController: AbortController | null = null;
let mounted = false;

const panelClasses = computed(() => ({
  'upload-review-panel--page': props.mode === 'page',
  'upload-review-panel--drawer': props.mode === 'drawer',
  'upload-review-panel--inline': props.mode === 'inline',
  'is-embedded': props.embedded
}));

const showExampleData = computed(() => (
  props.target === 'financing'
  && !['sheet', 'contract', 'other', 'lpr', 'report-template'].includes(props.source)
));

const financingExampleFiles = [
  { name: '01-贷款合同-融资业务台账.xlsx', path: '01-loan-contract-ledger.xlsx' },
  { name: '02-授信批复-综合授信.xlsx', path: '02-credit-facility.xlsx' },
  { name: '03-还款计划-还本付息计划.xlsx', path: '03-repayment-schedule.xlsx' },
  { name: '04-LPR利率历史.xlsx', path: '04-lpr-history.xlsx' },
  { name: '05-担保抵押资料-担保台账.xlsx', path: '05-guarantee-ledger.xlsx' },
  { name: '06-补充资料-票据与信用证台账.xlsx', path: '06-instrument-ledger.xlsx' }
] as const;

async function loadExampleData(): Promise<void> {
  if (!showExampleData.value || exampleLoading.value) return;

  const manager = window.uploadSlotManager;
  if (!manager?.setPendingSlot || !manager.assignFiles) {
    exampleStatus.value = '上传审阅模块尚未就绪，请稍后再试。';
    return;
  }

  exampleLoading.value = true;
  exampleStatus.value = '';
  try {
    const files = await Promise.all(financingExampleFiles.map(async ({ name, path }) => {
      const response = await fetch(`${import.meta.env.BASE_URL}data/financing-samples/${path}`);
      if (!response.ok) throw new Error(`${name}加载失败（${response.status}）`);
      const blob = await response.blob();
      return new File([blob], name, {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        lastModified: Date.now()
      });
    }));

    // 逐张放入对应资料卡，保持真实上传后的卡片状态；不自动解析、不自动确认，
    // 后续仍由用户点击「开始解析」、手动添加标签并完成审阅。
    files.forEach((file, index) => {
      manager.setPendingSlot?.(String(index));
      manager.assignFiles?.([file]);
    });

    // 示例入口只替代“选择本地文件”这一步，随后直接复用真实上传的解析入口。
    // Excel 由页面本地 XLSX 解析器读取，解析完成后仍停留在 Review，标签和确认全部由用户完成。
    const sources = manager.getSources?.() || [];
    const handleFiles = window.uploadReviewPageApi?.handleFiles;
    if (typeof handleFiles !== 'function' || !sources.length) {
      throw new Error('上传解析入口尚未就绪，请稍后重试');
    }
    exampleStatus.value = `已载入 ${files.length} 份示例 Excel，正在解析…`;
    handleFiles(sources);
  } catch (error) {
    exampleStatus.value = `示例数据加载失败：${errorMessage(error)}`;
  } finally {
    exampleLoading.value = false;
  }
}

function handleConfirmed(payload: UploadReviewConfirmedPayload): void {
  if (!payload || payload.target !== props.target) return;
  emit('confirmed', payload);
}

onMounted(async () => {
  mounted = true;
  await nextTick();
  const host = root.value;
  if (!host) return;
  loadController = new AbortController();
  try {
    legacyCleanup = await loadUploadReviewLegacy({
      target: props.target,
      source: props.source,
      scene: props.scene,
      embedded: props.embedded,
      drawer: props.mode === 'drawer',
      auditBridge: props.auditBridge,
      scope: host,
      signal: loadController.signal,
      onConfirmed: handleConfirmed
    });
    if (!mounted || loadController.signal.aborted) {
      legacyCleanup?.();
      legacyCleanup = null;
      return;
    }
    watchRemarkPanel();
    emit('ready');
  } catch (error) {
    if (!mounted || loadController.signal.aborted) return;
    const normalized = error instanceof Error ? error : new Error(String(error || '上传审阅模块加载失败'));
    loadError.value = normalized.message;
    emit('error', normalized);
  }
});

onBeforeUnmount(() => {
  mounted = false;
  remarkObserver?.disconnect();
  remarkObserver = null;
  loadController?.abort();
  loadController = null;
  legacyCleanup?.();
  legacyCleanup = null;
});

/* ============ Audit 宿主协议（原 audit-review-bridge 的同窗口实现） ============ */

type ReviewDocumentModel = UploadReviewDocumentSnapshot;
type ReviewFileModel = UploadReviewFileSnapshot;
type RemarkSnapshot = UploadReviewRemarkSnapshot;

function textValue(value: unknown): string {
  return value == null ? '' : String(value).trim();
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function normalizeReviewFile(value: unknown): ReviewFileModel | null {
  if (!isRecord(value)) return null;
  const document = isRecord(value.document) ? value.document as ReviewDocumentModel : undefined;
  return { fileName: textValue(value.fileName), document };
}

function activeReviewFile(): ReviewFileModel | undefined {
  const filesGetter = window.uploadReviewPageDeps?.getReviewFiles;
  const rawFiles = typeof filesGetter === 'function' ? filesGetter() : [];
  const indexGetter = window.uploadReviewPageDeps?.getActiveReviewIndex;
  const rawIndex = typeof indexGetter === 'function' ? indexGetter() : 0;
  const index = typeof rawIndex === 'number' ? rawIndex : 0;
  const files = (Array.isArray(rawFiles) ? rawFiles : [])
    .map(normalizeReviewFile)
    .filter((file): file is ReviewFileModel => Boolean(file));
  return files[index] || files[0];
}

function findBlockByText(value: unknown): HTMLElement | null {
  const container = root.value?.querySelector('#reviewContent');
  const needle = textValue(value).replace(/\s+/g, '').slice(0, 48);
  if (!container || !needle) return null;
  return Array.from(container.querySelectorAll<HTMLElement>('[data-block-id]'))
    .find(block => textValue(block.textContent).replace(/\s+/g, '').includes(needle)) || null;
}

function focusText(text: string): boolean {
  const block = findBlockByText(text);
  if (!block) return false;
  const focus = window.uploadReviewPageApi?.focusDocumentEvidence;
  if (typeof focus === 'function') {
    focus({ blockId: block.dataset.blockId, quote: text });
  } else {
    block.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }
  return true;
}

function getDocumentText(): UploadReviewDocumentText {
  const active = activeReviewFile();
  const document = active?.document;
  if (document) {
    const blockMap = new Map((document.blocks || []).map(block => [block.blockId || '', block]));
    const parts: string[] = [];
    (document.sections || []).forEach(section => {
      if (section.title) parts.push(`## ${section.title}`);
      (section.blockIds || []).forEach(blockId => {
        const blockText = blockMap.get(blockId)?.text;
        if (blockText) parts.push(blockText);
      });
    });
    const content = parts.join('\n').trim();
    if (content) return { text: content, fileName: document.fileName || active.fileName || '' };
  }
  const container = root.value?.querySelector('#reviewContent');
  return {
    text: textValue((container as HTMLElement | null)?.innerText),
    fileName: active?.fileName || document?.fileName || ''
  };
}

function getDocumentSections(): UploadReviewDocumentSectionsPayload {
  const active = activeReviewFile();
  const document = active?.document;
  if (!document?.sections?.length || !document.blocks?.length) {
    return { sections: [], documentId: '', fileName: '', ready: false };
  }
  const blockMap = new Map((document.blocks || []).map(block => [block.blockId || '', block]));
  const sections = document.sections
    .map(section => ({
      sectionId: section.sectionId || '',
      text: (section.blockIds || []).map(blockId => blockMap.get(blockId)?.text || '').join('\n').trim()
    }))
    .filter(section => section.sectionId && section.text);
  return {
    sections,
    documentId: document.documentId || '',
    fileName: document.fileName || active?.fileName || '',
    ready: sections.length > 0
  };
}

/* ---------- 批注监听：观察 #documentRemarkPanel 内容变化，diff 后转发给宿主 ---------- */
let remarkObserver: MutationObserver | null = null;
let lastRemarkSnapshot = new Map<string, RemarkSnapshot>();

function snapshotRemarks(): Map<string, RemarkSnapshot> {
  const result = new Map<string, RemarkSnapshot>();
  root.value?.querySelectorAll('#documentRemarkPanel .document-remark-card').forEach(card => {
    const el = card as HTMLElement;
    const remarkId = el.dataset.remarkId || '';
    const quoteNode = el.querySelector<HTMLElement>('.document-remark-quote');
    const quote = textValue(quoteNode?.getAttribute('title') || quoteNode?.textContent);
    const note = textValue(el.querySelector<HTMLElement>('.document-remark-note')?.textContent);
    if (!quote && !note) return;
    result.set(remarkId || `${quote}::${note}`, { remarkId, quote, note });
  });
  return result;
}

function diffRemarks(): void {
  const next = snapshotRemarks();
  next.forEach((value, key) => {
    if (!lastRemarkSnapshot.has(key)) emit('remark-added', value);
  });
  lastRemarkSnapshot.forEach((value, key) => {
    if (!next.has(key)) emit('remark-removed', { remarkId: value.remarkId, quote: value.quote });
  });
  lastRemarkSnapshot = next;
}

function watchRemarkPanel(): void {
  const panel = root.value?.querySelector('#documentRemarkPanel');
  if (!panel || remarkObserver) return;
  lastRemarkSnapshot = snapshotRemarks();
  remarkObserver = new MutationObserver(diffRemarks);
  remarkObserver.observe(panel, { childList: true, subtree: true });
}

/* ---------- AI 辅助对齐 ---------- */
function alignSummary(value: unknown): string {
  if (!isRecord(value)) return '没有可对齐的表格或文档，或对齐已取消';
  if (Array.isArray(value.fields)) {
    const filled = value.fields.filter(field => (
      isRecord(field) && textValue(field.normalizedValue ?? field.value)
    )).length;
    return `文档要素对齐完成：识别 ${filled} 条，待确认 ${value.fields.length - filled} 条`;
  }
  const columns = Array.isArray(value.columns) ? value.columns : [];
  if (value.templateType === 'field_mapping_collection' || columns.length) {
    const applied = typeof value.appliedCount === 'number' ? value.appliedCount : columns.length;
    const review = Array.isArray(value.reviewFields) ? value.reviewFields.length : 0;
    return `表格字段对齐完成：智能回填 ${applied} 列，待确认 ${review} 列`;
  }
  return '智能辅助对齐已完成';
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error || '未知错误');
}

async function runAutoAlign(): Promise<UploadReviewAlignPayload> {
  const operation = window.uploadReviewPageApi?.runAutoAlignForActiveTable;
  if (typeof operation !== 'function') {
    const result = { ok: false, summary: '审阅页未就绪，无法执行智能辅助对齐' };
    emit('align-done', result);
    return result;
  }
  try {
    const value = await operation();
    const result = { ok: true, summary: alignSummary(value) };
    emit('align-done', result);
    return result;
  } catch (error) {
    const result = { ok: false, summary: `智能辅助对齐失败：${errorMessage(error)}` };
    emit('align-done', result);
    return result;
  }
}

defineExpose({
  getApi: () => window.uploadReviewPageApi || null,
  loadFiles: (files: File[]) => window.uploadReviewPageApi?.handleFiles?.(files),
  loadExampleData,
  focusText,
  removeRemark: (remarkId: string) => window.uploadReviewPageApi?.removeDocumentRemark?.(remarkId),
  getDocumentText,
  getDocumentSections,
  runAutoAlign
});
</script>

<style scoped>
.upload-review-panel {
  min-width: 0;
  min-height: 0;
  height: 100%;
  background: var(--paper, #f7f5f0);
}
.upload-review-panel--drawer {
  overflow: auto;
}
.upload-review-panel--drawer :deep(.upload-stage) {
  min-height: auto;
  margin-left: 0;
  padding: 14px 18px 26px;
}
.upload-review-panel--drawer :deep(.upload-box) {
  width: 100%;
  max-width: none;
  min-height: 430px;
}
.upload-review-panel--drawer :deep(.review-canvas) {
  margin-left: 0;
  padding: 0 18px 40px;
}
.upload-review-panel--drawer :deep(.review-canvas.show) {
  padding-bottom: 40px;
}
.upload-review-panel--drawer :deep(.review-shell) {
  max-width: none;
}
.upload-review-panel--drawer :deep(#guideRoot) {
  display: none !important;
}
.upload-review-panel--inline :deep(.upload-stage) {
  margin-left: 0;
}
.example-data-link {
  display: block;
  margin-top: 10px;
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--gold, #ff8503);
  font-size: 11px;
  line-height: 1.5;
  cursor: pointer;
}
.example-data-link:hover:not(:disabled) {
  text-decoration: underline;
  text-underline-offset: 3px;
}
.example-data-link:disabled {
  opacity: .55;
  cursor: wait;
}
.example-data-status {
  margin: 5px 0 0;
  color: var(--ink-mute, #707684);
  font-size: 10px;
  line-height: 1.5;
}
.upload-load-error {
  position: fixed;
  z-index: 20;
  top: 16px;
  left: 50%;
  transform: translateX(-50%);
  max-width: min(680px, calc(100vw - 32px));
  padding: 12px 16px;
  border: 1px solid #f24b44;
  background: #fff4f3;
  color: #a52822;
  box-shadow: 0 10px 28px rgba(42, 36, 28, 0.14);
}
</style>
