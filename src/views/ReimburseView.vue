<template>
  <div class="reimburse-page">
    <!-- 标尺导航 -->
    <AgentRail active="reimburse" />

    <main class="stage">
      <header class="stage-top" data-reveal :class="{ in: revealed }" style="--i:0">
        <div class="agent-title-heading">
          <AgentBackButton label="返回 Agent 列表" />
          <h1 class="display">付款审核智能体</h1>
        </div>
        <div class="title-actions">
          <button v-if="!isReadonly" class="back-upload-btn" type="button" @click="openUpload">＋ 上传发票及相关文件</button>
        </div>
      </header>

      <DataStateNotice
        :source="dataSource"
        target="reimburse"
        :readonly="isReadonly"
      />

      <template v-if="dataSource !== 'empty'">
        <!-- k1 付款审核皮肤：清单、三单匹配、规则命中、AI 意见共用一条纵向工作流；证据查看仍走独立只读抽屉。 -->
        <ScopeRails
          class="reimburse-rails"
          :levels="railLevels"
          sticky
          glass
          scrollspy
          :active="railActive"
          :tools="railTools"
          @update:active="railActive = $event"
          @change="onRailChange"
        >
          <template #snapshot>
            <SnapshotCapsule
              v-if="!isReadonly"
              :status="snapshotStatus"
              :text="snapshotText"
              :detail="snapshotDetail"
            />
          </template>
        </ScopeRails>

        <!-- v-gloss：自动扫描本区文本，规则 ref / 费用标准等词典术语 hover 弹出解释（RB-23） -->
        <section class="layout" v-gloss data-reveal :class="{ in: revealed }" style="--i:1">
          <div class="main-flow">
            <!-- 清单区（锚点 #rb-list：统计卡 + 清单） -->
            <div id="rb-list" class="reimb-anchor">
              <!-- 统计卡阵（点击过滤，与轨道状态过滤孙层互斥高亮） -->
              <ReimburseStatsPanel
                :key="storeTick"
                :store="reimburseStore"
                @filter="applyFilter"
              />

              <!-- 报销复核清单 -->
              <ReimburseListPanel
                :key="storeTick"
                :store="reimburseStore"
                :selected-id="selectedId"
                @select="selectClaim"
                @view-payment="openEvidenceReview"
              />
            </div>

            <!-- v3 导出入口保留：仍由正式数据和人工覆盖结果生成报告。 -->
            <section class="panel reimb-export-zone" aria-label="复核报告导出">
              <div class="reimb-export-head">
                <h3>复核报告</h3>
                <span>导出即固化人工判定结论</span>
              </div>
              <div class="reimb-export-actions">
                <button class="soft-btn" type="button" @click="exportWord">导出 Word 报告</button>
                <button class="ghost-btn" type="button" @click="exportExcel">导出 Excel 明细</button>
              </div>
            </section>
          </div>
        </section>
      </template>
    </main>

    <!-- 统一上传审阅抽屉：仅用于真正的上传 → 解析 → 字段审核 → 确认回流（上传链路） -->
    <UploadReviewDrawer
      v-if="uploadDrawerOpen"
      v-model:open="uploadDrawerOpen"
      target="reimburse"
      source="claims"
      :title="uploadDrawerTitleText"
      :subtitle="uploadDrawerSubtitleText"
      :view-files="uploadDrawerViewFiles"
      @confirmed="handleUploadConfirmed"
      @error="handleUploadError"
    />

    <!-- 材料审查工作区：支付项点击弹出，发票候选预览 + 选择 + 开始审查。
         宿主只做 props/emits 适配：候选排序、相关度评分、匹配理由、Section 拼接与 AI 调用均由逻辑层（主 agent）接入。 -->
    <EvidenceReviewDrawer
      v-if="evidenceDrawerOpen"
      v-model:open="evidenceDrawerOpen"
      v-model:selected="evidenceSelected"
      :title="evidenceDrawerTitleText"
      :subtitle="evidenceDrawerSubtitleText"
      :payment="evidencePayment"
      :claim-summary="evidenceClaimSummary"
      :candidates="evidenceCandidates"
      :materials="evidenceMaterials"
      :metadata="evidenceMetadata"
      :review-state="evidenceReviewState"
      :review-conclusion="evidenceReviewConclusion"
      :readonly="isReadonly"
      @review="handleEvidenceReview"
      @reupload="handleEvidenceReupload"
    />

    <!-- 机器人挂载点（本地规则回答，不耗 FastGPT 额度） -->
    <div ref="botRoot" data-bot-key="reimburse"></div>

    <ToastNotice :visible="toastVisible" :text="toastText" />
  </div>
