<template>
  <div class="financing-page">
    <!-- 标尺导航 -->
    <AgentRail active="financing" />

    <main class="stage">
      <header class="stage-top" data-reveal :class="{ in: revealed }" style="--i:0">
        <div class="agent-title-heading">
          <AgentBackButton label="返回 Agent 列表" />
          <h1 class="display">融资管理助手</h1>
        </div>
        <div class="stage-top-actions">
          <EntityFilter
            :entities="businessEntities"
            v-model="selectedEntities"
            label="业务单位"
            entity-label="单位"
            placement="right"
            @change="onEntityFilterChange"
          />
          <button v-if="!isReadonly" class="back-upload-btn" type="button" @click="openFinancingUpload('sheet')">＋ 智能上传台账</button>
          <!-- FN-03/FN-13 快照区三态：dirty/暂存/恢复 + 数据快照版本列表（替代原 stage-pill） -->
          <SnapshotCapsule
            v-if="!isReadonly"
            :status="snapshotStatus"
            :text="snapshotText"
            :detail="snapshotDetail"
            :versions="snapshotVersions"
            :restore-visible="restoreVisible"
            @revert="handleVersionRevert"
            @restore="handleRestore"
            @discard="handleDiscard"
          />
        </div>
      </header>

      <DataStateNotice :source="dataSource" target="financing" :readonly="isReadonly" />

      <!-- I5 吸顶层级轨道：模块锚点层（概览/台账/图表/测算 scrollspy）+ 图表期间孙层（parent 条件跳出）+ 导出工具区（FN-04） -->
      <ScopeRails
        v-if="dataSource !== 'empty'"
        class="financing-rails"
        :levels="railLevels"
        sticky
        glass
        scrollspy
        :active="railActive"
        :tools="railTools"
        @update:active="railActive = $event"
        @change="onRailChange"
      />

      <section v-if="dataSource !== 'empty'" class="layout" data-reveal :class="{ in: revealed }" style="--i:2">
        <div class="main-flow">
          <!-- ① 统计卡片（8 卡）+ 预警分析（锚点 #fn-overview） -->
          <div id="fn-overview" class="fin-anchor">
            <FinancingOverviewPanel
              :store="financingStore"
              @card-detail="openCardDetail"
              @alert-detail="openAlertDetail"
            />
          </div>

          <!-- ② 融资管理台账（锚点 #fn-ledger；横向切片按钮复原：8-sheet/字段/币种回到面板内原位） -->
          <div id="fn-ledger" class="fin-anchor">
            <FinancingLedgerPanel
              ref="ledgerPanel"
              :store="financingStore"
              :toast="toast"
              :active-ledger="activeLedger"
              :ledger-view-mode="ledgerViewMode"
              :active-ccy="activeCcy"
            />
          </div>

          <!-- ④～⑥ 图表（锚点 #fn-charts；期间切换回到图表卡内 seg-mini 原位） -->
          <div id="fn-charts" class="fin-anchor">
            <FinancingChartsPanel ref="chartsPanel" :store="financingStore" />
          </div>

          <!-- 利息计算配置已隐藏（分段计息测算引擎暂不上线） -->
          <div id="fn-calculator" class="fin-anchor" v-if="false">
            <InterestCalculatorPanel :basis-days="calcBasis" :head-rule="calcHead" />
          </div>

          <!-- 预警分析（主内容区末尾区块，锚点 #fn-insights；对齐在线 v2 顺序：KPI → 预警小卡 → 台账 → 图表 → 预警分析 → 侧栏） -->
          <div id="fn-insights" class="fin-anchor">
            <FinancingInsightPanel :store="financingStore" />
          </div>

        </div>

        <!-- 右侧栏 -->
        <aside class="side-column" aria-label="数据维护与报告">
          <!-- F-10 综合授信明细（可收起） -->
          <CollapsiblePanel title="授信明细" class="side-card">
            <FinancingCreditPanel :store="financingStore" :toast="toast" :readonly="isReadonly" />
          </CollapsiblePanel>

          <!-- F-11 还款计划明细（默认展开，卡片内直接预览近期还款） -->
          <CollapsiblePanel title="还款计划明细" class="side-card" :default-collapsed="false">
            <FinancingRepaymentPanel
              :store="financingStore"
              :toast="toast"
              :readonly="isReadonly"
              @upload="openFinancingUpload('sheet')"
            />
          </CollapsiblePanel>

          <!-- LPR 利率数据 -->
          <FinancingLprPanel
            :store="financingStore"
            :toast="toast"
            :readonly="isReadonly"
            @upload="openFinancingUpload('lpr')"
          />

          <!-- 贷款合同 -->
          <section class="side-card">
            <h3>贷款合同</h3>
            <div class="side-actions">
              <button v-if="!isReadonly" class="ghost-btn" type="button" @click="openFinancingUpload('contract')">智能上传合同</button>
            </div>
          </section>

          <!-- 其他文件 -->
          <section class="side-card">
            <h3>其他文件</h3>
            <div class="side-actions">
              <button v-if="!isReadonly" class="ghost-btn" type="button" @click="openFinancingUpload('other')">智能上传文件</button>
            </div>
          </section>

          <!-- 报告（I5：导出 Word/PDF 已收敛至吸顶轨道小工具区，FN-04；侧栏保留生成主按钮与上传模版） -->
          <section class="side-card">
            <h3>融资分析报告</h3>
            <div class="side-actions" style="display:grid;grid-template-columns:1fr;gap:8px">
              <button v-if="!isReadonly" class="soft-btn" type="button" @click="openFinancingUpload('report-template')">智能上传报告模版</button>
              <button v-if="!isReadonly" class="primary-btn" type="button" @click="generateReport">一键生成报告</button>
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
      :readonly="isReadonly"
      @close="closeModal('reportModal')"
    />

    <!-- 上传资料抽屉 -->
    <UploadReviewDrawer
      v-if="uploadDrawerOpen && !isReadonly"
      v-model:open="uploadDrawerOpen"
      target="financing"
      :source="activeUploadSource"
      :title="uploadDrawerTitleText"
      :subtitle="uploadDrawerSubtitleText"
      @confirmed="handleFinancingUploadConfirmed"
      @error="handleFinancingUploadError"
    />

    <!-- 机器人命令面板（/ 事件清单 → 点击把事件文本放入输入框）；只读模式下不开放 -->
    <div v-if="commandPanel.visible && !isReadonly" class="financing-cmd">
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
import { computed, defineAsyncComponent, nextTick, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue';
import AgentRail from '../components/AgentRail.vue';
import AgentBackButton from '../components/AgentBackButton.vue';
import EntityFilter from '../components/common/EntityFilter.vue';
import CollapsiblePanel from '../components/common/CollapsiblePanel.vue';
import type { UploadReviewConfirmedPayload } from '../components/upload-review/UploadReviewPanel.vue';
import FinancingLedgerPanel from '../components/financing/FinancingLedgerPanel.vue';
import FinancingOverviewPanel from '../components/financing/FinancingOverviewPanel.vue';
import FinancingInsightPanel from '../components/financing/FinancingInsightPanel.vue';
import DataStateNotice from '../components/DataStateNotice.vue';
import ToastNotice from '../components/ToastNotice.vue';
import { useAgentBot } from '../composables/useAgentBot';
import { useReadonlyView } from '../composables/useReadonlyView';
import { useEventListeners } from '../composables/useEventListeners';
import { useToast } from '../composables/useToast';
import { useFinancingReport } from '../composables/financing/useFinancingReport';
import { useFinancingCommandPanel } from '../composables/financing/useFinancingCommandPanel';
import FinancingChartsPanel from '../components/financing/FinancingChartsPanel.vue';
import InterestCalculatorPanel, { type CalcBasisDays, type CalcHeadRule } from '../components/financing/InterestCalculatorPanel.vue';
import ScopeRails from '../components/scope-rails/ScopeRails.vue';
import type { ActiveMap, RailsLevel, RailsTools } from '../components/scope-rails/types';
import type { FinancingLedgerView } from '../composables/financing/useFinancingLedger';
import type { FinancingInterestPeriod } from '../composables/financing/useFinancingCharts';
import FinancingReportModal from '../components/financing/FinancingReportModal.vue';
import FinancingCreditPanel from '../components/financing/FinancingCreditPanel.vue';
import FinancingLprPanel from '../components/financing/FinancingLprPanel.vue';
import FinancingRepaymentPanel from '../components/financing/FinancingRepaymentPanel.vue';
import SnapshotCapsule, { type SnapshotStatus, type SnapshotVersion } from '../components/scope-rails/SnapshotCapsule.vue';
import { useAutoStash } from '../composables/useAutoStash';
import { createFinancingStore } from '../services/financing/financing-store';
import { localFinancingRepository } from '../services/financing/local-financing-repository';
import { v2BotConfigs } from '../bot/v2-bot-configs';
import {
  buildFinancingAiContext,
  buildFinancingSceneTurn,
  formatFinancingSceneAnswer,
  parseFinancingSceneResult,
  type FinancingSceneResult
} from '../services/financing/financing-ai-context';
import {
  buildFinancingAuditEntry,
  createFinancingConfirmationId,
  financingRevisionVerdict,
  lprActionAuditEntry,
  staleRevisionAuditEntry,
  writeFinancingAudit
} from '../services/financing/financing-real-access';
import { loadFinancingSession, type FinancingDataSource } from '../services/financing/financing-session';
import {
  executeFinancingAction,
  executeFinancingIntent,
  parseFinancingIntent,
  type FinancingIntent
} from '../services/financing/financing-use-cases';
import type {
  FinancingAlertDetail,
  FinancingAlertKey,
  FinancingLedgerKey,
  FinancingModalKey,
  FinancingRow,
  FinancingLprState,
  FinancingStore,
  FinancingStoreEvent,
  FinancingUploadSource
} from '../types/financing';
import type { BotIntent, BotIntentHelpers, BotRuntimeLike } from '../types/bot';
import { exportTableExcel } from '../utils/table-export';
import '../styles/base.css';
import '../styles/financing.css';
import { buildFinancingLedgerTabs } from '../services/financing/financing-ledger-template';

// 7-sheet 台账模版（含债券兼容）：随 buildFinancingLedgerTabs 生成，供 store 装配。
const LEDGER_TABS = buildFinancingLedgerTabs();

// 上传抽屉及其审阅内核体积较大，仅在用户点击上传时加载，避免拖慢融资看板首屏。
const UploadReviewDrawer = defineAsyncComponent(() => import('../components/upload-review/UploadReviewDrawer.vue'));

/* ---------- 工具 ---------- */
const toastController = useToast();
const { isReadonly } = useReadonlyView();
const toastVisible = computed<boolean>(() => Boolean(toastController.visible.value));
const toastText = computed<string>(() => String(toastController.text.value || ''));
const toast = toastController.show;

/* ---------- Store 创建与上传会话装配 ----------
 * 底表读取统一走 review-dataset-store（缓存 → localStorage → IDB 权威链路，loadFinancingSession）：
 * 上传确认 / 示例数据装载 / 融资页合并写入均收口到统一确认数据集 key
 * （bon_review_confirmed_dataset_v3_financing），旧快照 key（bon_financing_snapshot_v3）仅作
 * 迁移期兼容只读源且不覆盖新数据（含外币 forex 台账）；人工修订/报告草稿等非底表状态不入装配。
 * 不再维护任何 URL 参数驱动的演示分支。 */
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
const dataSourceLabel = computed(() => dataSource.value === 'uploaded' ? '业务数据' : '待上传');
let unsubscribeFinancingStore: (() => void) | null = null;

/* ---------- FN-03/FN-13 快照区三态（SnapshotCapsule + useAutoStash） ---------- */
/* 暂存 key 沿用融资页既有前缀族（bon_financing_*），不新增散落 key；
 * 自动暂存内容 = 当前台账行 + LPR 状态，刷新后 stashedVersion 与当前版本不一致时显示恢复浮层。 */
const DRAFT_STORAGE_KEY = 'bon_financing_draft_v3';
const autoStash = useAutoStash({
  key: DRAFT_STORAGE_KEY,
  source: () => JSON.stringify({
    snapshotId: financingStore.getState().source.snapshotId,
    confirmedAt: financingStore.getState().source.confirmedAt,
    ledgers: Object.fromEntries(
      Object.entries(financingStore.getState().ledgers).map(([key, ledger]) => [key, ledger.rows])
    ),
    lpr: financingStore.getState().lpr
  }),
  debounce: 2000,
  beforeUnload: true
});

const snapshotStatus = ref<SnapshotStatus>('info');
const snapshotText = ref('台账看板 · 待上传');
const snapshotDetail = ref('');
const snapshotVersions = ref<SnapshotVersion[]>([]);
const restoreVisible = ref(false);
let savedTimer: number | null = null;

/** 触发 dirty 的编辑类 store 事件（contenteditable 台账、LPR/LIBOR 手工修改等）。 */
const EDIT_EVENT_TYPES = new Set(['update', 'overwrite', 'add', 'remove', 'lpr-edit', 'lpr-update', 'libor-update', 'libor-history-update']);

function formatStamp(iso: string): string {
  if (!iso) return '--';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return String(iso).slice(0, 16).replace('T', ' ');
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const dd = String(date.getDate()).padStart(2, '0');
  const hh = String(date.getHours()).padStart(2, '0');
  const mi = String(date.getMinutes()).padStart(2, '0');
  return `${mm}-${dd} ${hh}:${mi}`;
}

/** FN-13 数据快照版本列表：底表（统一确认数据，store source）+ 人工覆盖（revision_v3）。
 * 底表信息取自 store.source（review-dataset-store 统一链路），不再经 Repository 读历史快照 key。 */
function buildSnapshotVersions(): SnapshotVersion[] {
  const state = financingStore.getState();
  const revision = state.source.snapshotId ? localFinancingRepository.loadRevision(state.source.snapshotId) : null;
  const items: SnapshotVersion[] = [];
  if (state.source.type === 'review-dataset' && state.source.snapshotId) {
    items.push({
      id: `base-${state.source.snapshotId}`,
      label: '确认数据底表',
      at: formatStamp(state.source.confirmedAt),
      type: 'base'
    });
  }
  if (revision) {
    items.push({ id: revision.revisionId, label: '人工编辑覆盖', at: formatStamp(revision.changedAt), type: 'override' });
  }
  const currentId = revision ? revision.revisionId : `base-${state.source.snapshotId || ''}`;
  return items.map(item => ({ ...item, current: item.id === currentId }));
}

/** 信息态：数据快照来源 + 时间（替代原 stage-pill 文案）。 */
function refreshSnapshotInfo(): void {
  const state = financingStore.getState();
  if (state.source.type === 'empty') {
    snapshotStatus.value = 'info';
    snapshotText.value = '台账看板 · 待上传';
    snapshotDetail.value = '';
    snapshotVersions.value = [];
    return;
  }
  snapshotStatus.value = 'info';
  snapshotText.value = `台账看板 · ${dataSourceLabel.value}`;
  snapshotDetail.value = `${formatStamp(state.source.confirmedAt)} 更新`;
  snapshotVersions.value = buildSnapshotVersions();
}

/** FN-03 编辑事件 → dirty 胶囊 + 自动暂存（2s debounce 由 useAutoStash 承担）。 */
function markDirtyFromEdit(): void {
  if (restoreVisible.value) return;
  if (snapshotStatus.value !== 'dirty') {
    snapshotStatus.value = 'dirty';
    snapshotText.value = '未保存修改';
  }
  autoStash.dirty.value = true;
}

/* 暂存完成（dirty → false）且有真实暂存内容 → 「已保存」停留 3s 后淡出回到信息态。 */
watch(() => autoStash.dirty.value, dirty => {
  if (dirty) return;
  if (autoStash.hasStash() && !restoreVisible.value) {
    snapshotStatus.value = 'saved';
    snapshotText.value = '已保存';
    if (savedTimer) clearTimeout(savedTimer);
    savedTimer = window.setTimeout(() => {
      savedTimer = null;
      refreshSnapshotInfo();
    }, 3000);
  }
});

/** 恢复浮层「恢复」：把暂存内容写回修订层（与人工编辑同一持久化通道），重载后数据还原。 */
function handleRestore(): void {
  const record = autoStash.restore();
  restoreVisible.value = false;
  if (!record) return;
  try {
    const payload = JSON.parse(record.payload) as {
      snapshotId?: string;
      confirmedAt?: string;
      ledgers?: Record<string, FinancingRow[]>;
      lpr?: FinancingLprState;
    };
    const state = financingStore.getState();
    localFinancingRepository.saveRevision({
      revisionId: `restore-${Date.now()}`,
      snapshotId: state.source.snapshotId,
      baseRevision: 1,
      sourceConfirmedAt: state.source.confirmedAt,
      changedAt: new Date().toISOString(),
      changedBy: 'local-user',
      reason: '暂存恢复',
      state: {
        ledgers: payload.ledgers ?? {},
        lpr: payload.lpr ?? state.lpr,
        reportDraft: ''
      }
    });
    autoStash.discard();
    toast('已恢复暂存的台账修改');
    location.reload();
  } catch (error) {
    toast(`暂存内容无法恢复：${error instanceof Error ? error.message : String(error)}`);
  }
}

/** 恢复浮层「放弃」/ Esc：清除暂存，保持当前已确认数据。 */
function handleDiscard(): void {
  restoreVisible.value = false;
  autoStash.discard();
  toast('已放弃未保存的修改');
}

/** FN-13 版本回滚：回到底表 = 清除人工覆盖后重载；其他版本给出提示。 */
function handleVersionRevert(versionId: string): void {
  const state = financingStore.getState();
  const snapshotId = state.source.snapshotId;
  const revision = snapshotId ? localFinancingRepository.loadRevision(snapshotId) : null;
  if (versionId === `base-${snapshotId || ''}`) {
    if (revision) {
      localFinancingRepository.clearRevision(snapshotId);
      autoStash.discard();
      toast('已回滚到底表版，页面将重新加载');
      location.reload();
    } else {
      toast('当前已是底表版');
    }
    return;
  }
  if (revision && versionId === revision.revisionId) {
    toast('当前已是该版本');
    return;
  }
  toast('该版本暂不支持单独回滚');
}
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

/* ---------- 台账 / 测算状态源（k1 顶部多层轨道驱动） ---------- */
const activeLedger = ref<FinancingLedgerKey>('loans');
const ledgerViewMode = ref<FinancingLedgerView>('core');
const activeCcy = ref<'local' | 'foreign'>('local');
const calcBasis = ref<CalcBasisDays>('360');
const calcHead = ref<CalcHeadRule>('exclude-end');

const SHEET_TABS = [
  { key: 'products', label: '产品分类' },
  { key: 'loans', label: '流动/项目贷款' },
  { key: 'bills', label: '银承&国内证&保函' },
  { key: 'forex', label: '外币贷款' },
  { key: 'lc', label: '国际证' },
  { key: 'advance', label: '押汇' },
  { key: 'credit', label: '综合授信额度' },
  { key: 'repayment', label: '还款计划明细' }
] as const;
const CALC_DIM_GROUPS: string[][] = [['360', '365'], ['exclude-end', 'include-both-ends']];
const ledgerPanel = ref<InstanceType<typeof FinancingLedgerPanel> | null>(null);
const chartsPanel = ref<InstanceType<typeof FinancingChartsPanel> | null>(null);
const productForeignVisible = computed(() => Boolean(ledgerPanel.value?.foreignVisible));

const railLevels = computed<RailsLevel[]>(() => [
  {
    key: 'module', mode: 'segment', defaultItem: 'overview',
    items: [
      { key: 'overview', label: '概览', tooltip: '预警分析与到期事项' },
      { key: 'ledger', label: '台账', tooltip: '融资管理台账（8 个分表）' },
      { key: 'charts', label: '图表', tooltip: '到期分布 · 利息成本 · 授信分布' }
    ],
    anchors: ['fn-overview', 'fn-ledger', 'fn-charts']
  },
  {
    key: 'ledger-sheet', mode: 'segment', defaultItem: 'loans',
    parent: { levelKey: 'module', itemKey: 'ledger' }, items: SHEET_TABS.map(item => ({ ...item }))
  },
  {
    key: 'ledger-params', mode: 'chips', param: true,
    parent: { levelKey: 'module', itemKey: 'ledger' },
    items: activeLedger.value === 'products'
      ? [
          { key: 'local', label: '本币', tooltip: '本币明细视图' },
          { key: 'foreign', label: '外币', tooltip: '外币明细视图', disabled: !productForeignVisible.value }
        ]
      : [
          { key: 'core', label: '核心字段', tooltip: '仅展示核心列' },
          { key: 'all', label: '全部字段', tooltip: '展示模板全部列' }
        ]
  },
  {
    key: 'period', mode: 'segment', defaultItem: 'month',
    parent: { levelKey: 'module', itemKey: 'charts' },
    items: [
      { key: 'month', label: '月', tooltip: '月度利息成本口径' },
      { key: 'quarter', label: '季', tooltip: '季度利息成本口径' },
      { key: 'half', label: '半年', tooltip: '半年利息成本口径' },
      { key: 'year', label: '年', tooltip: '年度利息成本口径' }
    ]
  },
  {
    key: 'calc-dims', mode: 'chips', param: true,
    parent: { levelKey: 'module', itemKey: 'calculator' },
    items: [
      { key: '360', label: '360 天', tooltip: 'ACT/360 计息天数基准' },
      { key: '365', label: '365 天', tooltip: 'ACT/365 计息天数基准' },
      { key: 'exclude-end', label: '算头不算尾', tooltip: '不含结束日' },
      { key: 'include-both-ends', label: '算头又算尾', tooltip: '含起止两端' }
    ]
  }
]);
const railActive = ref<ActiveMap>({
  module: 'overview', 'ledger-sheet': 'loans', 'ledger-params': ['core'],
  period: 'month', 'calc-dims': ['360', 'exclude-end']
});

/** 导出工具区：收敛侧栏报告卡导出 Word/PDF（FN-04，评审 89/101）。 */
const railTools: RailsTools = {
  export: {
    formats: ['Word', 'PDF'],
    ranges: ['当前报告'],
    onExport: async ({ format }) => {
      if (format === 'PDF') exportPdf();
      else exportWord();
    }
  },
  backTop: true
};

/** 顶部轨道事件 → 台账、图表期间和利息测算状态。 */
function applyChipExclusive(current: string[] | undefined, groups: readonly string[][], itemKey: string): string[] {
  const list = Array.isArray(current) ? current : [];
  const group = groups.find(candidate => candidate.includes(itemKey));
  return group ? [...list.filter(key => !group.includes(key)), itemKey] : list;
}

function onRailChange({ levelKey, itemKey, activeMap }: { levelKey: string; itemKey: string; activeMap: ActiveMap }): void {
  if (levelKey === 'module') {
    const sheet = activeMap['ledger-sheet'];
    if (typeof sheet === 'string') activeLedger.value = sheet as FinancingLedgerKey;
    const ledgerParam = activeMap['ledger-params'];
    if (Array.isArray(ledgerParam) && ledgerParam[0]) {
      if (activeLedger.value === 'products') activeCcy.value = ledgerParam[0] as 'local' | 'foreign';
      else ledgerViewMode.value = ledgerParam[0] as FinancingLedgerView;
    }
    const calc = activeMap['calc-dims'];
    if (Array.isArray(calc)) {
      const basis = calc.find(value => value === '360' || value === '365') || '360';
      const head = calc.find(value => value === 'exclude-end' || value === 'include-both-ends') || 'exclude-end';
      calcBasis.value = basis as CalcBasisDays;
      calcHead.value = head as CalcHeadRule;
      railActive.value = { ...activeMap, 'calc-dims': [basis, head] };
    }
    return;
  }
  if (levelKey === 'ledger-sheet') {
    activeLedger.value = itemKey as FinancingLedgerKey;
    return;
  }
  if (levelKey === 'ledger-params') {
    const next = applyChipExclusive(
      activeMap['ledger-params'] as string[] | undefined,
      activeLedger.value === 'products' ? [['local', 'foreign']] : [['core', 'all']],
      itemKey
    );
    railActive.value = { ...activeMap, 'ledger-params': next };
    if (activeLedger.value === 'products') activeCcy.value = itemKey as 'local' | 'foreign';
    else ledgerViewMode.value = itemKey as FinancingLedgerView;
    return;
  }
  if (levelKey === 'period') {
    chartsPanel.value?.setInterestPeriod(itemKey as FinancingInterestPeriod);
    return;
  }
  if (levelKey === 'calc-dims') {
    const next = applyChipExclusive(activeMap['calc-dims'] as string[] | undefined, CALC_DIM_GROUPS, itemKey);
    railActive.value = { ...activeMap, 'calc-dims': next };
    if (itemKey === '360' || itemKey === '365') calcBasis.value = itemKey as CalcBasisDays;
    else calcHead.value = itemKey as CalcHeadRule;
  }
}

watch(activeLedger, (key, old) => {
  if ((key === 'products') === (old === 'products')) return;
  railActive.value = { ...railActive.value, 'ledger-params': [key === 'products' ? 'local' : 'core'] };
  if (key === 'products') activeCcy.value = 'local';
  else ledgerViewMode.value = 'core';
});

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
const financingReport = useFinancingReport({
  store: financingStore,
  modalOpen,
  toast,
  getActiveLedger: () => activeLedger.value
});

/* ---------- 报告改写 revision-guard 确认链（契约 §7.4 F2 / §4.4） ----------
 * useFinancingReport 内部（modal 输入框 runReportEditFromInput）无法感知本页的
 * revision 上下文，故替换 controller 三个方法统一收口：所有改写入口触发时记录
 * 「草案生成时的 revision」，采纳时做 fail-closed 二次校验 + AiAuditEntry 审计。
 * 采纳 = 人工确认动作；校验失败（stale）不写 Store、不进入快照。 */
let reportDraftBasedOnRevision = '';
const rawRunReportEdit = financingReport.runReportEdit;
const rawRunReportEditFromInput = financingReport.runReportEditFromInput;
const rawAdoptReportEdit = financingReport.adoptReportEdit;
financingReport.runReportEdit = async (instruction: unknown): Promise<string> => {
  reportDraftBasedOnRevision = currentFinancingRevision();
  return rawRunReportEdit(instruction);
};
financingReport.runReportEditFromInput = async (): Promise<void> => {
  reportDraftBasedOnRevision = currentFinancingRevision();
  return rawRunReportEditFromInput();
};
financingReport.adoptReportEdit = (): void => {
  const current = currentFinancingRevision();
  const verdict = financingRevisionVerdict(reportDraftBasedOnRevision, current);
  if (!verdict.ok) {
    // stale：不写 Store、不写 confirm；以 reject 审计记录可解释原因，不冒充成功。
    writeFinancingAudit(buildFinancingAuditEntry({
      kind: 'reject',
      resultId: `report-edit@${reportDraftBasedOnRevision}`,
      confirmationId: createFinancingConfirmationId(),
      basedOnRevision: reportDraftBasedOnRevision,
      before: { reportDraft: financingStore.getReportDraft() },
      reason: `revision 已变化（草案基于 ${reportDraftBasedOnRevision || '空'}，当前 ${current || '空'}），AI 报告修改未采纳（stale），请重新生成`
    }));
    toast('页面数据已变化，AI 修改草案已失效，请重新生成后再采纳。');
    return;
  }
  const before = { reportDraft: financingStore.getReportDraft() };
  const confirmationId = createFinancingConfirmationId();
  rawAdoptReportEdit();
  writeFinancingAudit(buildFinancingAuditEntry({
    kind: 'confirm',
    resultId: `report-edit@${reportDraftBasedOnRevision}`,
    confirmationId,
    basedOnRevision: reportDraftBasedOnRevision,
    before,
    after: { reportDraft: financingStore.getReportDraft() },
    reason: '采纳 AI 报告修改草案'
  }));
};
const {
  runReportEdit,
  cancelReportEdit,
  parseReportEditIntent,
  getReportText,
  generateReport,
  exportWord,
  exportPdf,
  refreshAfterDataChange
} = financingReport;

/* ---------- F-02 统计卡片 → 明细模态（透视图）；到期预警小卡 → 同一弹窗平铺明细 ---------- */
/** 当前弹窗展示的明细数据（卡片 detail 或预警 detail 共用）。 */
let currentDetail: FinancingAlertDetail = { title: '明细', sub: '--', rows: [] };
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

function openCardDetail(key: string): void {
  const cards = financingStore.getFinanceCards();
  const card = cards.find(item => item.key === key);
  if (!card) return;
  currentDetail = card.detail;
  // 响应式状态：弹窗 v-if 渲染后由模板绑定展示（不再依赖 ref DOM 赋值）。
  detailTitleText.value = currentDetail.title;
  detailSubText.value = currentDetail.sub;
  const pivot = card.pivot;
  if (pivot?.groups.length) {
    pivotGroups.value = pivot.groups;
    pivotDimension.value = pivot.dimension;
    expandedGroup.value = '';
    detailRows.value = [];
  } else {
    pivotGroups.value = [];
    pivotDimension.value = '';
    expandedGroup.value = '';
    detailRows.value = currentDetail.rows;
  }
  openModal('detailModal');
}

/** 到期预警小卡 → 打开既有到期明细弹窗（列与在线一致：融资主体/银行/机构/类型/金额/日期）。 */
function openAlertDetail(key: FinancingAlertKey): void {
  const detail = financingStore.getAlerts()[key];
  if (!detail) return;
  currentDetail = detail;
  detailTitleText.value = detail.title;
  detailSubText.value = detail.sub;
  pivotGroups.value = [];
  pivotDimension.value = '';
  expandedGroup.value = '';
  detailRows.value = detail.rows;
  openModal('detailModal');
}

function downloadAlertDetail(): void {
  const data = currentDetail;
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
  contract: ['智能上传贷款合同', 'AI 抽取合同字段，确认后新增或更新贷款明细'],
  other: ['智能上传其他文件', 'AI 解析并归档，默认不写入融资台账'],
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
  const confirmationId = createFinancingConfirmationId();
  const resultId = `lpr-${term}-${ratePercent}@${result.basedOnRevision || 'unknown'}`;
  runtime.requestConfirmation({
    description: `将${termLabel} LPR 从 <b>${before ?? '--'}%</b> 调整为 <b>${ratePercent}%</b>？`,
    onConfirm: () => {
      // 二次 revision 校验（fail-closed：候选基于的 revision 缺失/漂移 → stale）。
      // stale：不执行动作、不写 confirm；以 reject 审计记录可解释原因，不冒充成功。
      const current = currentFinancingRevision();
      const verdict = financingRevisionVerdict(result.basedOnRevision, current);
      if (!verdict.ok) {
        writeFinancingAudit(staleRevisionAuditEntry({
          result,
          resultId,
          confirmationId,
          currentRevision: current,
          actionLabel: 'LPR 更新'
        }));
        runtime.appendMessage('页面数据已变化，原修改候选已失效，请重新发起。', 'bot');
        return;
      }
      const actionResult = executeFinancingAction(financingStore, {
        type: 'update-lpr-rate',
        term,
        rate: ratePercent
      });
      // 仅执行成功才写 confirm（含 after）；执行失败写 reject（含原因，未写入 Store），
      // 且不刷新派生视图。
      writeFinancingAudit(lprActionAuditEntry({
        actionOk: actionResult.ok,
        actionMessage: actionResult.message,
        result,
        resultId,
        confirmationId,
        term,
        ratePercent,
        before
      }));
      if (actionResult.ok) refreshDerivedViews();
      runtime.appendMessage(
        actionResult.ok ? `✅ ${actionResult.message}，相关指标已同步刷新。` : `⚠️ ${actionResult.message}`,
        'bot'
      );
    },
    onCancel: () => {
      writeFinancingAudit(buildFinancingAuditEntry({
        kind: 'reject',
        resultId,
        confirmationId,
        basedOnRevision: result.basedOnRevision,
        before: { term, before },
        reason: `拒绝 LPR 更新候选（${termLabel} ${ratePercent}%）`
      }));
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
      if (event.type === 'report-draft-update') return;
      // FN-03：台账/LPR/LIBOR 编辑事件 → dirty 胶囊 + 自动暂存
      if (EDIT_EVENT_TYPES.has(event.type)) markDirtyFromEdit();
      if (event.type === 'lpr-history-update') return;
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
  // 新数据已确认：旧暂存作废，恢复浮层收起。
  autoStash.discard();
  restoreVisible.value = false;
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
    refreshSnapshotInfo();
    if (dashboardInited) disposeDashboard();
    return;
  }
  refreshSnapshotInfo();
  if (dashboardInited) refreshDerivedViews();
  else {
    // 确认事件发生在子组件回调中，先等待看板 v-if 完成挂载再初始化 DOM 和图表。
    await nextTick();
    await initDashboard();
  }
}

onMounted(async () => {
  document.title = '融资管理助手 · 财资智能体';
  // 先让看板可见，避免 initDashboard 异步链路阻塞 layout 入场（侧栏首次进入不可见）。
  requestAnimationFrame(() => { revealed.value = true; });
  // 数据装配已在 setup 完成（正式确认数据链路），无需重复装配，直接走正式装配。
  if (dataSource.value === 'empty') {
    refreshSnapshotInfo();
    return;
  }
  await initDashboard();
  if (!dashboardInited) return;
  // 刷新后恢复浮层：stashedVersion 与当前版本不一致 → 提示恢复未保存的编辑。
  if (autoStash.stashedVersion.value && autoStash.stashedVersion.value !== autoStash.currentVersion()) {
    restoreVisible.value = true;
  } else {
    refreshSnapshotInfo();
  }
});

function handleStorageEvent(event: Event): void {
  const storageEvent = event as StorageEvent;
  if (storageEvent.key !== 'bon_review_confirmed_dataset_v3_financing'
    && storageEvent.key !== 'bon_review_confirmed_dataset_v3'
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
  if (savedTimer) clearTimeout(savedTimer);
  financingReport.dispose();
  disposeDashboard();
});
</script>
