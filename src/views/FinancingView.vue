<template>
  <div class="financing-page">
    <!-- 标尺导航 -->
    <AgentRail active="financing" />

    <main class="stage">
      <div class="title-band" data-reveal :class="{ in: revealed }" style="--i:1">
        <div class="agent-title-stack financing-title-stack">
          <div class="agent-heading-row">
            <AgentBackButton />
            <h1 class="display">融资管理助手</h1>
          </div>
          <!-- F-01 主体筛选：标题下方，切换后全页图表与卡片联动 -->
          <EntityFilter
            :entities="businessEntities"
            v-model="selectedEntities"
            label="业务单位"
            entity-label="单位"
            placement="right"
            @change="onEntityFilterChange"
          />
        </div>
        <div class="title-actions">
          <button class="back-upload-btn" type="button" @click="openFinancingUpload('sheet')">＋ 智能上传台账</button>
        </div>
      </div>

      <DataStateNotice :source="dataSource" target="financing" />

      <section v-if="dataSource !== 'empty'" class="layout" data-reveal :class="{ in: revealed }" style="--i:2">
        <div class="main-flow">
          <!-- ① 统计卡片（8 卡）+ 预警分析 -->
          <FinancingOverviewPanel
            :store="financingStore"
            @alert-detail="openCardDetail"
          />

          <!-- ② 融资管理台账 -->
          <FinancingLedgerPanel
            :store="financingStore"
            :toast="toast"
            @active-ledger-change="handleActiveLedgerChange"
          />

          <!-- ④～⑥ 图表 -->
          <FinancingChartsPanel :store="financingStore" />

        </div>

        <!-- 右侧栏 -->
        <aside class="side-column" aria-label="数据维护与报告">
          <!-- F-10 综合授信明细（可收起） -->
          <CollapsiblePanel title="授信明细" class="side-card">
            <FinancingCreditPanel :store="financingStore" :toast="toast" />
          </CollapsiblePanel>

          <!-- F-11 还款计划明细（可收起）：上传还本台账 / 合同自动生成 -->
          <CollapsiblePanel title="还款计划明细" class="side-card" :default-collapsed="true">
            <FinancingRepaymentPanel
              :store="financingStore"
              :toast="toast"
              @upload="openFinancingUpload('sheet')"
            />
          </CollapsiblePanel>

          <!-- LPR 利率数据 -->
          <FinancingLprPanel
            :store="financingStore"
            :toast="toast"
            @upload="openFinancingUpload('lpr')"
          />

          <!-- 贷款合同 -->
          <section class="side-card">
            <h3>贷款合同</h3>
            <div class="side-actions">
              <button class="ghost-btn" type="button" @click="openFinancingUpload('contract')">智能上传合同</button>
            </div>
          </section>

          <!-- 其他文件 -->
          <section class="side-card">
            <h3>其他文件</h3>
            <div class="side-actions">
              <button class="ghost-btn" type="button" @click="openFinancingUpload('other')">智能上传文件</button>
            </div>
          </section>

          <!-- 报告 -->
          <section class="side-card">
            <h3>融资分析报告</h3>
            <div class="side-actions" style="display:grid;grid-template-columns:1fr;gap:8px">
              <button class="soft-btn" type="button" @click="openFinancingUpload('report-template')">智能上传报告模版</button>
              <button class="primary-btn" type="button" @click="generateReport">一键生成报告</button>
              <span style="display:flex;gap:8px">
                <button class="ghost-btn" type="button" :disabled="!reportReady" style="flex:1" @click="exportWord">导出 Word</button>
                <button class="ghost-btn" type="button" :disabled="!reportReady" style="flex:1" @click="exportPdf">导出 PDF</button>
              </span>
            </div>
          </section>
        </aside>
      </section>
    </main>

    <!-- 到期明细模态（透视图：维度分组 + 下钻，半透明，点击外部自动消失） -->
    <div v-if="modalOpen.detailModal" ref="pivotModalEl" class="modal-layer" @pointerdown.self="closeModal('detailModal')">
      <section class="modal financing-pivot-modal" role="dialog" aria-modal="false">
        <div class="modal-head">
          <div>
            <h2>{{ detailTitleText }}</h2>
            <p>{{ detailSubText }}</p>
          </div>
          <button class="close-btn" type="button" aria-label="关闭" @click="closeModal('detailModal')">×</button>
        </div>
        <div class="modal-body">
          <!-- 透视图：维度分组（下钻入口） -->
          <div v-if="pivotGroups.length" class="pivot-view">
            <div class="pivot-dim">透视维度：{{ pivotDimension }}</div>
            <div
              v-for="group in pivotGroups"
              :key="group.name"
              class="pivot-group"
              :class="{ 'is-open': expandedGroup === group.name }"
            >
              <button class="pivot-group-head" type="button" @click="toggleGroup(group.name)">
                <span class="pg-name">{{ group.name }}</span>
                <span class="pg-bar"><i :style="{ width: group.percent + '%' }"></i></span>
                <span class="pg-value">{{ group.value.toLocaleString('zh-CN') }}万</span>
                <span class="pg-percent">{{ group.percent }}%</span>
                <span class="pg-caret">{{ expandedGroup === group.name ? '▴' : '▾' }}</span>
              </button>
              <div v-if="expandedGroup === group.name" class="pivot-group-body">
                <table class="ledger-table">
                  <thead><tr><th style="text-align:center">融资主体</th><th style="text-align:center">银行/机构</th><th style="text-align:center">类型</th><th style="text-align:right">金额(万)</th><th style="text-align:center">日期</th></tr></thead>
                  <tbody>
                    <tr v-for="(row, idx) in group.rows" :key="idx">
                      <td class="cell-center">{{ row[0] }}</td><td class="cell-center">{{ row[1] }}</td><td class="cell-center">{{ row[2] }}</td><td class="cell-num">{{ row[3] }}</td><td class="cell-center">{{ row[4] }}</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>
          </div>
          <!-- 无透视图时平铺明细（兜底） -->
          <div v-else class="ledger-wrap">
            <table class="ledger-table">
              <thead><tr><th style="text-align:center">融资主体</th><th style="text-align:center">银行/机构</th><th style="text-align:center">类型</th><th style="text-align:right">金额(万)</th><th style="text-align:center">到期日</th></tr></thead>
              <tbody>
                <tr v-for="(row, idx) in detailRows" :key="idx">
                  <td class="cell-center">{{ row[0] }}</td><td class="cell-center">{{ row[1] }}</td><td class="cell-center">{{ row[2] }}</td><td class="cell-num">{{ row[3] }}</td><td class="cell-center">{{ row[4] }}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
        <div class="modal-foot">
          <button class="soft-btn" type="button" @click="downloadAlertDetail">下载明细</button>
          <button class="ghost-btn" type="button" @click="closeModal('detailModal')">知道了</button>
        </div>
      </section>
    </div>

    <!-- 报告生成模态 -->
    <FinancingReportModal
      :open="modalOpen.reportModal"
      :controller="financingReport"
      @close="closeModal('reportModal')"
    />

    <!-- 上传资料抽屉 -->
    <UploadReviewDrawer
      v-if="uploadDrawerOpen"
      v-model:open="uploadDrawerOpen"
      target="financing"
      :source="activeUploadSource"
      :title="uploadDrawerTitleText"
      :subtitle="uploadDrawerSubtitleText"
      @confirmed="handleFinancingUploadConfirmed"
      @error="handleFinancingUploadError"
    />

    <!-- 机器人命令面板（/ 事件清单 → 点击把事件文本放入输入框） -->
    <div v-if="commandPanel.visible" class="financing-cmd">
      <div class="financing-cmd__head">
        <span class="financing-cmd__title">事件清单</span>
        <span class="financing-cmd__hint">↑↓ 选择 · Enter 选中 · 补数字后回车</span>
      </div>
      <div class="financing-cmd__list">
        <button v-for="(cmd, index) in filteredCommands" :key="cmd.id" class="financing-cmd__item" :class="{ 'is-selected': isActionSelected(cmd), 'is-keyboard-active': index === keyboardIndex }" type="button" @click="toggleAction(cmd)">
          <span class="financing-cmd__no">{{ String(index + 1).padStart(2, '0') }}</span>
          <span class="financing-cmd__meta">
            <span class="financing-cmd__name">{{ cmd.label }}</span>
            <span class="financing-cmd__desc">{{ cmd.hint }}</span>
          </span>
          <span class="financing-cmd__arrow">{{ isActionSelected(cmd) ? '✓' : '→' }}</span>
        </button>
        <p v-if="!filteredCommands.length" class="financing-cmd__empty">没有匹配的事件</p>
      </div>
    </div>

    <!-- 统一机器人挂载点（src/bot 唯一 runtime） -->
    <div ref="botRoot" data-bot-key="financing"></div>

    <ToastNotice :visible="toastVisible" :text="toastText" />
  </div>
