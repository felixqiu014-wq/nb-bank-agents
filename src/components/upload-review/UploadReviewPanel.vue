<template>
  <div ref="root" class="upload-review-panel" :class="panelClasses">
    <!-- embedded 模式不显示 legacy 顶栏，但 bootstrap 仍需要这些状态节点；保留隐藏桥接，避免解析流程因 null 中断。 -->
    <div v-if="contentMode" class="sr-only" aria-hidden="true">
      <p id="reviewSubtitle">上传完成后，将在此处审阅解析内容。</p>
      <button id="confirmReviewBtn" type="button" hidden>确认无误</button>
      <button id="nextStepBtn" type="button" hidden>进入分析页</button>
    </div>
    <main class="upload-stage" aria-label="文件上传引导">
      <div v-if="loadError" class="upload-load-error" role="alert">上传审阅模块加载失败：{{ loadError }}</div>
      <input class="sr-only" id="fileInput" type="file" multiple accept=".pdf,.doc,.docx,.xls,.xlsx,.csv,.txt,.jpg,.jpeg,.png" />
      <div class="upload-box" id="uploadBox" role="button" tabindex="0" aria-label="点击上传文件">
        <div class="upload-inner">
          <div class="upload-brief">
            <div>
              <div class="upload-kicker" id="uploadKicker">Document Package</div>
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
              <p class="upload-sub" id="uploadSub">上传任意 1 份文件后，点击「开始解析」进入 Review</p>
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
        <!-- 审阅顶部操作栏：page/drawer（full chrome）渲染；content 模式不渲染，由场景级顶栏
             （ScopeRails / 抽屉外壳）承担唯一顶栏（R2 审阅架构重构，不出现第二套顶栏）。
             content 模式下 legacy 对 #sideAddFile/#confirmReviewBtn/#nextStepBtn 的引用均为可选/宽容
             （controller listen(null) 跳过、nextStepBtn?.dataset 可选链），无需任何隐藏挂载区。 -->
        <div v-if="!contentMode" class="review-head">
          <div class="review-head-main">
            <h2>文档解析审阅</h2>
            <p id="reviewSubtitle">上传完成后，将在此处审阅解析后的 Markdown / 表格内容。</p>
          </div>
          <div class="review-head-center">
            <button class="review-head-add-file" id="sideAddFile" type="button"><span class="side-add-circle" aria-hidden="true"></span><span>添加文件</span></button>
          </div>
          <div class="review-actions">
            <button class="primary" type="button" id="oneClickConfirmBtn">确认审阅</button>
            <button class="primary" type="button" id="confirmReviewBtn" hidden>确认无误</button>
            <button class="next-step-btn" type="button" id="nextStepBtn" title="进入分析页" aria-label="进入分析页" hidden>进入分析页 →</button>
          </div>
        </div>
        <!-- DirectoryBar 顶部栏：卡片包维度（◀上一包|第x/n包|下一包▶）+ 顶部操作区（添加文件/撤回/确认审阅）。
             content 模式不渲染（场景级包导航收敛给场景页）。 -->
        <DirectoryBar
          v-if="!contentMode && directoryVisible"
          :files="dirFiles"
          :index="dirIndex"
          :packages="dirPackages"
          :package-index="dirPackageIndex"
          :add="dirAdd"
          :progress="dirProgress"
          :keyframes="dirKeyframes"
          :active-keyframe="activeKeyframe"
          :metadata="{ label: '元数据' }"
          :metadata-active="metadataOpen"
          :confirm="dirConfirm"
          :confirmed="confirmed"
          :undo="dirUndo"
          :sticky="directorySticky"
          @prev="switchFile(-1)"
          @next="switchFile(1)"
          @package-prev="switchPackage(-1)"
          @package-next="switchPackage(1)"
          @add-file="onAddFile"
          @close="closeFile"
          @keyframe-click="onKeyframeClick"
          @metadata-click="metadataOpen = !metadataOpen"
          @confirm="onConfirmAction"
          @undo="handleRestore"
        ></DirectoryBar>
        <!-- 包内文件页签：紧贴顶部栏下方（和以前一样，点文件名切换当前包内文件） -->
        <!-- 包内文件导航：full chrome 模式由 legacy renderTabs 渲染（#fileTabs，按当前 slot 组内展示）；
             content 模式由 R2 统一契约 ReviewFileNav 接管——显示当前 package 全部文件（含多 slot，不丢文件），
             #fileTabs 保留节点（legacy renderTabs DOM 契约）但视觉隐藏避免重复。 -->
        <ReviewFileNav
          v-if="contentMode && reviewFeatures.showFileNav && reviewContext"
          :files="reviewContext.package.files"
          :active-file-id="activeFileId"
          :mode="resolvedMode"
          :features="reviewFeatures"
          @select="onFileNavSelect"
        />
        <div v-show="!contentMode" class="file-tabs" id="fileTabs" aria-label="包内文件页签"></div>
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
                <div class="document-outline-head"><h4>文档目录</h4><span>Section / Block</span></div>
                <nav class="document-outline" id="documentOutline" aria-label="文档章节和内容块"></nav>
              </section>
              <div class="sr-only"><h3 id="fileInfoTitle">字段映射模板</h3><p id="fileInfoSummary">模板按列位置保存字段映射，可快速应用到相同结构的 Sheet。</p><ul class="warning-list" id="warningList"></ul></div>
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

    <!-- 当前文件元数据总览：只展示当前文件可定位的 Field / Document / Image 来源，避免全包扁平汇总。 -->
    <div
      v-if="metadataOpen && reviewFeatures.showMetadata !== false"
      class="unified-metadata-overlay"
      role="dialog"
      aria-modal="true"
      aria-label="当前文件元数据总览"
      @click.self="metadataOpen = false"
    >
      <div class="unified-metadata-panel metadata-overview-panel">
        <div class="unified-metadata-head">
          <div class="unified-metadata-title">
            <span class="metadata-overview-eyebrow">CURRENT FILE · METADATA</span>
            <h3>当前文件元数据总览</h3>
            <p class="unified-metadata-context">{{ metadataContext }}</p>
          </div>
          <span class="unified-metadata-summary" role="status">{{ metadataSummary }}</span>
          <button type="button" class="unified-metadata-close" aria-label="关闭元数据视图" @click="metadataOpen = false">×</button>
        </div>
        <div class="metadata-overview-content">
          <button
            type="button"
            class="metadata-file-summary-card"
            :aria-expanded="metadataExpanded ? 'true' : 'false'"
            @click="metadataExpanded = !metadataExpanded"
          >
            <span class="metadata-file-summary-icon" aria-hidden="true">⌁</span>
            <span class="metadata-file-summary-main">
              <strong>{{ metadataFileName || '当前文件' }}</strong>
              <small>{{ metadataFileIdentity || '来源标识暂缺' }}</small>
              <span class="metadata-file-summary-stats">
                <b>{{ metadataFields.length }}</b> 个字段
                <b>{{ metadataDocumentSections.length }}</b> 个 Section
                <b>{{ metadataImageItems.length }}</b> 张图片
              </span>
            </span>
            <span class="metadata-file-summary-action">{{ metadataExpanded ? '收起明细' : '展开明细' }} <i>{{ metadataExpanded ? '⌃' : '⌄' }}</i></span>
          </button>

          <div v-if="metadataExpanded" class="metadata-detail-groups">
            <section v-for="group in metadataDetailGroups" :key="group.key" class="metadata-detail-group">
              <div class="metadata-detail-group-head">
                <div><span class="metadata-detail-kind">{{ group.kind }}</span><h4>{{ group.label }}</h4></div>
                <span>{{ group.items.length }} 项</span>
              </div>
              <div class="metadata-detail-list">
                <template v-for="item in group.items" :key="item.id">
                  <div v-if="item.type === 'field'" class="metadata-detail-row metadata-detail-field" :class="metadataStatusClass(item.field)">
                    <span class="metadata-detail-mark">F</span>
                    <span class="metadata-detail-label">{{ item.field.label || item.field.key || '未命名字段' }}</span>
                    <div
                      class="metadata-detail-value metadata-value-cell"
                      contenteditable="true"
                      spellcheck="false"
                      :data-metadata-value="item.index"
                      :data-placeholder="metadataValue(item.field) ? '' : '等待提取'"
                      @blur="onMetadataBarBlur"
                    >{{ metadataValue(item.field) }}</div>
                    <button v-if="item.evidence" type="button" class="metadata-source-jump" @click="focusMetadataField(item.field, item.index, item.evidenceIndex)">来源 {{ item.evidence.fileName || item.evidence.imageRef || item.evidence.imageId || '原文' }}</button>
                    <span class="metadata-status" :class="metadataStatusClass(item.field)">{{ metadataStatusText(item.field) }}</span>
                  </div>
                  <div v-else-if="item.type === 'section'" class="metadata-detail-row metadata-detail-section">
                    <span class="metadata-detail-mark">D</span>
                    <span class="metadata-detail-label">{{ item.section.title || '未命名 Section' }}</span>
                    <span class="metadata-detail-value">{{ item.section.sectionId || 'Section 标识暂缺' }}</span>
                    <span class="metadata-detail-source">Document Section</span>
                  </div>
                  <div v-else class="metadata-detail-row metadata-detail-image">
                    <span class="metadata-detail-mark">I</span>
                    <img v-if="item.image.url" :src="item.image.url" :alt="item.image.filename || item.image.imageId || '图片来源'" />
                    <span class="metadata-detail-label">{{ item.image.filename || item.image.imageId || '图片来源' }}</span>
                    <span class="metadata-detail-value">{{ item.image.imageId || 'imageId 暂缺' }}</span>
                    <span class="metadata-detail-source">Image / 发票</span>
                  </div>
                </template>
              </div>
            </section>
            <div v-if="!metadataDetailGroups.length" class="unified-metadata-empty">当前文件暂无可展开的元数据明细。</div>
          </div>
        </div>
      </div>
    </div>

    <div id="guideRoot" data-bot-key="upload-review"></div>
    <div class="v2-toast" id="v2Toast"></div>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from 'vue';