</template>

<script setup lang="ts">
import { computed, defineAsyncComponent, onBeforeUnmount, onMounted, ref } from 'vue';
import AgentRail from '../components/AgentRail.vue';
import AgentBackButton from '../components/AgentBackButton.vue';
import DataStateNotice from '../components/DataStateNotice.vue';
import ToastNotice from '../components/ToastNotice.vue';
import ReimburseStatsPanel from '../components/reimburse/ReimburseStatsPanel.vue';
import ReimburseListPanel from '../components/reimburse/ReimburseListPanel.vue';
import EvidenceReviewDrawer, {
  type ReviewCandidate,
  type ReviewClaimSummary,
  type ReviewFileMeta,
  type ReviewMaterialGroup,
  type ReviewPaymentSummary,
  type ReviewState
} from '../components/review-drawer/EvidenceReviewDrawer.vue';
import type { UploadReviewViewFile } from '../components/upload-review/UploadReviewDrawer.vue';
import ScopeRails from '../components/scope-rails/ScopeRails.vue';
import SnapshotCapsule, { type SnapshotStatus } from '../components/scope-rails/SnapshotCapsule.vue';
import type { ActiveMap, RailsLevel, RailsTools } from '../components/scope-rails/types';
import { gloss } from '../directives/gloss';
import { REIMBURSE_TERMS, registerTerms } from '../data/term-dict';
import { useAgentBot } from '../composables/useAgentBot';
import { useEventListeners } from '../composables/useEventListeners';
import { useReadonlyView } from '../composables/useReadonlyView';
import { useToast } from '../composables/useToast';
import { v2BotConfigs } from '../bot/v2-bot-configs';
import { createReimburseStore, STATUS_LABELS } from '../services/reimburse/reimburse-store';
import { loadReimburseSession, type ReimburseDataSource } from '../services/reimburse/reimburse-session';
import { answerReimburseQuestion } from '../services/reimburse/reimburse-ai';
import type { ReimburseMaterialReference } from '../services/reimburse/reimburse-material-linker';
import {
  ensureReimburseMaterialContexts,
  materialHasAuditContext
} from '../services/reimburse/reimburse-material-context';
import {
  claimInvoiceMaterials,
  rankReimburseInvoiceCandidates
} from '../services/reimburse/reimburse-review-workbench';
import { streamReimburseInvoiceReview } from '../services/reimburse/reimburse-invoice-review';
import { persistReimburseMaterials } from '../services/reimburse/reimburse-material-persistence';
import type { ReimburseStatus, ReimburseStore } from '../services/reimburse/reimburse-types';
import { formatMoney } from '../services/reimburse/reimburse-types';
import { exportTableExcel } from '../utils/table-export';
import '../styles/base.css';
import '../styles/reimburse.css';

/* ---------- 术语词典（RB-23）：注册付款审核场景补充词（规则 ref / 费用标准术语） ---------- */
registerTerms(REIMBURSE_TERMS);
/* v-gloss 局部指令：本页模板中直接使用 v-gloss（容器自动扫描 + 单元素标注）。 */
const vGloss = gloss;