</template>

<script setup lang="ts">
import { computed, defineAsyncComponent, nextTick, onBeforeUnmount, onMounted, reactive, ref } from 'vue';
import AgentRail from '../components/AgentRail.vue';
import AgentBackButton from '../components/AgentBackButton.vue';
import EntityFilter from '../components/common/EntityFilter.vue';
import CollapsiblePanel from '../components/common/CollapsiblePanel.vue';
import type { UploadReviewConfirmedPayload } from '../components/upload-review/UploadReviewPanel.vue';
import FinancingLedgerPanel from '../components/financing/FinancingLedgerPanel.vue';
import FinancingOverviewPanel from '../components/financing/FinancingOverviewPanel.vue';
import DataStateNotice from '../components/DataStateNotice.vue';
import ToastNotice from '../components/ToastNotice.vue';
import { useAgentBot } from '../composables/useAgentBot';
import { useEventListeners } from '../composables/useEventListeners';
import { useToast } from '../composables/useToast';
import { useFinancingReport } from '../composables/financing/useFinancingReport';
import { useFinancingCommandPanel } from '../composables/financing/useFinancingCommandPanel';
import FinancingChartsPanel from '../components/financing/FinancingChartsPanel.vue';
import FinancingReportModal from '../components/financing/FinancingReportModal.vue';
import FinancingCreditPanel from '../components/financing/FinancingCreditPanel.vue';
import FinancingLprPanel from '../components/financing/FinancingLprPanel.vue';
import FinancingRepaymentPanel from '../components/financing/FinancingRepaymentPanel.vue';
import { createFinancingStore } from '../services/financing/financing-store';
import { v2BotConfigs } from '../bot/v2-bot-configs';
import {
  buildFinancingAiContext,
  buildFinancingSceneTurn,
  formatFinancingSceneAnswer,
  parseFinancingSceneResult,
  type FinancingSceneResult
} from '../services/financing/financing-ai-context';
import { loadFinancingSession, type FinancingDataSource } from '../services/financing/financing-session';
import {
  executeFinancingAction,
  executeFinancingIntent,
  parseFinancingIntent,
  type FinancingIntent
} from '../services/financing/financing-use-cases';
import type {
  FinancingAlertKey,
  FinancingLedgerKey,
  FinancingModalKey,
  FinancingStore,
  FinancingStoreEvent,
  FinancingUploadSource
} from '../types/financing';
import type { BotIntent, BotIntentHelpers, BotRuntimeLike } from '../types/bot';
import { exportTableExcel } from '../utils/table-export';
import '../styles/financing.css';
import { LEDGER_TABS } from './financing-data';