import { loadUploadReviewLegacy } from '../../legacy/upload-review-loader.js';
import DirectoryBar, {
  type DirectoryConfirm,
  type DirectoryFile,
  type DirectoryKeyframe,
  type DirectoryPackage
} from '../scope-rails/DirectoryBar.vue';
import ReviewFileNav from '../review/ReviewFileNav.vue';
import type {
  MetadataExtractionField,
  MetadataExtractionResult,
  ReviewContext,
  ReviewFeatures,
  ReviewMode,
  UploadReviewSourceInput
} from '../../types/upload-review';
import {
  buildDirectoryFiles,
  buildDirectoryKeyframes,
  buildDirectoryPackages,
  computeReviewProgress,
  defaultReviewFeatures,
  findActiveKeyframeId,
  normalizeReviewMode,
  packageIndexForFile,
  packageStartIndex,
  scanStashKeys
} from '../../pages/upload-review/upload-review-directory-bridge';
import { filterToReviewPackageFiles } from '../../pages/upload-review/upload-review-package-filter';
import { syncMetadataValueFromCell } from '../../pages/upload-review/upload-review-text-canvas';
import { clampIndex } from '../../pages/upload-review/upload-review-state';
import { contentTypeOf } from '../../utils/file';
import {
  uploadReviewSamples,
  sampleParsedFileName,
  type UploadReviewSampleConfig,
  type UploadReviewSampleSlot,
  type UploadReviewHeaderKeys,
  type UploadReviewTableHeaders
} from '../../config/upload-review-samples';
import '../../styles/upload-review.css';
import '../../styles/tour.css';

export type UploadReviewTarget = 'forecast' | 'financing' | 'analysis' | 'audit' | 'reimburse' | 'bill' | 'unknown';

export interface UploadReviewConfirmedPayload {
  target: string;
  source: string;
  auxiliary: boolean;
  data: unknown;
}

export interface UploadReviewRemarkPayload {
  remarkId: string;
  quote: string;
  note: string;
}

export interface UploadReviewAlignPayload {
  ok: boolean;
  summary: string;
}

interface Props {
  target: UploadReviewTarget;
  source?: string;
  scene?: string;
  /** R0 审阅模式（'inline' 为 embedded 的 legacy 别名；normalizeReviewMode 归一）。 */
  mode?: ReviewMode | 'inline';
  /** 内嵌标志（legacy 兼容；content 布局等价 mode='embedded'）。 */
  embedded?: boolean;
  auditBridge?: boolean;
  /** chrome 模式：full=完整页面外壳 / content=仅内容（场景内嵌，不渲染页面级顶栏）。 */
  chrome?: 'full' | 'content';
  /** R0 能力局部覆盖（未提供字段取 mode 默认预设，见 defaultReviewFeatures）。 */
  features?: Partial<ReviewFeatures>;
  /** R0 当前审阅上下文（场景宿主注入当前 ReviewPackage 与能力；content 模式作为数据边界）。 */
  reviewContext?: ReviewContext | null;
}