/* ---------- 工具 ---------- */
const toastController = useToast();
const { isReadonly } = useReadonlyView();
const toastVisible = computed<boolean>(() => Boolean(toastController.visible.value));
const toastText = computed<string>(() => String(toastController.text.value || ''));
const toast = toastController.show;

/* ---------- 数据装配 ----------
 * 示例数据由上传审阅页「加载示例数据」按钮装载并确认（正式 saveReviewDataset 链路），
 * 本页仅从正式确认数据装配看板；空态保持「待上传」引导，不再自动灌示例，
 * 也没有 URL 参数驱动的演示分支。 */

const initialSession = loadReimburseSession();
const reimburseStore: ReimburseStore = createReimburseStore({
  claims: initialSession.claims,
  history: initialSession.history,
  snapshotId: initialSession.snapshotId,
  sourceType: initialSession.source === 'uploaded' ? 'review-dataset' : 'empty',
  today: initialSession.today
});
const dataSource = ref<ReimburseDataSource>(initialSession.source);
const reimburseMaterials = ref<ReimburseMaterialReference[]>(initialSession.materials);
const revealed = ref(false);
const botRoot = ref<HTMLElement | null>(null);

let unsubscribe = reimburseStore.subscribe(() => {
  storeTick.value += 1;
});

/* 非响应式 store → 页面 ref 联动重算。 */
const storeTick = ref(0);

/* ---------- 付款审核工作流轨道（k1 皮肤）：清单 → 三单匹配 → 规则命中 → AI 意见 ---------- */
const selectedId = ref(initialSession.claims[0]?.__id || '');
const currentWarnFailCount = computed(() => {
  void storeTick.value;
  const claim = reimburseStore.getClaim(selectedId.value);
  return claim ? reimburseStore.reviewOf(claim).checks.filter(item => item.level !== 'pass').length : 0;
});
const railLevels = computed<RailsLevel[]>(() => {
  void storeTick.value;
  const stats = reimburseStore.getStats();
  return [
    {
      key: 'section',
      mode: 'segment',
      defaultItem: 'list',
      items: [
        { key: 'list', label: '清单', tooltip: '复核统计与报销清单' },
        { key: 'match', label: '三单匹配', tooltip: '发票 × 支付 × 报销单对照' },
        { key: 'checks', label: '规则命中', badge: currentWarnFailCount.value || undefined, tooltip: '规则引擎命中明细' },
        { key: 'opinion', label: 'AI 意见', tooltip: 'AI 复核意见与建议动作' }
      ],
      anchors: ['rb-list', 'rb-match', 'rb-checks', 'rb-opinion']
    },
    {
      key: 'filter',
      mode: 'segment',
      defaultItem: 'all',
      // 层级修正：状态过滤是「清单」视图的参数，仅父层选中 list 时跳出（ai-config 范式：子集 parent 条件跳出）
      parent: { levelKey: 'section', itemKey: 'list' },
      items: [
        { key: 'all', label: '全部' },
        { key: 'pass', label: '复核通过', count: stats.passCount },
        { key: 'warn', label: '存疑', count: stats.warnCount, badge: stats.warnCount },
        { key: 'reject', label: '已打回', count: stats.rejectCount, badge: stats.rejectCount }
      ]
    }
  ];
});
const railActive = ref<ActiveMap>({ section: 'list', filter: 'all' });

/** 轨道小工具区：仅保留回顶（锚点导航辅助）；导出已按纵向工作流归位详情区末尾动作区（RB-15 恢复）。 */
const railTools: RailsTools = {
  backTop: true
};

function selectClaim(id: string): void {
  selectedId.value = id;
}

/** 轨道事件 → 页面驱动：状态过滤孙层切换 → store.filter（与 KPI 卡点击过滤同源）。 */
function onRailChange({ levelKey, itemKey }: { levelKey: string; itemKey: string }): void {
  if (levelKey !== 'filter') return;
  if (itemKey === 'all' || itemKey === 'pass' || itemKey === 'warn' || itemKey === 'reject') {
    reimburseStore.setFilter(itemKey);
  }
}