// 上传抽屉及其审阅内核体积较大，仅在用户点击上传时加载，避免拖慢融资看板首屏。
const UploadReviewDrawer = defineAsyncComponent(() => import('../components/upload-review/UploadReviewDrawer.vue'));

/* ---------- 工具 ---------- */
const toastController = useToast();
const toastVisible = computed<boolean>(() => Boolean(toastController.visible.value));
const toastText = computed<string>(() => String(toastController.text.value || ''));
const toast = toastController.show;

/* ---------- Store 创建与上传会话装配 ---------- */
/* 演示数据装配：仅在 URL 带 demo=1 时同步拉取标准数据集并写入 localStorage，
 * 任意浏览器（含未开 CDP 的默认 Chrome）访问 #/financing?demo=1 即可看到完整演示。
 * 用同步 XHR 保证 loadFinancingSession 能立即读到，避免异步时序导致空态。 */
const DEMO_DATASET_URL = '/tests/fixtures/financing/standard-dataset.json';
const DEMO_KEY = 'bon_review_confirmed_dataset_v2_financing';
const isDemoRequested = () => new URLSearchParams(window.location.hash.split('?')[1] || '').get('demo') === '1';

function ensureDemoDataSync(): void {
  if (!isDemoRequested()) return;
  // demo=1 明确表示查看演示数据，允许重灌本地演示快照，确保用户看到最新演示。
  try {
    const request = new XMLHttpRequest();
    request.open('GET', DEMO_DATASET_URL, false); // 同步：确保写入后再装配
    request.send();
    if (request.status !== 200) return;
    localStorage.setItem(DEMO_KEY, request.responseText);
    localStorage.removeItem('bon_financing_snapshot_v3');
    localStorage.removeItem('bon_financing_revision_v3');
    localStorage.removeItem('bon_financing_overrides_v3');
    localStorage.removeItem('bon_review_confirmed_dataset_v3');
  } catch (error) {
    console.error('[FinancingView] 演示数据加载失败：', error);
  }
}