const props = withDefaults(defineProps<Props>(), {
  source: '',
  scene: '',
  mode: 'inline',
  embedded: false,
  auditBridge: false,
  chrome: 'full',
  features: undefined,
  reviewContext: null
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
let legacyCleanup: (() => void) | null = null;
let loadController: AbortController | null = null;
let mounted = false;

const exampleLoading = ref(false);
const exampleStatus = ref('');
// 示例数据入口：除 financing 的部分资料源（sheet/contract/other/lpr/report-template）外，
// 其余 target 只要配置表中有条目即提供「加载示例数据」按钮（与收口前行为一致）。
const showExampleData = computed(() => {
  if (!uploadReviewSamples[props.target]) return false;
  if (props.target === 'financing') return !['contract', 'other', 'lpr', 'report-template'].includes(props.source);
  return true;
});
// 示例数据配置（槽位 / 列头映射 / 表头）已收拢到 src/config/upload-review-samples.ts，此处不再重复定义。

/** 预置默认映射草稿：仅在没有历史草稿时写入，不能覆盖用户确认过的映射或学习经验。 */
function writeDefaultMappingDrafts(
  sources: unknown[],
  slots: UploadReviewSampleSlot[],
  headerKeysConfig: UploadReviewHeaderKeys,
  tableHeadersConfig: UploadReviewTableHeaders
): void {
  const prefix = `bon_mapping_draft_v2_${props.target}::`;
  for (const source of sources) {
    const file = (source as { file?: File }).file;
    if (!file) continue;
    const fileKey = file.name;
    const slot = slots.find(item => item.files.includes(fileKey));
    if (!slot) continue;
    const tableId = slot.tableId;
    const sourceSheet = String((source as { sheetName?: unknown }).sheetName || slot.sheet || '');
    // xlsx 的 sources 在拆 sheet 前没有 sheetName：为配置中每个真实 sheet 预置独立草稿，
    // 避免把客户申请单两个 sheet 的字段列头拼成一张虚构表。
    const configuredSheets = Object.keys(headerKeysConfig)
      .filter(key => key.startsWith(`${fileKey}::`))
      .map(key => key.slice(fileKey.length + 2));
    const sheetNames = sourceSheet ? [sourceSheet] : configuredSheets.length ? configuredSheets : [''];
    sheetNames.forEach(sheetName => {
      const sheetKey = sheetName ? `${fileKey}::${sheetName}` : fileKey;
      const headerMap = headerKeysConfig[sheetKey] || headerKeysConfig[fileKey] || {};
      const headers = tableHeadersConfig[sheetKey] || tableHeadersConfig[fileKey] || Object.keys(headerMap);
      const mappings = headers.map((sourceHeader, columnIndex) => ({
        columnIndex,
        key: headerMap[sourceHeader] || `field_${columnIndex + 1}`,
        label: sourceHeader
      }));
      // 草稿键使用 legacy 的拆 sheet 文件名，恢复时可精准命中对应 Section。
      // 示例配置只能作为默认值，已有草稿（尤其是用户确认后的结果）必须保留。
      const draftStorageKey = `${prefix}${tableId}::${sampleParsedFileName(fileKey, sheetName)}::${sheetName}`;
      if (!localStorage.getItem(draftStorageKey)) {
        localStorage.setItem(
          draftStorageKey,
          JSON.stringify({ tableId, sheetName, savedAt: Date.now(), mappings, origin: 'manual' })
        );
      }
    });
  }
}

/** 资金预测示例：按 sheet 文件名写入默认草稿，不覆盖历史确认结果，也不写学习词典。 */
function writeForecastMappingDrafts(sources: unknown[], config: UploadReviewSampleConfig): void {
  const mappingDraftPrefix = 'bon_mapping_draft_v2_forecast::';
  const headerKeys = config.headerKeys || {};
  const tableHeaders = config.tableHeaders || {};
  for (const source of sources) {
    const record = source as { file?: File; sheetName?: string; tableId?: unknown };
    const file = record.file;
    if (!file) continue;
    const sheetName = record.sheetName || '';
    const fileKey = file.name;
    const headerMap = headerKeys[fileKey] || {};
    const headers = tableHeaders[fileKey] || Object.keys(headerMap);
    // 从槽归属推断 tableId：`find slot containing this file`
    const slot = (config.slots || []).find(item => item.files.includes(fileKey));
    const tableId = slot?.tableId || String(record.tableId || 'cashflowEvent');
    const base = fileKey.replace(/\.xlsx$/, '');
    const mappedFileName = `${base}---${sheetName}.csv`;
    const key = `${mappingDraftPrefix}${tableId}::${mappedFileName}::`;
    const mappings = headers.map((sourceHeader, columnIndex) => ({
      columnIndex,
      key: headerMap[sourceHeader] || `field_${columnIndex + 1}`,
      label: sourceHeader
    }));
    // 示例配置只能作为默认值，已有草稿必须保留；学习词典只允许在用户最终确认时更新。
    if (!localStorage.getItem(`${key}${sheetName}`)) {
      localStorage.setItem(
        `${key}${sheetName}`,
        JSON.stringify({ tableId, sheetName, savedAt: Date.now(), mappings, origin: 'manual' })
      );
    }
  }
}



/** 等待 legacy 上传解析链路就绪（uploadSlotManager + uploadReviewPageApi）。
 * 竞态根因：Vue 渲染出「加载示例数据」按钮时，动态导入的 legacy 增强（uploadSlotManager）
 * 与页面 API（uploadReviewPageApi）可能尚未挂载；直接点击会让 assignFiles / handleFiles
 * 被 optional chaining 静默跳过（首次点击无效，第二次点击才成功）。
 */
async function waitForExampleChainReady(timeoutMs = 8000): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const manager = window.uploadSlotManager as { getSources?: () => unknown[] } | undefined;
    const api = window.uploadReviewPageApi as { handleFiles?: (sources: unknown[]) => unknown } | undefined;
    if (manager?.getSources && api?.handleFiles) return true;
    await new Promise(resolve => window.setTimeout(resolve, 200));
  }
  return false;
}

async function loadExampleData(): Promise<void> {
  if (exampleLoading.value) return;
  exampleLoading.value = true;
  try {
    // 等待 legacy 链路就绪后再 assign / 触发解析，避免首次点击竞态。
    if (!(await waitForExampleChainReady())) {
      throw new Error('示例数据加载链路尚未就绪，请稍后重试');
    }
    const slotManager = window.uploadSlotManager;
    if (!slotManager) throw new Error('示例数据加载链路尚未就绪，请稍后重试');
    const config = uploadReviewSamples[props.target] ?? uploadReviewSamples.forecast;
    if (!config) throw new Error(`当前场景（${props.target}）没有示例数据配置`);
    // 主干统一遍历配置加载示例文件：槽位顺序 / 文件路径 / MIME / 是否整槽一次 assign 均由配置表决定。
    const basePath = config.basePath.replace('{scene}', props.scene || 'open');
    const slots = config.slotsByScene
      ? (config.slotsByScene[props.scene || 'open'] ?? config.slotsByScene.open)
      : (config.slots || []);
    for (let slotIndex = 0; slotIndex < slots.length; slotIndex++) {
      const slot = slots[slotIndex];
      const files: File[] = [];
      for (const name of slot.files) {
        const response = await fetch(`${import.meta.env.BASE_URL}${basePath}${encodeURIComponent(name)}`);
        if (!response.ok) throw new Error(`${name}加载失败（${response.status}）`);
        files.push(new File([await response.blob()], name, { type: contentTypeOf(name) }));
      }
      slotManager.setPendingSlot?.(String(slotIndex));
      if (config.assignAllAtOnce) {
        // 资金预测补充说明槽：同一槽多张表一次 assign
        slotManager.assignFiles?.(files);
      } else {
        for (const file of files) slotManager.assignFiles?.([file]);
      }
    }
    const sources = slotManager.getSources?.() || [];
    if (!sources.length) throw new Error('示例资料未成功载入资料卡');
    // 预置默认映射草稿：forecast 走独立草稿命名空间（文件名 → sheetName 双键）；
    // bill / analysis / reimburse 走统一列头映射写入（与收口前行为一致）。
    if (props.target === 'forecast') {
      writeForecastMappingDrafts(sources, config);
    } else if (config.writeDraft && config.slots) {
      writeDefaultMappingDrafts(sources, config.slots, config.headerKeys || {}, config.tableHeaders || {});
    }
    exampleStatus.value = `已载入 ${sources.length} 份客户原始资料，正在解析…`;
    window.uploadReviewPageApi?.handleFiles?.(sources);
  } catch (error) {
    exampleStatus.value = `示例数据加载失败：${error instanceof Error ? error.message : String(error)}`;
  } finally { exampleLoading.value = false; }
}