/* ---------- I5 快照区（人工判定 dirty，替代原 stage-pill） ---------- */
const snapshotStatus = ref<SnapshotStatus>('info');
const snapshotText = ref('复核看板 · 待上传');
const snapshotDetail = ref('');

function refreshSnapshotInfo(): void {
  snapshotStatus.value = 'info';
  if (dataSource.value === 'uploaded') {
    snapshotText.value = '复核看板 · 业务数据';
    snapshotDetail.value = '当前清单结论可导出';
  } else {
    snapshotText.value = '复核看板 · 待上传';
    snapshotDetail.value = '';
  }
}

/* ---------- 清单过滤 ---------- */
function applyFilter(filter: ReimburseStatus | 'all'): void {
  reimburseStore.setFilter(filter);
  // 轨道状态过滤孙层与 KPI 卡点击过滤互斥高亮（同源 store.filter）
  railActive.value = { ...railActive.value, filter };
  toast(filter === 'all' ? '已切换为全部报销单' : `已按「${STATUS_LABELS[filter]}」过滤报销单`);
}

/* ---------- 统一上传审阅（文件审核与预览，仅真正上传时使用） ---------- */
const UploadReviewDrawer = defineAsyncComponent(() => import('../components/upload-review/UploadReviewDrawer.vue'));
const uploadDrawerOpen = ref(false);
const uploadDrawerViewFiles = ref<UploadReviewViewFile[]>([]);
const uploadDrawerTitleText = ref('请上传您的发票及相关文件');
const uploadDrawerSubtitleText = ref('上传发票（电子发票/OFD/扫描件）、申请单、审批单及补充佐证材料');

/* ---------- 材料审查工作区（仅 UI 适配：props 装配 + emits 转发，不含排序/评分/AI 逻辑） ---------- */
const evidenceDrawerOpen = ref(false);
const evidencePayment = ref<ReviewPaymentSummary | null>(null);
const evidenceClaimSummary = ref<ReviewClaimSummary | null>(null);
const evidenceCandidates = ref<ReviewCandidate[]>([]);
const evidenceMaterials = ref<ReviewMaterialGroup[]>([]);
const evidenceMetadata = ref<ReviewFileMeta[]>([]);
const evidenceSelected = ref<string[]>([]);
const evidenceDrawerTitleText = ref('材料审查');
const evidenceDrawerSubtitleText = ref('');
const evidenceClaimId = ref('');
const evidenceCandidateMaterials = ref<ReimburseMaterialReference[]>([]);
const evidenceReviewRunning = ref(false);
const evidenceReviewState = ref<ReviewState>('idle');
const evidenceReviewConclusion = ref('');
let evidenceReviewAbortController: AbortController | null = null;
/** 材料审查中发起重传的返回目标：上传确认后回到该支付记录。 */
const reuploadReturnClaimId = ref('');

function openUpload(): void {
  // 上传流程：清空「查看模式」文件，抽屉走常规上传链路。
  uploadDrawerViewFiles.value = [];
  uploadDrawerTitleText.value = '请上传您的发票及相关文件';
  uploadDrawerSubtitleText.value = '上传发票（电子发票/OFD/扫描件）、申请单、审批单及补充佐证材料';
  uploadDrawerOpen.value = true;
}