ensureDemoDataSync();
const initialFinancingInputs = loadFinancingSession();
const financingStore: FinancingStore = createFinancingStore({
  model: initialFinancingInputs.model || null,
  dataset: initialFinancingInputs.dataset,
  snapshotId: initialFinancingInputs.snapshotId,
  tabs: LEDGER_TABS,
  lpr: initialFinancingInputs.lpr,
  sourceType: initialFinancingInputs.sourceType,
  today: new Date()
});
const dataSource = ref<FinancingDataSource>(initialFinancingInputs.source);
let unsubscribeFinancingStore: (() => void) | null = null;
let dashboardInited = false;
let dashboardInitEpoch = 0;
let cancelBotSchedule = () => {};
let financingAgentRevision = 1;
let unifiedAgentChatId: string | null = null;
let pendingFinancingInteraction: (Record<string, unknown> & { originalUtterance?: string }) | null = null;

/* ---------- DOM refs（与 v2 id 一一对应） ---------- */
const activeUploadSource = ref<FinancingUploadSource>('sheet');
const uploadDrawerTitleText = ref('上传融资资料');
const uploadDrawerSubtitleText = ref('解析、字段映射与确认均在此完成，完成后返回当前看板');
const botRoot = ref<HTMLElement | null>(null);

const modalOpen = reactive<Record<FinancingModalKey, boolean>>({ detailModal: false, reportModal: false });
const uploadDrawerOpen = ref(false);
const revealed = ref(false);

/** 数据联动层：store 非响应式对象，computed（业务单位清单等）依赖此 ref 随 store 事件重算。 */
const storeTick = ref(0);

/* ---------- F-01 主体筛选（业务单位） ---------- */
/** 从融资台账中提取业务单位清单（去重，忽略未识别主体）。 */
const businessEntities = computed(() => {
  void storeTick.value;
  const seen = new Set<string>();
  const items: Array<{ id: string; name: string }> = [];
  const UNKNOWN = new Set(['未识别主体', '未识别银行', '--', '']);
  const ledgers = financingStore.getState().ledgers;
  Object.values(ledgers).forEach(ledger => {
    (ledger.rows || []).forEach(row => {
      const name = String(row.unit ?? row.entity ?? row.issuer ?? row.creditEntity ?? '').trim();
      if (name && !UNKNOWN.has(name) && !seen.has(name)) {
        seen.add(name);
        items.push({ id: name, name });
      }
    });
  });
  return items;
});
/** 当前选中的业务单位集合；空数组表示全选。 */
const selectedEntities = ref<string[]>([]);

function onEntityFilterChange(ids: string[]): void {
  selectedEntities.value = ids;
  financingStore.setEntityFilter(ids);
  refreshDerivedViews();
  toast(ids.length === businessEntities.value.length || ids.length === 0
    ? '已切换为全部业务单位，全页数据已联动刷新'
    : `已按 ${ids.length} 个业务单位过滤，全页数据已联动刷新`);
}

function openModal(key: FinancingModalKey): void {
  modalOpen[key] = true;
  if (key === 'detailModal') {
    // 打开后 rAF 再挂监听，避免把本次打开点击误判为外部点击。
    requestAnimationFrame(() => document.addEventListener('pointerdown', onPivotOutsidePointerDown, true));
  }
}

function closeModal(key: FinancingModalKey): void {
  if (key === 'reportModal') cancelReportEdit();
  modalOpen[key] = false;
  if (key === 'detailModal') {
    document.removeEventListener('pointerdown', onPivotOutsidePointerDown, true);
  }
}

/* ---------- 台账 ---------- */
const activeLedger = ref<FinancingLedgerKey>('loans');

function handleActiveLedgerChange(ledger: string): void {
  if (['loans', 'bonds', 'others', 'credit', 'repayment', 'products'].includes(ledger)) {
    activeLedger.value = ledger as FinancingLedgerKey;
  }
}

const financingReport = useFinancingReport({
  store: financingStore,
  modalOpen,
  toast,
  getActiveLedger: () => activeLedger.value
});
const {
  reportReady,
  runReportEdit,
  cancelReportEdit,
  parseReportEditIntent,
  getReportText,
  generateReport,
  exportWord,
  exportPdf,
  refreshAfterDataChange
} = financingReport;