const panelClasses = computed(() => ({
  'upload-review-panel--page': resolvedMode.value === 'page',
  'upload-review-panel--drawer': resolvedMode.value === 'drawer',
  // inline/embedded 共用无左侧栏的窄布局（upload-stage margin-left: 0）。
  'upload-review-panel--inline': props.mode === 'inline' || resolvedMode.value === 'embedded',
  'is-embedded': contentMode.value
}));

/* ============ R2 审阅架构重构：mode/chrome/features/reviewContext 契约 ============
 * 依据 docs/审阅架构重构计划.md R2（UploadReviewPanel 去页面化）：
 * - content 模式（mode='embedded'/'inline' 或 chrome='content'）不渲染 Review 自己的页面级
 *   review-head 与 DirectoryBar/场景级包导航，只保留当前资料包内的 Review 内容；
 * - reviewContext.package 是数据边界（场景宿主注入），不再从全局 reviewFiles 推断整个场景的全部包；
 * - features 由 mode 默认预设 + 局部覆盖（reviewContext.features 优先）合并。
 */

/** 归一化后的 R0 审阅模式。 */
const resolvedMode = computed<ReviewMode>(() => normalizeReviewMode(props.mode));

/** content 模式：仅内容，不渲染 Review 自身页面级顶栏（review-head / DirectoryBar / 场景级包导航）。 */
const contentMode = computed<boolean>(() =>
  props.chrome === 'content' || resolvedMode.value === 'embedded'
);

/** 合并后的能力配置：mode 默认预设 → props.features → reviewContext.features（后者优先）。 */
const reviewFeatures = computed<ReviewFeatures>(() => ({
  ...defaultReviewFeatures(resolvedMode.value),
  ...(props.features || {}),
  ...(props.reviewContext?.features || {})
}));

/**
 * R2 content 模式数据边界：只把当前包（reviewContext.package.files）内的文件交给 legacy，
 * 包外文件不进入解析/审阅/页签链路；full chrome 模式（page/drawer）不过滤（数据由宿主全量提供）。
 * 匹配核心在 upload-review-package-filter（名字 / uploadId / sourceKey / 同 slot 真实内容 URL 判定），
 * 真实上传方案不因文件名归一差异被误杀（不能只按名字过滤）。
 */
function filterToReviewPackage(input: File[] | UploadReviewSourceInput[]): File[] | UploadReviewSourceInput[] {
  if (!contentMode.value || !props.reviewContext?.package?.files?.length) return input;
  return filterToReviewPackageFiles<File | UploadReviewSourceInput>(input, props.reviewContext.package.files) as File[] | UploadReviewSourceInput[];
}

/* ============ DirectoryBar 接入（规格 §1.4，R1-R4） ============
 * 数据源：legacy bootstrap 暴露的 window.uploadReviewPageDeps / uploadReviewPageApi。
 * 同步策略：审阅态下 500ms 轮询 + 滚动 rAF 节流（与 waitForExampleChainReady 同源的轻量轮询，
 * 不侵入 legacy 渲染链；文件切换/确认等动作仍走 uploadReviewPageDeps 既有入口）。
 */

/** DirectoryBar 接入所需的 deps 子集（bootstrap 实际挂载在 deps 顶层；类型契约缺省，局部断言）。 */
interface DirectoryBarDeps {
  getReviewFiles?: () => unknown[];
  getActiveReviewIndex?: () => number;
  setActiveReviewIndex?: (value: number) => void;
  setActiveSheetIndex?: (value: number) => void;
  saveMappingDraft?: () => unknown;
  renderTabs?: () => unknown;
  renderActiveFile?: () => unknown;
}

function directoryDeps(): DirectoryBarDeps | undefined {
  return window.uploadReviewPageDeps as DirectoryBarDeps | undefined;
}

const dirFiles = ref<DirectoryFile[]>([]);
const dirIndex = ref(0);
const dirPackages = ref<DirectoryPackage[]>([]);
const dirPackageIndex = ref(0);
const dirProgress = ref(0);
const dirKeyframes = ref<DirectoryKeyframe[]>([]);
const activeKeyframe = ref('');
const confirmed = ref(false);
const restoreVisible = ref(false);
const directoryVisible = ref(false);
const directorySticky = ref(false);
// 统一元数据视图：按当前文件归属组织 Field / Document Section / Image 明细。
const metadataOpen = ref(false);
const metadataFields = ref<MetadataExtractionField[]>([]);
const metadataSummary = ref('');
const metadataExpanded = ref(false);
const activeMetadataFile = ref<Record<string, unknown>>({});

interface MetadataSectionItem {
  sectionId?: string;
  title?: string;
  [key: string]: unknown;
}
interface MetadataImageItem {
  imageId?: string;
  imageRef?: string;
  filename?: string;
  url?: string;
  [key: string]: unknown;
}
interface MetadataDetailFieldItem {
  type: 'field';
  id: string;
  index: number;
  field: MetadataExtractionField;
  evidence: MetadataExtractionField['evidence'][number] | null;
  evidenceIndex: number;
}
interface MetadataDetailSectionItem { type: 'section'; id: string; section: MetadataSectionItem }
interface MetadataDetailImageItem { type: 'image'; id: string; image: MetadataImageItem }
type MetadataDetailItem = MetadataDetailFieldItem | MetadataDetailSectionItem | MetadataDetailImageItem;
interface MetadataDetailGroup { key: string; kind: string; label: string; items: MetadataDetailItem[] }