/** 证据文件名：扩展名取影像地址的真实扩展（真实发票可能为 png / pdf）。 */
function evidenceFileName(prefix: string, no: string, url: string): string {
  const matched = /\.([a-z0-9]+)(?:[?#]|$)/i.exec(url);
  return `${prefix}-${no}.${matched ? matched[1].toLowerCase() : 'png'}`;
}

/** 预览地址：blob: 会话级地址直接判空（旧快照脏数据），避免抽屉加载必然失败的地址。 */
function materialPreviewUrl(material: ReimburseMaterialReference): string {
  const url = material.imageUrl || material.previewUrl || '';
  return /^blob:/i.test(url) ? '' : url;
}

function materialGroupLabel(kind: string): string {
  if (kind === 'application') return '报销申请单';
  if (kind === 'approval') return '审批材料';
  if (kind === 'payment') return '支付记录';
  if (kind === 'invoice') return '发票材料';
  return '其他材料';
}

function metadataEvidenceText(evidence: unknown): string {
  if (!evidence || typeof evidence !== 'object') return '';
  const record = evidence as Record<string, unknown>;
  return String(record.quote || record.fileName || record.imageId || record.sectionId || '').trim();
}

/** 将材料中间态映射为抽屉可感知的 Metadata，不把空字段渲染成已获取。 */
function reviewMetadataFromMaterials(materials: ReimburseMaterialReference[]): ReviewFileMeta[] {
  return materials
    .map(material => ({
      fileName: material.fileName || `材料-${material.materialId}`,
      type: material.source === 'image' ? 'image' as const : material.source === 'sheet-row' ? 'field' as const : 'document' as const,
      group: materialGroupLabel(material.kind),
      fields: (material.metadata || [])
        .filter(field => field.label && String(field.value ?? '').trim())
        .map(field => ({
          label: field.label,
          value: String(field.value),
          source: metadataEvidenceText(field.evidence?.[0]),
          confidence: field.confidence,
          status: field.status
        }))
    }))
    .filter(file => file.fields.length > 0);
}

/** 支付项点击：建立动态候选索引，不按文件顺序或固定单号绑定材料。 */
function openEvidenceReview(claimId: string): void {
  const claim = reimburseStore.getClaim(claimId);
  if (!claim) return;
  evidenceClaimId.value = claimId;
  evidencePayment.value = {
    no: claim.payment.no,
    date: claim.payment.date,
    payee: claim.payment.payee,
    amount: `¥${formatMoney(claim.payment.amount)}`
  };
  evidenceClaimSummary.value = {
    claimId: claim.claimId,
    person: claim.person,
    amount: claim.amount
  };

  // 真实上传快照优先；旧快照没有材料索引时才由已解析的报销实体生成兼容候选。
  const indexedMaterials = reimburseMaterials.value.length
    ? reimburseMaterials.value
    : claimInvoiceMaterials(claim);
  const ranked = rankReimburseInvoiceCandidates(claim, indexedMaterials);
  evidenceCandidateMaterials.value = ranked.map(candidate => candidate.material);
  const visibleCandidates: ReviewCandidate[] = [];
  ranked.forEach(candidate => {
    const material = candidate.material;
    const url = materialPreviewUrl(material);
    if (!url) return;
    visibleCandidates.push({
      id: material.materialId,
      fileName: material.fileName || `材料-${material.materialId}`,
      url,
      score: Math.min(100, Math.round(candidate.score)),
      reason: candidate.reasons.join(' · '),
      linkStatus: material.linkStatus,
      date: material.metadata?.find(field => /日期|时间|date/i.test(field.label))?.value || '',
      sequence: material.fileIndex
    });
  });
  evidenceCandidates.value = visibleCandidates;
  const groups = new Map<string, ReviewMaterialGroup>();
  indexedMaterials
    .filter(material => material.kind !== 'invoice')
    .forEach(material => {
      const url = materialPreviewUrl(material);
      if (!url) return;
      const key = material.kind || 'other';
      const group = groups.get(key) || { key, label: materialGroupLabel(key), files: [] };
      group.files.push({
        id: material.materialId,
        fileName: material.fileName || material.cellRef || '材料',
        url,
        linkStatus: material.linkStatus
      });
      groups.set(key, group);
    });
  // 支付截图可能来自业务记录而非上传材料索引，也纳入预览但不强行归属发票。
  if (claim.payment.imageUrl && !groups.has('payment')) {
    groups.set('payment', {
      key: 'payment',
      label: '支付记录',
      files: [{
        id: `payment:${claim.payment.no}`,
        fileName: evidenceFileName('支付记录', claim.payment.no, claim.payment.imageUrl),
        url: claim.payment.imageUrl
      }]
    });
  }
  evidenceMaterials.value = [...groups.values()];
  // 统一元数据区（按文件分组，贯穿 field/document/image）：纯展示映射，字段内容来自材料索引的
  // 元数据（逻辑层在材料解析时写入 material.metadata）；无元数据的材料不生成卡片。
  evidenceMetadata.value = reviewMetadataFromMaterials(indexedMaterials);
  // 抽屉根据业务日期默认只加载最近一份，不在宿主层预选全部候选。
  evidenceSelected.value = [];
  evidenceReviewState.value = 'idle';
  evidenceReviewConclusion.value = '';
  evidenceDrawerTitleText.value = `${claim.claimId} · 材料审查`;
  evidenceDrawerSubtitleText.value = `发票候选 ${evidenceCandidates.value.length} 份 · 按相关度排序 · 选定材料后点击「开始审查」`;
  evidenceDrawerOpen.value = true;
}

/** 将当前选中的候选材料拼接为 Section，并复用现有审核 Workflow 发起 AI 流式审核。 */
async function handleEvidenceReview(selected: ReviewCandidate[], materialIds: string[] = []): Promise<void> {
  if (evidenceReviewRunning.value) return;
  const claim = reimburseStore.getClaim(evidenceClaimId.value);
  if (!claim) {
    toast('未找到当前支付记录对应的报销单');
    return;
  }
  const selectedIds = new Set(materialIds.length ? materialIds : selected.map(candidate => candidate.id));
  const materialPool = [...evidenceCandidateMaterials.value, ...reimburseMaterials.value];
  let selectedMaterials = materialPool.filter((material, index, all) => (
    selectedIds.has(material.materialId)
    && all.findIndex(item => item.materialId === material.materialId) === index
  ));
  if (!selectedMaterials.length) {
    toast('请至少选择一份可能材料后再开始审查');
    return;
  }
  evidenceReviewRunning.value = true;
  evidenceReviewState.value = 'running';
  const missingContextCount = selectedMaterials.filter(material => !materialHasAuditContext(material)).length;
  evidenceReviewConclusion.value = missingContextCount
    ? `检测到 ${missingContextCount} 份材料缺少上传解析结果，正在重新执行批量解析…`
    : '已读取上传页 Metadata，正在构建发票审核提示词…';
  evidenceReviewAbortController?.abort();
  const controller = new AbortController();
  evidenceReviewAbortController = controller;
  toast(missingContextCount
    ? `正在补充解析 ${missingContextCount} 份材料…`
    : `已读取 ${selectedMaterials.length} 份材料 Metadata，正在准备审阅…`);
  try {
    selectedMaterials = await ensureReimburseMaterialContexts(selectedMaterials, {
      signal: controller.signal,
      onProgress: progress => {
        if (progress.stage === 'uploading') {
          evidenceReviewConclusion.value = `正在准备待解析材料 ${progress.completed + 1}/${progress.total}：${progress.fileName || '文件'}`;
        } else if (progress.stage === 'parsing') {
          evidenceReviewConclusion.value = `正在批量解析 ${progress.total} 份材料并恢复原文…`;
        } else if (progress.stage === 'extracting') {
          evidenceReviewConclusion.value = `正在从 ${progress.total} 份材料提取可审核 Metadata…`;
        } else {
          evidenceReviewConclusion.value = `材料 Metadata 已就绪，正在构建发票审核提示词…`;
        }
      }
    });
    const enrichedById = new Map(selectedMaterials.map(material => [material.materialId, material]));
    evidenceCandidateMaterials.value = evidenceCandidateMaterials.value.map(material => (
      enrichedById.get(material.materialId) || material
    ));
    reimburseMaterials.value = reimburseMaterials.value.map(material => (
      enrichedById.get(material.materialId) || material
    ));

    // Metadata 一沉淀立即合并回确认数据集：刷新/重进/切换支付记录后可从正式链路恢复，
    // 不允许只留在内存。保存失败必须提示（fail-visible），不能静默假装已就绪。
    const persistResult = persistReimburseMaterials(selectedMaterials);
    if (persistResult.reason === 'no-dataset') {
      toast('未找到已确认的报销数据集，本次 Metadata 仅保留在当前会话');
    } else if (!persistResult.persisted && persistResult.reason === 'write-failed') {
      toast('材料 Metadata 保存失败（存储不可用），本次结果仅保留在当前会话');
    }

    // Metadata 先沉淀到右侧供用户核对，再构造普通提示词发送“ai审阅”应用。
    evidenceMetadata.value = reviewMetadataFromMaterials(selectedMaterials);
    const conclusion = await streamReimburseInvoiceReview(
      claim,
      selectedMaterials,
      reimburseStore.reviewOf(claim),
      (_delta, accumulated) => {
        evidenceReviewConclusion.value = accumulated;
      },
      controller.signal
    );
    evidenceReviewConclusion.value = conclusion.trim();
    evidenceReviewState.value = 'done';
    toast('AI 辅助意见已生成；正式结论仍以规则命中和人工确认为准');
  } catch (error) {
    if (!(error instanceof DOMException && error.name === 'AbortError')) {
      evidenceReviewState.value = 'error';
      evidenceReviewConclusion.value = error instanceof Error ? error.message : String(error || '审批结论生成失败');
      toast(`AI 辅助审核失败：${evidenceReviewConclusion.value}`);
    }
  } finally {
    if (evidenceReviewAbortController === controller) {
      evidenceReviewAbortController = null;
      evidenceReviewRunning.value = false;
    }
  }
}

/** 材料审查中发起重传：记住当前支付记录，上传确认后自动回来并刷新为最新文件链接。 */
function handleEvidenceReupload(): void {
  reuploadReturnClaimId.value = evidenceClaimId.value;
  evidenceDrawerOpen.value = false;
  openUpload();
}

function handleUploadConfirmed(): void {
  uploadDrawerOpen.value = false;
  // 确认数据已由上传审阅确认流程写入正式确认数据 key（saveReviewDataset），
  // 直接回流看板，不再用 fixture 覆盖真实数据。
  refreshReimburseData();
  // 从材料审查发起的重传：刷新后回到原支付记录，预览即为新上传的活链接。
  const returnClaimId = reuploadReturnClaimId.value;
  reuploadReturnClaimId.value = '';
  if (returnClaimId && reimburseStore.getClaim(returnClaimId)) {
    openEvidenceReview(returnClaimId);
  }
}

function handleUploadError(error: Error): void {
  toast(`上传审阅失败：${error.message}`);
}

/** 无刷新回流：重新读取确认数据 → store 原地更新 → 重算全部视图。 */
function refreshReimburseData(message = '上传审阅确认完成，付款审核看板已原地更新'): void {
  const next = loadReimburseSession();
  dataSource.value = next.source;
  reimburseMaterials.value = next.materials;
  reimburseStore.refresh({
    claims: next.claims,
    history: next.history,
    snapshotId: next.snapshotId,
    sourceType: next.source === 'uploaded' ? 'review-dataset' : 'empty',
    today: next.today
  });
  selectedId.value = next.claims[0]?.__id || '';
  refreshSnapshotInfo();
  toast(message);
}

/* ---------- 报告导出 ---------- */
function buildReportHtml(): string {
  const claims = reimburseStore.getState().claims;
  const stats = reimburseStore.getStats();
  const escapeHtml = (value: unknown): string => String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
  const lines: string[] = [];
  claims.forEach(claim => {
    const review = reimburseStore.reviewOf(claim);
    const status = reimburseStore.effectiveStatus(claim);
    const overridden = reimburseStore.isOverridden(claim.__id) ? '（人工判定）' : '';
    lines.push(
      `${claim.claimId} ${claim.item}｜${claim.person}·${claim.dept}｜¥${claim.amount.toLocaleString('zh-CN')}｜结论：${STATUS_LABELS[status]}${overridden}`,
      `三单匹配：${review.matchText}`,
      `AI 建议：${review.action.text}`,
      ...review.checks.filter(item => item.level !== 'pass').map(item => `异常命中[${item.level}] ${item.text}（${item.ref}）`),
      ''
    );
  });
  return `<html xmlns:w="urn:schemas-microsoft-com:office:word"><head><meta charset="utf-8"></head><body>`
    + `<h2>付款审核复核报告</h2>`
    + `<p>报销事项 ${stats.totalCount} 项 / 合计 ${(stats.totalAmount / 10000).toFixed(2)} 万元；复核通过 ${stats.passCount} 项、存疑 ${stats.warnCount} 项、已打回 ${stats.rejectCount} 项。</p>`
    + `<pre style="font-family:-apple-system,BlinkMacSystemFont,'PingFang SC','Microsoft YaHei',sans-serif;font-size:11pt;line-height:1.8">${escapeHtml(lines.join('\n'))}</pre>`
    + `</body></html>`;
}

function exportWord(): void {
  const html = buildReportHtml();
  const blob = new Blob(['\ufeff' + html], { type: 'application/msword' });
  const anchor = document.createElement('a');
  anchor.href = URL.createObjectURL(blob);
  anchor.download = '付款审核复核报告.doc';
  anchor.click();
  URL.revokeObjectURL(anchor.href);
  toast('复核报告 Word 已导出（含逐单结论、规则命中与制度依据）');
}

function exportExcel(): void {
  exportTableExcel(
    '付款审核复核明细.xls',
    ['报销单号', '报销人', '部门', '报销事项', '报销金额(元)', '发票张数', '发票合计(元)', '支付单号', '支付金额(元)', '复核结论', 'AI 建议', '备注'],
    reimburseStore.exportRows()
  );
  toast('复核明细 Excel 已导出（发票实体 × 支付实体 × 复核结论）');
}

/* ---------- 机器人（本地规则回答，不消耗 FastGPT 额度） ---------- */
const reimburseBot = useAgentBot({
  botKey: 'reimburse',
  root: botRoot,
  autoMount: false,
  getConfig: () => v2BotConfigs.reimburse,
  buildConfig: baseConfig => ({
    ...baseConfig,
    quickActions: [
      { label: '哪些报销单被 AI 打回了？', type: 'prompt' },
      { label: '当前有哪些存疑报销单？', type: 'prompt' },
      { label: '业务招待费的报销标准是多少？', type: 'prompt' },
      { label: '发票连号是什么意思？', type: 'prompt' },
      { label: 'BX-2026-0625 为什么被打回？', type: 'prompt' }
    ]
  }),
  send: (text, { runtime }) => {
    const loading = runtime.appendMessage('正在按规则引擎复核…', 'bot');
    window.setTimeout(() => {
      loading.remove();
      runtime.appendMessage(answerReimburseQuestion(text, reimburseStore), 'bot');
    }, 350);
  },
  onError: error => console.error('[ReimburseView] 机器人挂载失败：', error)
});

/* ---------- 生命周期 ---------- */
function handleKeydown(event: Event): void {
  const keyboardEvent = event as KeyboardEvent;
  if (keyboardEvent.key === 'Escape' && uploadDrawerOpen.value) uploadDrawerOpen.value = false;
}

useEventListeners([{ target: document, type: 'keydown', listener: handleKeydown }]);

onMounted(() => {
  document.title = '付款审核 · 财资智能体';
  refreshSnapshotInfo();
  requestAnimationFrame(() => { revealed.value = true; });
  if (dataSource.value === 'empty') return;
  window.setTimeout(() => { void reimburseBot.mount(); }, 300);
});

onBeforeUnmount(() => {
  unsubscribe?.();
  reimburseBot.destroy();
});
</script>