/* ---------- F-02 统计卡片 → 明细模态（透视图） ---------- */
let currentAlertKey: FinancingAlertKey = 'nextDate';
const detailTitleText = ref('明细');
const detailSubText = ref('--');
/** 无透视图时平铺明细行 */
const detailRows = ref<string[][]>([]);
const pivotGroups = ref<Array<{ name: string; value: number; percent: number; rows: string[][] }>>([]);
const pivotDimension = ref('');
const expandedGroup = ref('');
const pivotModalEl = ref<HTMLElement | null>(null);

/** 点击弹窗外部（页面其他区域）自动关闭。 */
function onPivotOutsidePointerDown(event: PointerEvent): void {
  if (!modalOpen.detailModal) return;
  const target = event.target as Node | null;
  const root = pivotModalEl.value;
  if (root && target && !root.contains(target)) {
    closeModal('detailModal');
  }
}

function toggleGroup(name: string): void {
  expandedGroup.value = expandedGroup.value === name ? '' : name;
}

function openCardDetail(key: FinancingAlertKey): void {
  currentAlertKey = key;
  const data = financingStore.getAlerts()[key];
  // 响应式状态：弹窗 v-if 渲染后由模板绑定展示（不再依赖 ref DOM 赋值）。
  detailTitleText.value = data.title;
  detailSubText.value = data.sub;
  pivotGroups.value = [];
  pivotDimension.value = '';
  expandedGroup.value = '';
  detailRows.value = data.rows;
  openModal('detailModal');
}

function downloadAlertDetail(): void {
  const data = financingStore.getAlerts()[currentAlertKey];
  exportTableExcel(
    `${data.title.replace(/[\s·]+/g, '')}.xls`,
    ['融资主体', '银行/机构', '类型', '金额(万)', '到期日'],
    data.rows
  );
  toast('明细已导出 Excel');
}

/* ---------- 上传抽屉 ---------- */
function closeFinancingUpload(): void {
  uploadDrawerOpen.value = false;
}

const uploadLabels: Record<FinancingUploadSource, [string, string]> = {
  sheet: ['智能上传融资台账', '自动识别 Excel / CSV 的工作表，按模板匹配并增量合并'],
  contract: ['智能上传贷款合同', '智能抽取合同字段，确认后新增或更新贷款明细'],
  other: ['智能上传其他文件', '智能解析并归档，默认不写入融资台账'],
  lpr: ['智能上传 LPR 文件', '识别 LPR 期限、利率和生效日期，独立更新利率数据'],
  'report-template': ['智能上传报告模板', '解析并归档本公司模板，不写入融资业务台账']
};

function openFinancingUpload(source: FinancingUploadSource): void {
  const [title, subtitle] = uploadLabels[source];
  activeUploadSource.value = source;
  uploadDrawerTitleText.value = title;
  uploadDrawerSubtitleText.value = subtitle;
  uploadDrawerOpen.value = true;
}

function handleFinancingUploadConfirmed(_payload: UploadReviewConfirmedPayload): void {
  closeFinancingUpload();
  void refreshFinancingData();
  toast('上传确认完成，融资台账已原地更新');
}

function handleFinancingUploadError(error: Error): void {
  toast(`上传审阅失败：${error.message}`);
}

/* ---------- 派生视图刷新 ---------- */
function refreshDerivedViews() {
  refreshAfterDataChange();
}

/* ---------- 报告 ---------- */
type ReportEditIntent = { type: 'edit-report'; instruction: string };

function isFinancingIntent(value: unknown): value is FinancingIntent {
  return Boolean(value && typeof value === 'object' && 'type' in value);
}

function isReportEditIntent(value: unknown): value is ReportEditIntent {
  return Boolean(
    value
    && typeof value === 'object'
    && 'type' in value
    && value.type === 'edit-report'
    && 'instruction' in value
    && typeof value.instruction === 'string'
  );
}

function buildFinancingIntents(): BotIntent[] {
  return [{
    test: (text: string) => parseFinancingIntent(text),
    describe: (_text: string, matched: unknown) => {
      if (!isFinancingIntent(matched)) return '确认执行融资管理修改？';
      if (matched.type === 'update-loan-balance') return `将首笔贷款余额更新为 <b>${matched.amountWan} 万元</b>？`;
      if (matched.type === 'update-lpr-rate') return `将${matched.term === 'y1' ? '1 年期' : '5 年期以上'} LPR 更新为 <b>${matched.rate}%</b>？`;
      return `新增 <b>${matched.amountWan} 万元</b>授信额度？`;
    },
    onConfirm: async (_text: string, matched: unknown, helpers: BotIntentHelpers) => {
      if (!isFinancingIntent(matched)) return;
      const result = executeFinancingIntent(financingStore, matched);
      if (result.ok) refreshDerivedViews();
      helpers.reply(result.ok ? `✅ ${result.message}，相关指标已同步刷新。` : `⚠️ ${result.message}`);
    }
  }, {
    test: (text: string) => parseReportEditIntent(text),
    describe: () => '识别为<b>融资报告 AI 改写</b>，先生成候选草案，是否继续？',
    onConfirm: async (_text: string, matched: unknown, helpers: BotIntentHelpers) => {
      if (!isReportEditIntent(matched)) return;
      openModal('reportModal');
      const message = await runReportEdit(matched.instruction);
      helpers.reply(message);
    }
  }];
}