function recordValue(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
}
function metadataFileSource(file: unknown): Record<string, unknown> {
  const source = recordValue(file);
  const document = recordValue(source.document);
  return {
    ...source,
    document,
    fileName: textValue(source.fileName || source.name || document.fileName),
    documentId: textValue(source.documentId || document.documentId),
    fileId: textValue(source.fileId || document.fileId),
    sourceKey: textValue(source.sourceKey || document.sourceKey)
  };
}
function metadataFileIdentityFor(file: Record<string, unknown>): string {
  return textValue(file.documentId || file.fileId || file.sourceKey || file.fileName);
}
function setActiveMetadataFile(file: unknown): void {
  const next = metadataFileSource(file);
  const before = metadataFileIdentityFor(activeMetadataFile.value);
  const after = metadataFileIdentityFor(next);
  if (before !== after) metadataExpanded.value = false;
  activeMetadataFile.value = next;
}
function metadataEvidenceMatchesCurrent(evidence: MetadataExtractionField['evidence'][number]): boolean {
  const current = activeMetadataFile.value;
  const evidenceRecord = recordValue(evidence);
  const currentFileName = textValue(current.fileName);
  const evidenceFileName = textValue(evidenceRecord.fileName);
  const currentIds = [current.documentId, current.fileId, current.sourceKey].filter(Boolean).map(String);
  const evidenceIds = [evidenceRecord.documentId, evidenceRecord.fileId, evidenceRecord.sourceKey].filter(Boolean).map(String);
  if (currentIds.some(id => evidenceIds.includes(id))) return true;
  if (currentFileName && evidenceFileName && (evidenceFileName === currentFileName || evidenceFileName.endsWith(`/${currentFileName}`))) return true;
  const imageRef = textValue(evidenceRecord.imageRef || evidenceRecord.imageId);
  const currentImageIds = Array.isArray(current.imageMarkers)
    ? current.imageMarkers.map(item => textValue(recordValue(item).imageId)).filter(Boolean)
    : [];
  return Boolean(imageRef && currentImageIds.includes(imageRef));
}
function metadataRecordList(extraction: Partial<MetadataExtractionResult>): Record<string, unknown>[] {
  const raw = recordValue((extraction as Record<string, unknown>).records);
  if (Array.isArray((extraction as Record<string, unknown>).records)) {
    return ((extraction as Record<string, unknown>).records as unknown[]).map(recordValue);
  }
  return Array.isArray(raw.records) ? raw.records.map(recordValue) : [];
}
function recordBelongsToCurrentFile(record: Record<string, unknown>): boolean {
  const source = recordValue(record.source);
  const current = activeMetadataFile.value;
  const ids = [current.documentId, current.fileId, current.sourceKey].filter(Boolean).map(String);
  const sourceIds = [source.documentId, source.fileId, source.sourceKey].filter(Boolean).map(String);
  if (ids.some(id => sourceIds.includes(id))) return true;
  const currentName = textValue(current.fileName);
  const sourceName = textValue(source.fileName || source.filename);
  if (currentName && sourceName && (sourceName === currentName || sourceName.endsWith(`/${currentName}`))) return true;
  const imageId = textValue(source.imageId || source.imageRef);
  const markerIds = Array.isArray(current.imageMarkers)
    ? current.imageMarkers.map(item => textValue(recordValue(item).imageId)).filter(Boolean)
    : [];
  return Boolean(imageId && markerIds.includes(imageId));
}
function fieldFromRecord(record: Record<string, unknown>, rawField: unknown, index: number): MetadataExtractionField {
  const field = recordValue(rawField);
  const values = Array.isArray(field.values)
    ? field.values.map(item => textValue(recordValue(item).value || item)).filter(Boolean)
    : field.value == null ? [] : [textValue(field.value)].filter(Boolean);
  const source = recordValue(record.source);
  const evidence = Array.isArray(field.evidence)
    ? field.evidence.map(recordValue)
    : [{ ...source, recordId: textValue(record.recordId) }];
  return {
    fieldId: textValue(field.fieldId) || `${textValue(record.recordId) || 'record'}::${index + 1}`,
    key: textValue(field.key),
    label: textValue(field.label || field.key) || '未命名字段',
    value: values.join('；'),
    normalizedValue: values.join('；'),
    valueType: 'string',
    unit: '', requirement: '', note: '',
    confidence: typeof field.confidence === 'number' ? field.confidence : null,
    status: field.requiresReview === true ? 'needs_review' : 'auto',
    manuallyRevised: false,
    evidence,
    values,
    metadataRecordId: textValue(record.recordId),
    metadataRecordType: textValue(record.recordType),
    metadataRecordSource: source
  } as MetadataExtractionField;
}
function fieldsFromRecords(extraction: Partial<MetadataExtractionResult>): MetadataExtractionField[] {
  return metadataRecordList(extraction)
    .filter(recordBelongsToCurrentFile)
    .flatMap(record => (Array.isArray(record.fields) ? record.fields : [])
      .map((field, index) => fieldFromRecord(record, field, index)));
}
function fieldsForCurrentFile(extraction: Partial<MetadataExtractionResult>): MetadataExtractionField[] {
  const records = fieldsFromRecords(extraction);
  if (records.length) return records;
  const fields = Array.isArray(extraction.fields) ? extraction.fields : [];
  const allFiles = (directoryDeps()?.getReviewFiles?.() as unknown[] | undefined) || [];
  if (allFiles.length <= 1) return fields;
  return fields.filter(field => field.evidence?.some(metadataEvidenceMatchesCurrent));
}
function metadataSummaryFor(fields: MetadataExtractionField[], extraction: Partial<MetadataExtractionResult>): string {
  const done = fields.filter(field => String(field.normalizedValue ?? field.value ?? '').trim()).length;
  const pending = fields.filter(field => field.status === 'needs_review').length;
  const parts = [`${done}/${fields.length} 已填`];
  if (pending) parts.push(`${pending} 待确认`);
  const sections = metadataDocumentSections.value.length;
  const images = metadataImageItems.value.length;
  if (sections) parts.push(`${sections} Section`);
  if (images) parts.push(`${images} 图片`);
  return parts.join(' · ') || String(extraction.filledFieldCount ?? '0/0 已填');
}
const metadataFileName = computed(() => textValue(activeMetadataFile.value.fileName) || '当前文件');
const metadataFileIdentity = computed(() => metadataFileIdentityFor(activeMetadataFile.value));
const metadataDocumentSections = computed<MetadataSectionItem[]>(() => {
  const document = recordValue(activeMetadataFile.value.document);
  const sections = Array.isArray(document.sections) ? document.sections : [];
  return sections.map(recordValue);
});
const metadataImageItems = computed<MetadataImageItem[]>(() => {
  const source = activeMetadataFile.value;
  const document = recordValue(source.document);
  const values = Array.isArray(document.imageMarkers) ? document.imageMarkers : Array.isArray(source.imageMarkers) ? source.imageMarkers : [];
  return values.map(recordValue);
});
const metadataDetailGroups = computed<MetadataDetailGroup[]>(() => {
  const groups = new Map<string, MetadataDetailGroup>();
  metadataFields.value.forEach((field, index) => {
    const evidences = (field.evidence || []).map((evidence, evidenceIndex) => ({ evidence, evidenceIndex }))
      .filter(item => metadataEvidenceMatchesCurrent(item.evidence));
    const refs = evidences.length ? evidences : [{ evidence: null, evidenceIndex: -1 }];
    refs.forEach(({ evidence, evidenceIndex }, refIndex) => {
      const evidenceRecord = recordValue(evidence);
      const recordSource = recordValue((field as MetadataExtractionField & { metadataRecordSource?: unknown }).metadataRecordSource);
      const source = { ...recordSource, ...evidenceRecord };
      const sourceId = textValue(source.recordId || (field as MetadataExtractionField & { metadataRecordId?: unknown }).metadataRecordId || source.imageId || source.sectionId || source.documentId) || 'field';
      const imageId = textValue(source.imageId || source.imageRef);
      const sectionId = textValue(source.sectionId);
      const groupKey = `${imageId ? 'image' : sectionId ? 'document' : 'field'}:${sourceId}`;
      const group = groups.get(groupKey) || {
        key: groupKey,
        kind: imageId ? 'IMAGE' : sectionId ? 'DOCUMENT' : 'FIELD',
        label: imageId
          ? `${textValue(source.fileName || source.filename) || '图片来源'} · ${imageId}`
          : sectionId ? `Section · ${sectionId}` : '字段 Field',
        items: []
      };
      group.items.push({
        type: 'field', id: `${field.fieldId || index}:${evidenceIndex}:${refIndex}`, index, field, evidence, evidenceIndex
      });
      groups.set(groupKey, group);
    });
  });
  if (metadataDocumentSections.value.length) groups.set('document-sections', {
    key: 'document-sections', kind: 'DOCUMENT', label: '文档 Section',
    items: metadataDocumentSections.value.map((section, index) => ({ type: 'section', id: textValue(section.sectionId) || `section-${index}`, section }))
  });
  if (metadataImageItems.value.length) groups.set('image-markers', {
    key: 'image-markers', kind: 'IMAGE', label: '图片 / 发票 Image',
    items: metadataImageItems.value.map((image, index) => ({ type: 'image', id: textValue(image.imageId || image.imageRef) || `image-${index}`, image }))
  });
  return [...groups.values()];
});
// R2 content 模式：ReviewFileNav 当前文件高亮（fileId，从 legacy 当前文件归一化同步）
const activeFileId = ref('');

/** 添加文件入口（顶部操作区；点击触发既有 openFileDialog 链路，不重复实现） */
const dirAdd = computed<{ label: string } | null>(() => (directoryVisible.value ? { label: '添加文件' } : null));

const dirConfirm = computed<DirectoryConfirm | null>(() => {
  if (!directoryVisible.value) return null;
  return { text: confirmed.value ? '进入分析页 →' : '确认审阅', busy: false };
});

/** 撤回按钮（回退快照）：有暂存草稿时可撤回（restoreVisible），无则禁用并说明原因。 */
const dirUndo = computed<{ disabled?: boolean; title?: string } | null>(() => {
  if (!directoryVisible.value) return null;
  return restoreVisible.value
    ? { title: '撤回本次修改，回到上次自动暂存的版本' }
    : { disabled: true, title: '暂无暂存草稿可撤回' };
});

let directorySyncTimer: number | null = null;
let progressRaf = 0;

/** 审阅态（#reviewCanvas.show）下同步 DirectoryBar 数据（轮询入口）。 */
function syncDirectoryBar(): void {
  // R2 content 模式：不渲染 DirectoryBar/场景级包导航，不从全局 reviewFiles 组装包列表；
  // 只同步统一元数据视图数据源与当前文件（ReviewFileNav 高亮），正文由 legacy 在当前包内渲染。
  if (contentMode.value) {
    directoryVisible.value = false;
    const extraction = (window.uploadReviewPageApi?.getDocumentMetadataResults?.() as Partial<MetadataExtractionResult> | undefined) || {};
    metadataFields.value = fieldsForCurrentFile(extraction);
    metadataSummary.value = metadataSummaryFor(metadataFields.value, extraction);
    // ReviewFileNav 高亮：当前 legacy 文件（.md 重建名）→ 去扩展名归一化 fileId。
    const deps = directoryDeps();
    const files = (deps?.getReviewFiles?.() as unknown[] | undefined) || [];
    const index = Number(deps?.getActiveReviewIndex?.() ?? 0);
    const active = files[index] as Record<string, unknown> | undefined;
    setActiveMetadataFile(active || {});
    const activeDocument = recordValue(active?.document);
    activeFileId.value = String(active?.fileName || active?.name || activeDocument.fileName || '').replace(/\.[^.]+$/, '');
    return;
  }
  const deps = directoryDeps();
  const api = window.uploadReviewPageApi;
  const canvas = root.value?.querySelector('#reviewCanvas');
  const isReviewing = Boolean(canvas?.classList.contains('show'));
  if (!isReviewing) {
    directoryVisible.value = false;
    return;
  }
  const rawFiles = (deps?.getReviewFiles?.() as unknown[] | undefined) || [];
  if (!rawFiles.length) {
    directoryVisible.value = false;
    return;
  }
  const index = Number(deps?.getActiveReviewIndex?.() ?? 0);
  const nextFiles = buildDirectoryFiles(rawFiles);
  dirFiles.value = nextFiles;
  dirIndex.value = clampIndex(index, nextFiles.length);
  // 卡片包维度：按 slotId/slotLabel 分组，当前包下标随当前文件定位。
  const nextPackages = buildDirectoryPackages(rawFiles);
  dirPackages.value = nextPackages;
  dirPackageIndex.value = packageIndexForFile(nextPackages, dirIndex.value);
  const extraction = (api?.getDocumentMetadataResults?.() as Partial<MetadataExtractionResult> | undefined) || {};
  // 统一元数据视图数据源：优先消费 records.records，旧 fields 作为兼容回退。
  setActiveMetadataFile(rawFiles[index] || {});
  metadataFields.value = fieldsForCurrentFile(extraction);
  metadataSummary.value = metadataSummaryFor(metadataFields.value, extraction);
  // 审阅操作（添加文件、合并当前包、确认）在表格滚动时仍需可见，避免用户回到页面顶部寻找按钮。
  directorySticky.value = true;
  // 恢复浮层：检测到任一暂存前缀族（R4）且本会话未确认
  restoreVisible.value = !confirmed.value && scanStashKeys(props.target, window.localStorage);
  directoryVisible.value = true;
  updateReviewProgress();
}