/* ---------- 统一融资 Agent ---------- */
function currentFinancingRevision(): string {
  const source = financingStore.getState().source;
  return `${source.snapshotId || 'financing-empty'}:${financingAgentRevision}`;
}

function resolvedUtterance(text: string): string {
  const value = String(text || '').trim();
  if (!pendingFinancingInteraction?.originalUtterance) return value;
  return `${pendingFinancingInteraction.originalUtterance}；用户补充：${value}`;
}

async function sendFinancingAgentMessage(
  text: string,
  { files = [], runtime }: { files?: File[]; runtime: BotRuntimeLike }
): Promise<unknown> {
  if (files.length) {
    runtime.appendMessage('融资统一 Agent 当前不接收原始文件，请使用页面上的「智能上传」入口。', 'bot');
    return null;
  }
  const utterance = resolvedUtterance(text);
  const stateRevision = currentFinancingRevision();
  const sceneTurn = buildFinancingSceneTurn(financingStore, {
    utterance,
    stateRevision,
    activeLedger: activeLedger.value,
    currentReport: getReportText(),
    pendingInteraction: pendingFinancingInteraction
  });
  const loading = runtime.appendMessage('正在理解当前融资场景…', 'bot');
  try {
    const { chatWithFastGPT } = await import('../services/fastgpt/chat.service');
    // 同一页面会话内复用 FastGPT chatId，保持聊天记录属于同一个 session；刷新/销毁后重新建立。
    if (!unifiedAgentChatId) {
      unifiedAgentChatId = `financing-agent-${Date.now()}-${Math.random().toString(16).slice(2)}`;
    }
    const response = await chatWithFastGPT({
      configKey: 'FASTGPT_UNIFIED_AGENT_CONFIG',
      chatId: unifiedAgentChatId,
      text: JSON.stringify(sceneTurn),
      stream: false,
      detail: true,
      variables: { source: 'financing-unified-agent', sceneId: 'financing' }
    });
    loading.remove();
    const result = parseFinancingSceneResult(response.answer);
    if (!result) {
      runtime.appendMessage(response.answer || '统一 Agent 未返回内容。', 'bot');
      return response;
    }
    if (result.sceneId && result.sceneId !== 'financing') {
      throw new Error(`场景不匹配：${result.sceneId}`);
    }
    if (result.basedOnRevision && result.basedOnRevision !== stateRevision) {
      throw new Error('页面数据已变化，请重新发送本次请求');
    }
    if (result.kind === 'answer' || result.kind === 'unsupported') {
      pendingFinancingInteraction = null;
      runtime.appendMessage(formatFinancingSceneAnswer(result), 'bot');
      return result;
    }
    if (result.kind === 'clarification') {
      pendingFinancingInteraction = {
        ...(result.pendingInteraction || {}),
        originalUtterance: utterance
      };
      runtime.appendMessage(formatFinancingSceneAnswer(result), 'bot');
      return result;
    }
    if (result.kind === 'action_candidate') {
      pendingFinancingInteraction = null;
      handleFinancingActionCandidate(result, runtime);
      return result;
    }
    runtime.appendMessage(result.message || '统一 Agent 返回了未知结果类型。', 'bot');
    return result;
  } catch (error) {
    loading.remove();
    throw error;
  }
}