/** 阅读进度 + 章节关键帧（document-mode：document.sections offsetTop 归一化；rAF 节流）。 */
function updateReviewProgress(): void {
  const body = root.value?.querySelector('#reviewBody');
  const content = root.value?.querySelector('#reviewContent') as HTMLElement | null;
  if (!body || !content) return;
  if (!body.classList.contains('document-mode')) {
    // 非文档模式（Excel/CSV）：进度条表达文件位置进度（规格 §4.2：宽度 = (activeReviewIndex+1)/n）
    dirProgress.value = dirFiles.value.length ? (dirIndex.value + 1) / dirFiles.value.length : 0;
    dirKeyframes.value = [];
    activeKeyframe.value = '';
    return;
  }
  const scroller = reviewScroller(content);
  const scrollTop = scroller instanceof HTMLElement ? scroller.scrollTop : window.scrollY || document.documentElement.scrollTop || 0;
  const clientHeight = scroller instanceof HTMLElement ? scroller.clientHeight : window.innerHeight;
  dirProgress.value = computeReviewProgress(scrollTop, content.scrollHeight, clientHeight);
  const sections = Array.from(content.querySelectorAll<HTMLElement>('.document-section'));
  dirKeyframes.value = buildDirectoryKeyframes(sections, content);
  const containerTop = scroller instanceof HTMLElement ? scroller.getBoundingClientRect().top : 0;
  activeKeyframe.value = findActiveKeyframeId(sections, containerTop);
}

/** 找 review-content 的可滚动容器（自身优先，其次滚动祖先，最后 window）。 */
function reviewScroller(content: HTMLElement): HTMLElement | Window | null {
  if (content.scrollHeight > content.clientHeight) return content;
  let node: HTMLElement | null = content.parentElement;
  while (node && node !== document.documentElement) {
    const style = getComputedStyle(node);
    if (/(auto|scroll|overlay)/.test(style.overflowY) && node.scrollHeight > node.clientHeight) return node;
    node = node.parentElement;
  }
  return window;
}

function onScrollThrottled(): void {
  if (progressRaf) return;
  progressRaf = requestAnimationFrame(() => {
    progressRaf = 0;
    updateReviewProgress();
  });
}

/** 包切换（◀▶ 包维度）：定位目标包首个文件，与文件切换同序（保存草稿 → 换 index → 重渲染）。 */
function switchPackage(delta: number): void {
  const deps = directoryDeps();
  if (!deps || !dirPackages.value.length) return;
  const next = clampIndex(dirPackageIndex.value + delta, dirPackages.value.length);
  if (next === dirPackageIndex.value) return;
  const targetIndex = packageStartIndex(dirPackages.value, next);
  deps.saveMappingDraft?.();
  deps.setActiveReviewIndex?.(targetIndex);
  deps.setActiveSheetIndex?.(0);
  deps.renderTabs?.();
  deps.renderActiveFile?.();
  syncDirectoryBar();
}

/** 统一元数据视图上下文：当前包 + 当前文件（docx/表格字段/图片统一入口；数据能力保留，入口已收敛出顶部操作区）。 */
const metadataContext = computed(() => {
  const current = dirPackages.value[dirPackageIndex.value];
  const packageText = current ? `第 ${dirPackageIndex.value + 1}/${dirPackages.value.length} 包 · ${current.label}` : '';
  const fileText = metadataFileName.value;
  return [packageText, fileText].filter(Boolean).join(' · ');
});

function metadataValue(field: MetadataExtractionField): string {
  const values = (field as MetadataExtractionField & { values?: unknown[] }).values;
  if (Array.isArray(values) && values.length) return values.map(value => String(value ?? '')).filter(Boolean).join('；');
  const value = field.normalizedValue ?? field.value;
  return value == null ? '' : String(value);
}

function metadataStatusClass(field: MetadataExtractionField): string {
  const hasValues = (field as MetadataExtractionField & { values?: unknown[] }).values;
  const hasValue = Array.isArray(hasValues) && hasValues.length
    ? hasValues.some(value => String(value ?? '').trim() !== '')
    : String(field.normalizedValue ?? field.value ?? '').trim() !== '';
  if (field.status === 'pending' || !hasValue) return 'is-pending';
  if (field.status === 'needs_review') return 'needs-review';
  return 'is-valid';
}

function metadataStatusText(field: MetadataExtractionField): string {
  const hasValues = (field as MetadataExtractionField & { values?: unknown[] }).values;
  const hasValue = Array.isArray(hasValues) && hasValues.length
    ? hasValues.some(value => String(value ?? '').trim() !== '')
    : String(field.normalizedValue ?? field.value ?? '').trim() !== '';
  if (field.status === 'pending' || !hasValue) return '待提取';
  if (field.status === 'needs_review') return '待确认';
  if (field.manuallyRevised) return '人工修订';
  return '已识别';
}

/** 统一元数据视图字段值 blur：复用 text-canvas 单元格同步协议，写回并持久化（render:false 不重建画布）。 */
function onMetadataBarBlur(event: FocusEvent): void {
  const cell = event.target as HTMLElement | null;
  const api = window.uploadReviewPageApi as {
    getDocumentMetadataResults?: () => MetadataExtractionResult;
    setDocumentMetadataResults?: (value: unknown, options?: { persist?: boolean; render?: boolean }) => unknown;
  } | undefined;
  if (!cell || !api) return;
  const extraction = api.getDocumentMetadataResults?.();
  if (!extraction) return;
  if (syncMetadataValueFromCell(cell, extraction)) {
    api.setDocumentMetadataResults?.(extraction, { persist: true, render: false });
    syncDirectoryBar();
  }
}

/** 统一元数据视图来源定位：关闭浮层并复用既有 focusMetadataEvidence 协议（自动切文件 + 高亮原文）。 */
function focusMetadataField(field: MetadataExtractionField, fieldIndex: number, preferredEvidenceIndex = -1): void {
  const evidence = field.evidence || [];
  if (!evidence.length) return;
  const evidenceIndex = preferredEvidenceIndex >= 0
    ? preferredEvidenceIndex
    : Math.max(0, evidence.findIndex(item => item.valid));
  metadataOpen.value = false;
  window.uploadReviewPageApi?.focusMetadataEvidence?.(fieldIndex, evidenceIndex);
}

/** 文件切换（◀▶）：与既有 tab 点击同序——保存草稿 → 换 index → 重渲染。 */
function switchFile(delta: number): void {
  const deps = directoryDeps();
  if (!deps) return;
  const count = (deps.getReviewFiles?.() as unknown[] | undefined)?.length ?? 0;
  const next = clampIndex(dirIndex.value + delta, count);
  if (next === dirIndex.value) return;
  deps.saveMappingDraft?.();
  deps.setActiveReviewIndex?.(next);
  deps.setActiveSheetIndex?.(0);
  deps.renderTabs?.();
  deps.renderActiveFile?.();
  syncDirectoryBar();
}

/** R2 content 模式：ReviewFileNav 选择包内文件（fileId 去扩展名归一化匹配 legacy 当前文件），
 *  与既有页签点击同序——保存草稿 → 换 index → 重渲染。 */
function onFileNavSelect(fileId: string): void {
  const deps = directoryDeps();
  if (!deps) return;
  const files = (deps.getReviewFiles?.() as unknown[]) || [];
  const target = String(fileId).replace(/\.[^.]+$/, '');
  const index = files.findIndex(file => {
    const record = file as { fileName?: string; file?: File };
    const name = String(record.fileName || record.file?.name || '');
    return name.replace(/\.[^.]+$/, '') === target;
  });
  if (index < 0) return;
  const current = Number(deps.getActiveReviewIndex?.() ?? 0);
  if (index === current) return;
  deps.saveMappingDraft?.();
  deps.setActiveReviewIndex?.(index);
  deps.setActiveSheetIndex?.(0);
  deps.renderTabs?.();
  deps.renderActiveFile?.();
  syncDirectoryBar();
}

/** 关闭当前文件（顶层行 ×）：与既有 .tab-close 同序。 */
function closeFile(fileKey: string): void {
  const deps = directoryDeps();
  if (!deps) return;
  const files = (deps.getReviewFiles?.() as unknown[]) || [];
  const index = buildDirectoryFiles(files).findIndex(item => item.key === fileKey);
  if (index < 0) return;
  deps.saveMappingDraft?.();
  files.splice(index, 1);
  if (!files.length) {
    root.value?.querySelector('#reviewCanvas')?.classList.remove('show');
    root.value?.querySelector('.upload-stage')?.classList.remove('hidden-after-review');
    syncDirectoryBar();
    return;
  }
  const current = Number(deps.getActiveReviewIndex?.() ?? 0);
  deps.setActiveReviewIndex?.(Math.max(0, Math.min(current, files.length - 1)));
  deps.setActiveSheetIndex?.(0);
  deps.renderTabs?.();
  deps.renderActiveFile?.();
  syncDirectoryBar();
}

/** 添加文件：复用 legacy #sideAddFile 的 openFileDialog 链路（不重复实现文件选择逻辑，保住上传确认链路）。 */
function onAddFile(): void {
  root.value?.querySelector<HTMLElement>('#sideAddFile')?.click();
}

/** 章节关键帧点击：平滑滚动到对应 section（规格 §1.4 / 评审 17）。 */
function onKeyframeClick(sectionId: string): void {
  const sections = root.value?.querySelectorAll<HTMLElement>('#reviewContent .document-section');
  if (!sections) return;
  for (const section of Array.from(sections)) {
    if (section.dataset.sectionId === sectionId) {
      section.scrollIntoView({ behavior: 'smooth', block: 'start' });
      return;
    }
  }
}

/** 确认 footer：未确认 → 确认审阅；已确认 → 进入分析页（需真实点击事件，评审 47/51 变更摘要 Modal 延后批次 C）。 */
function onConfirmAction(event: MouseEvent): void {
  const api = window.uploadReviewPageApi;
  if (!api) return;
  if (!confirmed.value) {
    // 确认门禁失败时保持“确认审阅”状态，不能误切换成“进入分析页”造成死锁。
    const confirmedOk = api.confirmReviewAction?.(event);
    if (!confirmedOk) return;
    confirmed.value = true;
    syncDirectoryBar();
    return;
  }
  api.nextStepAction?.(event);
}

/** 顶部栏「↶ 撤回」（回退快照）：分片暂存由 bootstrap 在 renderActiveFile/renderReview 时自动恢复，此处重渲染当前文件确保草稿应用（无弹窗，直接执行）。 */
function handleRestore(): void {
  restoreVisible.value = false;
  directoryDeps()?.renderActiveFile?.();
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
  // DirectoryBar：审阅态同步（500ms 轮询 + 滚动 rAF 节流）
  window.addEventListener('scroll', onScrollThrottled, { capture: true, passive: true });
  directorySyncTimer = window.setInterval(syncDirectoryBar, 500);
  try {
    legacyCleanup = await loadUploadReviewLegacy({
      target: props.target,
      source: props.source,
      scene: props.scene,
      embedded: props.embedded || contentMode.value,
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
  if (directorySyncTimer !== null) {
    window.clearInterval(directorySyncTimer);
    directorySyncTimer = null;
  }
  if (progressRaf) {
    cancelAnimationFrame(progressRaf);
    progressRaf = 0;
  }
  window.removeEventListener('scroll', onScrollThrottled, { capture: true } as EventListenerOptions);
  remarkObserver?.disconnect();
  remarkObserver = null;
  loadController?.abort();
  loadController = null;
  legacyCleanup?.();
  legacyCleanup = null;
});

/* ============ Audit 宿主协议（原 audit-review-bridge 的同窗口实现） ============ */

interface ReviewDocumentBlock { blockId?: string; text?: string }
interface ReviewDocumentSection { sectionId?: string; title?: string; blockIds?: string[] }
interface ReviewDocumentModel { documentId?: string; fileName?: string; blocks?: ReviewDocumentBlock[]; sections?: ReviewDocumentSection[] }
interface ReviewFileModel { fileName?: string; document?: ReviewDocumentModel }
interface RemarkSnapshot { remarkId: string; quote: string; note: string }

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

function getDocumentText(): { text: string; fileName: string } {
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

function getDocumentSections(): {
  sections: Array<{ sectionId: string; text: string }>;
  documentId: string;
  fileName: string;
  ready: boolean;
} {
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
    return `表格字段对齐完成：AI 回填 ${applied} 列，待确认 ${review} 列`;
  }
  return 'AI 辅助对齐已完成';
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error || '未知错误');
}

async function runAutoAlign(): Promise<UploadReviewAlignPayload> {
  const operation = window.uploadReviewPageApi?.runAutoAlignForActiveTable;
  if (typeof operation !== 'function') {
    const result = { ok: false, summary: '审阅页未就绪，无法执行 AI 辅助对齐' };
    emit('align-done', result);
    return result;
  }
  try {
    const value = await operation();
    const result = { ok: true, summary: alignSummary(value) };
    emit('align-done', result);
    return result;
  } catch (error) {
    const result = { ok: false, summary: `AI 辅助对齐失败：${errorMessage(error)}` };
    emit('align-done', result);
    return result;
  }
}

defineExpose({
  getApi: () => window.uploadReviewPageApi || null,
  /** R2：接受 File[] 或带 slot 归属的 sources；content 模式下只把当前包（reviewContext.package）文件交给 legacy。 */
  loadFiles: (files: File[] | UploadReviewSourceInput[]) => {
    const sources = Array.isArray(files) ? files : [];
    window.uploadReviewPageApi?.handleFiles?.(filterToReviewPackage(sources));
  },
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

/* 添加文件已并入 DirectoryBar 顶部操作区：审阅态隐藏原 review-head-center 的添加文件按钮。
   #sideAddFile 节点保留（legacy 控制器按 id 绑定 openFileDialog，onAddFile 触发其 click 复用链路）。 */
:deep(.review-canvas.show .review-head-center) {
  display: none !important;
}
</style>