function handleFinancingActionCandidate(
  result: FinancingSceneResult,
  runtime: BotRuntimeLike
): void {
  if (result.actionId === 'financing.report.rewrite') {
    const instruction = String(result.arguments?.instruction || '').trim();
    if (!instruction) {
      runtime.appendMessage('报告修改要求为空，请重新说明希望如何修改。', 'bot');
      return;
    }
    openModal('reportModal');
    void runReportEdit(instruction).then(message => runtime.appendMessage(message, 'bot'));
    return;
  }
  if (result.actionId !== 'financing.lpr.update_rate') {
    runtime.appendMessage('当前融资页面尚未登记该执行动作。', 'bot');
    return;
  }
  const term = result.arguments?.term;
  const ratePercent = Number(result.arguments?.ratePercent);
  if ((term !== 'y1' && term !== 'y5') || !Number.isFinite(ratePercent)) {
    runtime.appendMessage('LPR 修改候选参数无效，请重新输入。', 'bot');
    return;
  }
  const before = result.preview?.before;
  const termLabel = term === 'y1' ? '1 年期' : '5 年期以上';
  runtime.requestConfirmation({
    description: `将${termLabel} LPR 从 <b>${before ?? '--'}%</b> 调整为 <b>${ratePercent}%</b>？`,
    onConfirm: () => {
      if (result.basedOnRevision && result.basedOnRevision !== currentFinancingRevision()) {
        runtime.appendMessage('页面数据已变化，原修改候选已失效，请重新发起。', 'bot');
        return;
      }
      const actionResult = executeFinancingAction(financingStore, {
        type: 'update-lpr-rate',
        term,
        rate: ratePercent
      });
      if (actionResult.ok) refreshDerivedViews();
      runtime.appendMessage(
        actionResult.ok ? `✅ ${actionResult.message}，相关指标已同步刷新。` : `⚠️ ${actionResult.message}`,
        'bot'
      );
    }
  });
}

/* ---------- AI 悬浮球 ---------- */
const GUESS = [
  '当前XX公司整体的有息负债余额是多少？本月累计到期规模是多少？',
  '未来三个月内有哪些融资即将到期？是否存在集中兑付风险？',
  '当前存量融资的加权平均综合成本率是多少？与LPR基准相比利差如何？',
  '存续的银行承兑汇票和信用证合计占用了多少保证金？敞口余额是多少？',
  '下个月具体哪几天需要支付利息或归还本金？需提前备付多少头寸？',
  '各主要授信银行的授信总额、已用额度和剩余可用额度分别是多少？',
  '目前有哪些融资处于逾期未结清状态？预估罚息金额是多少？',
  '我们为当前融资业务提供了哪些担保措施？担保额度还能支持新增融资吗？'
];
/* 机器人：页面只提供业务回答和动作，注册/挂载/卸载由共享 composable 统一处理。 */
const financingBot = useAgentBot({
  botKey: 'financing',
  root: botRoot,
  autoMount: false,
  getConfig: () => v2BotConfigs.financing,
  buildConfig: (baseConfig) => ({
    ...baseConfig,
    transport: {
      ...baseConfig.transport,
      configKey: 'FASTGPT_UNIFIED_AGENT_CONFIG',
      stream: false,
      detail: true
    },
    // 旧 Chat Runtime 的 variables 仍保留给配置页和兼容调用；统一 Agent 正式输入由 send 中的 SceneTurn 构造。
    variables: (context) => ({
      page: 'financing',
      ...buildFinancingAiContext(
        financingStore,
        typeof context.activeLedger === 'string' ? context.activeLedger : activeLedger.value
      )
    }),
    intents: buildFinancingIntents(),
    quickActions: [
      ...GUESS.map((q) => ({ label: q, type: 'prompt' })),
      { label: '✏️ 利率风险写得更保守', type: 'local', action: 'financing.editReport', params: { instruction: '把利率风险提示写得更保守，并保留所有业务数字' } },
      { label: '✏️ 补充主管复核建议', type: 'local', action: 'financing.editReport', params: { instruction: '在管理建议部分补充主管复核和人工确认建议' } },
      { label: '📖 页面引导', type: 'local', action: 'replayTour' }
    ]
  }),
  send: sendFinancingAgentMessage,
  actions: {
    replayTour: () => '已为你重新打开页面引导。',
    'financing.editReport': async (params) => {
      openModal('reportModal');
      return runReportEdit(params.instruction || params.prompt || '请优化融资报告表达');
    }
  },
  getContext: () => ({ activeLedger: activeLedger.value }),
  onError: (error) => console.error('[FinancingView] 机器人挂载失败：', error)
});

/* ---------- 机器人命令面板（/ 事件清单 → 点击把事件文本放入输入框） ---------- */
const financingCommandPanel = useFinancingCommandPanel({
  store: financingStore,
  runtime: financingBot.runtime,
  generateReport
});
const {
  commandPanel,
  filteredCommands,
  keyboardIndex,
  isActionSelected,
  toggleAction,
  closeCommandPanel,
  bindCommandPanel,
  unbindCommandPanel
} = financingCommandPanel;

/* ---------- 初始化 ---------- */
function disposeDashboard(): void {
  dashboardInitEpoch += 1;
  cancelBotSchedule();
  cancelBotSchedule = () => {};
  dashboardInited = false;
  unbindCommandPanel();
  financingBot.destroy();
  unifiedAgentChatId = null;
  pendingFinancingInteraction = null;
  unsubscribeFinancingStore?.();
  unsubscribeFinancingStore = null;
}

function scheduleFinancingBotMount(epoch: number): void {
  const mount = (): void => {
    cancelBotSchedule = () => {};
    if (epoch !== dashboardInitEpoch || !dashboardInited) return;
    void Promise.resolve(financingBot.mount()).then(() => {
      if (epoch !== dashboardInitEpoch || !dashboardInited) return;
      if (financingBot.runtime.value) bindCommandPanel();
    }).catch(error => {
      if (epoch === dashboardInitEpoch) console.error('[FinancingView] 机器人加载失败：', error);
    });
  };
  let timerId: ReturnType<typeof setTimeout> | undefined;
  const frameId = window.requestAnimationFrame(() => {
    timerId = setTimeout(mount, 300);
  });
  cancelBotSchedule = () => {
    window.cancelAnimationFrame(frameId);
    if (timerId !== undefined) clearTimeout(timerId);
  };
}

/* 完整初始化看板（机器人和派生视图）；图表由 FinancingChartsPanel 自主管理。 */
async function initDashboard(): Promise<void> {
  if (dashboardInited) return;

  const epoch = ++dashboardInitEpoch;
  dashboardInited = true;
  if (!unsubscribeFinancingStore) {
    unsubscribeFinancingStore = financingStore.subscribe((_state: unknown, event: FinancingStoreEvent) => {
      financingAgentRevision += 1;
      pendingFinancingInteraction = null;
      if (event.type === 'lpr-history-update' || event.type === 'report-draft-update') return;
      storeTick.value += 1;
      refreshDerivedViews();
    });
  }
  // 先让看板完成首屏绘制，机器人只负责交互增强，不应阻塞业务数据展示。
  requestAnimationFrame(() => { revealed.value = true; });
  scheduleFinancingBotMount(epoch);
}

/* 无刷新回流：重新读取确认数据 → 重建模型 → store 原地更新 → 重算全部视图。 */
async function refreshFinancingData() {
  const next = loadFinancingSession();
  dataSource.value = next.source;
  financingStore.refreshFromModel(
    next.model || null,
    next.dataset,
    next.sourceType,
    next.lpr,
    next.snapshotId
  );
  if (next.source === 'empty') {
    if (dashboardInited) disposeDashboard();
    return;
  }
  if (dashboardInited) refreshDerivedViews();
  else {
    // 确认事件发生在子组件回调中，先等待看板 v-if 完成挂载再初始化 DOM 和图表。
    await nextTick();
    await initDashboard();
  }
}

onMounted(async () => {
  document.title = '融资管理助手 · 财资智能体';
  // demo 模式：若 setup 时同步加载了演示数据，这里重新装配看板。
  if (isDemoRequested() && localStorage.getItem(DEMO_KEY) && dataSource.value === 'empty') {
    await refreshFinancingData();
  }
  if (dataSource.value === 'empty') {
    requestAnimationFrame(() => { revealed.value = true; });
    return;
  }
  await initDashboard();
  if (!dashboardInited) return;
});

function handleStorageEvent(event: Event): void {
  const storageEvent = event as StorageEvent;
  if (storageEvent.key !== 'bon_review_confirmed_dataset_v2_financing'
    && storageEvent.key !== 'bon_review_confirmed_dataset_v2'
    && storageEvent.key !== financingStore.storageKey) return;
  location.reload();
}

function handleKeydown(event: Event): void {
  const keyboardEvent = event as KeyboardEvent;
  if (keyboardEvent.key === 'Escape' && uploadDrawerOpen.value) closeFinancingUpload();
  if (keyboardEvent.key === 'Escape' && commandPanel.visible) closeCommandPanel();
}

useEventListeners([
  { target: window, type: 'storage', listener: handleStorageEvent },
  { target: document, type: 'keydown', listener: handleKeydown }
]);

onBeforeUnmount(() => {
  document.removeEventListener('pointerdown', onPivotOutsidePointerDown, true);
  financingReport.dispose();
  disposeDashboard();
});
</script>
