<template>
  <div class="bill-page">
    <AgentRail active="bill" />

    <main class="stage">
      <header class="stage-top" data-reveal :class="{ in: revealed }" style="--i:0">
        <div class="agent-title-heading">
          <AgentBackButton label="返回 Agent 列表" />
          <h1 class="display">票据管理助手</h1>
        </div>
        <div class="title-actions bill-actions">
          <!-- 上传/导出/回顶由轨道小工具区上收至页头动作区，避免与层级胶囊拥挤 -->
          <div v-if="!isReadonly" ref="uploadMenuWrap" class="rails-upload-wrap">
            <button class="rails-upload" type="button" :aria-expanded="uploadMenuOpen" @click="toggleUploadMenu">＋ 上传票据</button>
            <div v-if="uploadMenuOpen" class="rails-upload-menu" role="menu">
              <button type="button" role="menuitem" @click="chooseUpload('camera')">拍照 / 扫码</button>
              <button type="button" role="menuitem" @click="chooseUpload('file')">文件上传</button>
              <button type="button" role="menuitem" @click="chooseUpload('ledger')">导入历史台账</button>
            </div>
          </div>
          <button class="ghost-btn" type="button" @click="exportCurrentLedger">导出台账</button>
          <button v-if="!isReadonly" class="ghost-btn" type="button" @click="openManual">手动录入</button>
        </div>
      </header>

      <!-- I6 吸顶层级轨道（ScopeRails 公共组件，规格 §1.1）：父层视图锚点 scrollspy / 子层类型 / 孙层主体 / 孙层到期窗口（预警专属）
           勘探结论见 v3/docs/ux改造/bill-轨道接入-勘探与实施.md -->
      <ScopeRails
        :key="dataSource"
        class="bill-rails"
        :levels="railLevels"
        sticky
        glass
        scrollspy
        :active="railActive"
        :tools="railTools"
        aria-label="票据管理维度导航：视图、票据类型、持票主体与到期窗口"
        @update:active="railActive = $event"
        @change="onRailsChange"
      >
        <!-- B10 快照区三态：数据源 / 状态流转·编辑·录入 dirty / 自动暂存恢复 -->
        <template #snapshot>
          <SnapshotCapsule
            v-if="!isReadonly"
            :status="snapshotStatus"
            :text="snapshotText"
            :detail="snapshotDetail"
            :restore-visible="restoreVisible"
            @restore="onRestoreStash"
            @discard="onDiscardStash"
          />
        </template>
      </ScopeRails>

      <DataStateNotice :source="dataSource" target="bill" :readonly="isReadonly" />

      <template v-if="dataSource !== 'empty'">
        <!-- ① 统计看板 6 卡（锚点 #bill-stats；类型联动：统计随子层过滤） -->
        <div id="bill-stats" class="bill-anchor">
          <BillStatsPanel :store="billStore" :type-filter="activeType" @card-detail="openCardDetail" />
        </div>

        <!-- ② 到期预警条（锚点 #bill-warning；按类型 + 到期窗口参数过滤） -->
        <div id="bill-warning" class="bill-anchor">
          <section v-if="warnings.length" class="panel bill-warning" aria-label="到期预警">
            <div class="bw-head">
              <strong>到期预警</strong>
              <span>阈值 30 天 · 每 5 天重复提醒直至兑付</span>
              <span class="bw-tags">
                <i v-if="overdueWarnings.length" class="bw-tag is-red">逾期 {{ overdueWarnings.length }}</i>
                <i v-if="dueSoonWarnings.length" class="bw-tag is-amber">本月/临近 {{ dueSoonWarnings.length }}</i>
                <i v-if="dueNextWarnings.length" class="bw-tag">下月到期 {{ dueNextWarnings.length }}</i>
              </span>
            </div>
            <ul class="bw-list">
              <li v-for="item in warnings.slice(0, 5)" :key="item.record.__id">
                <button type="button" @click="openRecordDetail(item.record.__id)">
                  <span class="bw-date" :class="{ 'is-red': item.level === 'overdue' }">{{ item.record.dueDate }}</span>
                  <span class="bw-name">{{ item.record.drawerName }}</span>
                  <span class="bw-amount">{{ (item.record.amount / 10000).toLocaleString('zh-CN') }} 万</span>
                  <span class="bw-days" :class="{ 'is-red': item.level === 'overdue' }">
                    {{ item.daysToDue < 0 ? `已逾期 ${-item.daysToDue} 天` : `${item.daysToDue} 天后到期` }}
                  </span>
                </button>
              </li>
            </ul>
          </section>
          <!-- B08 空预警安心态（锚点恒存在，scrollspy 稳定） -->
          <section v-else class="panel bill-warning bill-warning-empty" aria-label="到期预警">
            <div class="bw-head"><strong>到期预警</strong><span>暂无到期预警，全部票据均在安全窗口内</span></div>
          </section>
        </div>

        <!-- ③ 分类台账（锚点 #bill-ledger；横向切片按钮复原：类型 tabs 回到台账面板内原位，@type-change 上抛联动） -->
        <div id="bill-ledger" class="bill-anchor">
          <BillLedgerPanel
            :key="storeTick"
            :store="billStore"
            :active-type="activeType"
            :readonly="isReadonly"
            @detail="openRecordDetail"
            @status="openRecordStatus"
            @edit="openRecordEdit"
          />
        </div>

        <!-- ④ 统计图表（锚点 #bill-charts；类型联动：图表随子层过滤） -->
        <div id="bill-charts" class="bill-anchor">
          <BillChartsPanel :store="billStore" :type-filter="activeType" />
        </div>
      </template>
    </main>

    <!-- 统计卡明细模态 -->
    <div v-if="detailModal.open" class="modal-layer" @pointerdown.self="detailModal.open = false">
      <section class="modal bill-card-modal" role="dialog" aria-modal="true">
        <div class="modal-head">
          <div>
            <h2>{{ detailModal.title }}</h2>
            <p>{{ detailModal.rows.length }} 张票据</p>
          </div>
          <button class="close-btn" type="button" aria-label="关闭" @click="detailModal.open = false">×</button>
        </div>
        <div class="modal-body">
          <div class="ledger-wrap">
            <table class="ledger-table">
              <thead>
                <tr><th>票据号码</th><th style="text-align:right">金额(元)</th><th>到期日</th><th>出票人</th><th>持票主体</th><th>状态</th></tr>
              </thead>
              <tbody>
                <tr v-for="row in detailModal.rows" :key="row.__id">
                  <td class="cell-center mono-cell">{{ row.billNo }}</td>
                  <td class="cell-num">{{ row.amount.toLocaleString('zh-CN') }}</td>
                  <td class="cell-center">{{ row.dueDate }}</td>
                  <td class="cell-center">{{ row.drawerName }}</td>
                  <td class="cell-center">{{ row.holder }}</td>
                  <td class="cell-center">{{ statusLabel(row) }}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
        <div class="modal-foot">
          <button class="soft-btn" type="button" :disabled="!detailModal.rows.length" @click="downloadDetail">下载明细</button>
          <button class="ghost-btn" type="button" @click="detailModal.open = false">知道了</button>
        </div>
      </section>
    </div>

    <!-- 手动录入（兜底方案） -->
    <BillManualModal
      v-if="manualOpen"
      :entities="holderEntities.map(item => item.name)"
      @close="manualOpen = false"
      @confirm="handleManualConfirm"
    />

    <!-- 详情 / 状态流转 / 编辑 -->
    <BillDetailModal
      v-if="recordModal.open"
      :store="billStore"
      :record-id="recordModal.id"
      :mode="recordModal.mode"
      @close="recordModal.open = false"
      @changed="handleRecordChanged"
    />

    <!-- 统一上传审阅抽屉：上传 → 解析 → 文件审核与预览 → 确认 -->
    <UploadReviewDrawer
      v-if="uploadDrawerOpen"
      v-model:open="uploadDrawerOpen"
      target="bill"
      :source="activeUploadSource"
      :title="uploadDrawerTitleText"
      :subtitle="uploadDrawerSubtitleText"
      @confirmed="handleUploadConfirmed"
      @error="handleUploadError"
    />

    <!-- 机器人挂载点 -->
    <div ref="botRoot" data-bot-key="bill"></div>

    <ToastNotice :visible="toastVisible" :text="toastText" />
  </div>
</template>

<script setup lang="ts">
import { computed, defineAsyncComponent, onBeforeUnmount, onMounted, reactive, ref } from 'vue';
import AgentRail from '../components/AgentRail.vue';
import AgentBackButton from '../components/AgentBackButton.vue';
import DataStateNotice from '../components/DataStateNotice.vue';
import ToastNotice from '../components/ToastNotice.vue';
import BillStatsPanel from '../components/bill/BillStatsPanel.vue';
import BillLedgerPanel from '../components/bill/BillLedgerPanel.vue';
import BillChartsPanel from '../components/bill/BillChartsPanel.vue';
import BillManualModal from '../components/bill/BillManualModal.vue';
import BillDetailModal, { type BillDetailMode } from '../components/bill/BillDetailModal.vue';
import ScopeRails from '../components/scope-rails/ScopeRails.vue';
import SnapshotCapsule, { type SnapshotStatus } from '../components/scope-rails/SnapshotCapsule.vue';
import type { ActiveMap, RailsChangePayload, RailsItem, RailsLevel, RailsTools } from '../components/scope-rails/types';
import { useAgentBot } from '../composables/useAgentBot';
import { useReadonlyView } from '../composables/useReadonlyView';
import { useAutoStash } from '../composables/useAutoStash';
import { useEventListeners } from '../composables/useEventListeners';
import { useToast } from '../composables/useToast';
import { registerTerms, type TermEntry } from '../data/term-dict';
import { createBillStore, billLedgerFields, effectiveStatus } from '../services/bill/bill-store';
import { loadBillSession, type BillDataSource } from '../services/bill/bill-session';
import { loadReviewDataset, saveReviewDataset } from '../services/storage/review-dataset-store';
import type { ReviewTable } from '../types/review-dataset';
import { v2BotConfigs } from '../bot/v2-bot-configs';
import type { BillCardKey, BillRecord, BillStore, BillType } from '../types/bill';
import { BILL_STATUS_LABELS, BILL_TYPE_LABELS } from '../types/bill';
import { exportTableExcel } from '../utils/table-export';
import '../styles/base.css';
import '../styles/bill.css';

/* ---------- B15 术语词典补充注册（状态流转词；票据术语银承/商承/财司/贴现/托收/背书转让/到期窗口已在 term-dict 初始登记） ---------- */
registerTerms([
  { term: '持有', brief: '票据尚在持票人手中，未发生背书、贴现、托收等处置；到期未兑付则转为逾期。', category: 'bill' },
  { term: '兑付', brief: '票据到期后由付款人（承兑人）支付票款，票据结清并退出在账口径。', category: 'bill' },
  { term: '逾期', brief: '票据到期日已过且未兑付，需尽快托收或发起催收。', category: 'bill' }
] satisfies TermEntry[]);

/* ---------- 工具 ---------- */
const toastController = useToast();
const toastVisible = computed<boolean>(() => Boolean(toastController.visible.value));
const toastText = computed<string>(() => String(toastController.text.value || ''));
const toast = toastController.show;

/* ---------- 上传确认后的底表兜底（职责分离；粗糙底表定位，同融资标准数据集） ----------
 * 示例数据由上传审阅页「加载示例数据」按钮装载并确认（正式 saveReviewDataset 链路），
 * 本页仅从正式确认数据装配看板，不再有 URL 参数驱动的演示分支。 */

const initialSession = loadBillSession();
const billStore: BillStore = createBillStore({
  records: initialSession.records,
  snapshotId: initialSession.snapshotId,
  sourceType: initialSession.source === 'uploaded' ? 'review-dataset' : 'empty',
  today: initialSession.today
});
const dataSource = ref<BillDataSource>(initialSession.source);
const storeTick = ref(0);
const revealed = ref(false);
const { isReadonly } = useReadonlyView();
const botRoot = ref<HTMLElement | null>(null);

let unsubscribe = billStore.subscribe((_state, event) => {
  storeTick.value += 1;
  // B10：状态流转 / 字段编辑 / 手动录入 → 快照区置 dirty + 自动暂存（刷新可恢复）。
  if (event.type === 'record-add' || event.type === 'record-update' || event.type === 'status-change') {
    autoStash.dirty.value = true;
  }
});

/* ---------- 主体筛选（B01：EntityFilter 浮层 → 孙层参数胶囊，语义等价：空数组 = 全部主体） ---------- */
const holderEntities = computed(() => {
  void storeTick.value;
  const seen = new Set<string>();
  const items: Array<{ id: string; name: string }> = [];
  billStore.getState().records.forEach(record => {
    if (record.holder && !seen.has(record.holder)) {
      seen.add(record.holder);
      items.push({ id: record.holder, name: record.holder });
    }
  });
  return items;
});
const selectedEntities = ref<string[]>([]);

/* ---------- I6 顶部多层轨道：视图 → 票据类型 → 主体 / 到期窗口 ---------- */
const railActive = ref<ActiveMap>({
  view: 'stats',
  type: 'bank',
  entity: ['__all'],
  window: ['overdue', 'due-soon', 'due-next-month']
});

/** 类型由顶部轨道驱动，统计 / 预警 / 台账 / 图表共用同一过滤状态。 */
const activeType = computed<BillType>(() => (railActive.value.type as BillType) || 'bank');
const TYPE_TERM_HINTS: Record<BillType, string> = {
  bank: '银行承兑汇票：由银行承诺到期付款，信用等级高、贴现成本低。',
  commercial: '商业承兑汇票：由企业承兑付款，依赖出票人信用。',
  finance: '财务公司承兑汇票：由企业集团内部金融机构承兑。'
};

const railLevels = computed<RailsLevel[]>(() => {
  void storeTick.value;
  void dataSource.value;
  // 空态：无视图/类型/主体可导航，轨道只保留快照区（避免空 segment 除零）。
  if (dataSource.value === 'empty') return [];
  const entities = holderEntities.value;
  const entityItems: RailsItem[] = [
    { key: '__all', label: `全部主体（${entities.length}）`, tooltip: '显示全部持票主体的票据数据' },
    ...entities.map(item => ({ key: item.id, label: item.name, tooltip: `仅显示「${item.name}」持有的票据` }))
  ];
  const typeItems: RailsItem[] = (Object.keys(BILL_TYPE_LABELS) as BillType[]).map(key => ({
    key,
    label: BILL_TYPE_LABELS[key],
    count: billStore.byType(key).length,
    tooltip: TYPE_TERM_HINTS[key]
  }));
  const windowItems: RailsItem[] = [
    { key: 'overdue', label: `逾期 ${overdueWarnings.value.length}`, tooltip: '已过期未兑付的票据预警' },
    { key: 'due-soon', label: `本月/临近 ${dueSoonWarnings.value.length}`, tooltip: '本月到期或 30 天内到期的票据预警' },
    { key: 'due-next-month', label: `下月到期 ${dueNextWarnings.value.length}`, tooltip: '下月到期的票据预警' }
  ];
  return [
    {
      key: 'view',
      mode: 'segment',
      label: '视图',
      defaultItem: 'stats',
      items: [
        { key: 'stats', label: '统计', tooltip: '票据统计看板 6 卡，点击可下钻明细' },
        { key: 'warning', label: '预警', tooltip: '到期预警：逾期 / 本月临近 / 下月到期' },
        { key: 'ledger', label: '台账', tooltip: '分类台账：银承 / 商承 / 财司各自独立成表' },
        { key: 'charts', label: '图表', tooltip: '按持票主体 / 类型 / 到期月份 / 承兑行汇总' }
      ],
      anchors: ['bill-stats', 'bill-warning', 'bill-ledger', 'bill-charts']
    },
    { key: 'type', mode: 'segment', label: '类型', defaultItem: 'bank', items: typeItems },
    { key: 'entity', mode: 'chips', param: true, label: '主体', items: entityItems },
    {
      key: 'window',
      mode: 'chips',
      param: true,
      label: '窗口',
      parent: { levelKey: 'view', itemKey: 'warning' },
      items: windowItems
    }
  ];
});

/** 轨道事件 → 现有 store 契约（主体过滤 / 窗口过滤，原样保留数据能力）。 */
function onRailsChange(payload: RailsChangePayload): void {
  const { levelKey, itemKey, activeMap } = payload;
  if (levelKey === 'view') {
    // 锚点滚动定位由组件 scrollToAnchor 承担；scrollspy 高亮随滚动。
    return;
  }
  if (levelKey === 'type') {
    toast(`已切换为「${BILL_TYPE_LABELS[itemKey as BillType]}」，台账 / 统计 / 预警 / 图表已联动`);
    return;
  }
  if (levelKey === 'entity') {
    // applyToggle 已完成增删：X' 去掉 __all 即目标集；空集 = 全选（回写 __all，EntityFilter 空数组语义等价）。
    const arr = [...((activeMap.entity as string[]) || [])];
    let ids: string[];
    if (itemKey === '__all') {
      railActive.value = { ...activeMap, entity: ['__all'] };
      ids = [];
    } else {
      const next = arr.filter(key => key !== '__all');
      railActive.value = { ...activeMap, entity: next.length ? next : ['__all'] };
      ids = next.length ? next : [];
    }
    billStore.setEntityFilter(ids);
    selectedEntities.value = ids;
    toast(ids.length === 0
      ? '已切换为全部主体，台账 / 统计 / 预警 / 图表已联动刷新'
      : `已按 ${ids.length} 个主体过滤，全页数据已联动刷新`);
    return;
  }
  if (levelKey === 'window') {
    // applyToggle 已完成增删：X' 即目标集；空集 = 回写全部档位。
    const arr = [...((activeMap.window as string[]) || [])];
    const next = arr.filter(key => key !== '__all');
    railActive.value = { ...activeMap, window: next.length ? next : ['overdue', 'due-soon', 'due-next-month'] };
    toast(next.length ? '到期窗口已调整，预警列表已刷新' : '到期窗口已恢复为全部档位');
  }
}

/* ---------- 预警（按类型 + 到期窗口参数过滤；B03 类型联动 + B01 窗口孙层） ---------- */
const typeFilteredWarnings = computed(() => {
  void storeTick.value;
  const all = billStore.getWarnings();
  const type = activeType.value;
  return type ? all.filter(item => item.record.billType === type) : all;
});
const overdueWarnings = computed(() => typeFilteredWarnings.value.filter(item => item.level === 'overdue'));
const dueSoonWarnings = computed(() => typeFilteredWarnings.value.filter(item => item.level === 'due-soon'));
const dueNextWarnings = computed(() => typeFilteredWarnings.value.filter(item => item.level === 'due-next-month'));
const warnings = computed(() => {
  const windows = railActive.value.window as string[];
  return typeFilteredWarnings.value.filter(item => !windows.length || windows.includes(item.level));
});

/* ---------- B10 快照区三态（SnapshotCapsule + useAutoStash，规格 §1.2） ---------- */
const autoStash = useAutoStash({
  key: 'bon_bill_draft_v3',
  source: () => JSON.stringify({
    snapshotId: billStore.getState().source.snapshotId,
    records: billStore.getState().records,
    today: billStore.getState().today
  }),
  debounce: 2000,
  beforeUnload: true
});

/** 快照更新时间（confirmedAt，上传确认 / 恢复后刷新）。 */
const dataUpdatedAt = ref<string>(initialSession.snapshotId);

function formatUpdatedAt(at: string): string {
  if (!at) return '已确认';
  const date = new Date(at);
  if (Number.isNaN(date.getTime())) return at;
  return `${date.getMonth() + 1} 月 ${date.getDate()} 日 ${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
}

const snapshotStatus = computed<SnapshotStatus>(() => {
  void storeTick.value;
  if (autoStash.dirty.value) return 'dirty';
  return dataSource.value === 'uploaded' ? 'saved' : 'info';
});
const snapshotText = computed(() => {
  void storeTick.value;
  if (autoStash.dirty.value) return '未保存修改';
  return dataSource.value === 'uploaded' ? '业务数据' : '待上传数据';
});
const snapshotDetail = computed(() => {
  void storeTick.value;
  if (autoStash.dirty.value) return '状态流转 / 字段编辑 / 手动录入待暂存';
  if (dataSource.value === 'uploaded') {
    return `基准日 ${billStore.getState().today} · ${formatUpdatedAt(dataUpdatedAt.value)} 更新`;
  }
  return '上传票据影像 / 历史台账后开始管理';
});

/** 刷新后检测到未暂存修改 → 恢复浮层（stashedVersion !== 当前版本）。 */
const restoreVisible = computed(
  () => !autoStash.dirty.value && autoStash.hasStash() && autoStash.stashedVersion.value !== autoStash.currentVersion()
);

function onRestoreStash(): void {
  const record = autoStash.restore();
  if (!record) return;
  try {
    const parsed = JSON.parse(record.payload) as { records: BillRecord[]; today: string };
    billStore.refresh({
      records: parsed.records,
      today: parsed.today,
      sourceType: parsed.records.length ? 'review-dataset' : 'empty'
    });
    dataSource.value = parsed.records.length ? 'uploaded' : 'empty';
    dataUpdatedAt.value = billStore.getState().source.snapshotId;
    selectedEntities.value = [];
    autoStash.discard();
    toast(`已恢复 ${parsed.records.length} 条未保存的票据修改`);
  } catch {
    autoStash.discard();
    toast('暂存数据恢复失败，已放弃');
  }
}

function onDiscardStash(): void {
  autoStash.discard();
}

/* ---------- 页头动作区：上传 / 导出（原轨道小工具区上收，B14）；回顶保留在吸顶轨道，随滚动冻结 ---------- */
const railTools: RailsTools = { backTop: true };

function exportCurrentLedger(): void {
  const type = activeType.value;
  const rows = billStore.byType(type);
  if (!rows.length) {
    toast('当前类型台账暂无数据可导出');
    return;
  }
  // 3 类票据抬头完全一致：按 23 字段（docx 表格 4）导出（原台账脚部下载逻辑上收）。
  const today = billStore.getState().today;
  const headers = billLedgerFields(rows[0], today).map(field => field.label);
  exportTableExcel(
    `${BILL_TYPE_LABELS[type]}台账.xls`,
    headers,
    rows.map(row => billLedgerFields(row, today).map(field => field.value))
  );
  toast(`${BILL_TYPE_LABELS[type]}台账已导出 Excel`);
}

/* ---------- 统计卡明细 ---------- */
const CARD_TITLES: Record<BillCardKey, string> = {
  holdingCount: '持有票据明细',
  holdingAmount: '持有票据明细',
  monthDueCount: '本月到期票据明细',
  monthDueAmount: '本月到期票据明细',
  monthPendingAmount: '本月待兑付票据明细',
  overdueCount: '逾期票据明细'
};
const detailModal = reactive({ open: false, title: '', rows: [] as BillRecord[], kind: 'holdingCount' as BillCardKey });

function openCardDetail(key: BillCardKey): void {
  detailModal.kind = key;
  detailModal.title = CARD_TITLES[key];
  // 与统计卡口径一致：明细行按当前类型过滤（B03 子层联动）。
  const type = activeType.value;
  detailModal.rows = billStore.detailRows(key).filter(row => !type || row.billType === type);
  detailModal.open = true;
}

function statusLabel(record: BillRecord): string {
  return BILL_STATUS_LABELS[effectiveStatus(record, billStore.getState().today)];
}

function downloadDetail(): void {
  const rows = detailModal.rows;
  if (!rows.length) return;
  // 与台账 23 字段列集统一（T9 2-4）：统计卡明细同样按 docx 表格 4 导出，避免旧 6 列残留
  const today = billStore.getState().today;
  const headers = billLedgerFields(rows[0], today).map(field => field.label);
  exportTableExcel(
    `${detailModal.title}.xls`,
    headers,
    rows.map(row => billLedgerFields(row, today).map(field => field.value))
  );
  toast('明细已导出 Excel');
}

/* ---------- 统一上传审阅（文件审核与预览） ---------- */
const UploadReviewDrawer = defineAsyncComponent(() => import('../components/upload-review/UploadReviewDrawer.vue'));
const uploadDrawerOpen = ref(false);
const activeUploadSource = ref('bill');
const uploadDrawerTitleText = ref('上传票据资料');
const uploadDrawerSubtitleText = ref('上传票据影像 / 历史台账，在此完成解析、字段审核与预览，确认后生成台账');

/* B14：上传主入口下拉（拍照/扫码、文件上传、导入历史台账），点击外部关闭。 */
const uploadMenuOpen = ref(false);
const uploadMenuWrap = ref<HTMLElement | null>(null);

function toggleUploadMenu(): void {
  uploadMenuOpen.value = !uploadMenuOpen.value;
}

function chooseUpload(kind: 'camera' | 'file' | 'ledger'): void {
  uploadMenuOpen.value = false;
  openUpload(kind);
}

const uploadLabels: Record<string, [string, string]> = {
  camera: ['拍照 / 扫码上传票据', '拍摄纸质票据或扫描电票二维码，解析审核后生成台账'],
  file: ['文件上传票据', '支持 JPG / PNG / PDF / OFD 及 Excel，单次可多张'],
  ledger: ['导入历史票据台账', '批量导入历史台账 Excel，识别审核后生成台账记录']
};

function openUpload(kind: 'camera' | 'file' | 'ledger'): void {
  const [title, subtitle] = uploadLabels[kind];
  activeUploadSource.value = kind;
  uploadDrawerTitleText.value = title;
  uploadDrawerSubtitleText.value = subtitle;
  uploadDrawerOpen.value = true;
}

function handleUploadConfirmed(): void {
  uploadDrawerOpen.value = false;
  // 确认数据已由上传审阅确认流程写入正式确认数据 key（saveReviewDataset），
  // 直接回流看板，不再用 fixture 覆盖真实数据。
  refreshBillData();
}

function handleUploadError(error: Error): void {
  toast(`上传审阅失败：${error.message}`);
}

/** 无刷新回流：重新读取确认数据 → store 原地更新 → 重算全部视图。 */
function refreshBillData(message = '上传审阅确认完成，票据台账已原地更新'): void {
  const next = loadBillSession();
  dataSource.value = next.source;
  dataUpdatedAt.value = next.snapshotId;
  billStore.refresh({
    records: next.records,
    snapshotId: next.snapshotId,
    sourceType: next.source === 'uploaded' ? 'review-dataset' : 'empty',
    today: next.today
  });
  // 轨道与筛选随数据一起复位（视图回统计、主体全选、窗口全档），并清除旧暂存。
  railActive.value = { view: 'stats', type: 'bank', entity: ['__all'], window: ['overdue', 'due-soon', 'due-next-month'] };
  railActive.value = { ...railActive.value, type: 'bank' };
  selectedEntities.value = [];
  autoStash.discard();
  toast(message);
}

/* ---------- 手动录入（兜底） ---------- */
const manualOpen = ref(false);

function openManual(): void {
  manualOpen.value = true;
}

/** 手动录入记录持久化到 bill 确认数据集（刷新不丢），返回是否成功。 */
function persistManualRecord(record: Omit<BillRecord, '__id' | 'flowLog'>): boolean {
  try {
    const dataset = loadReviewDataset('bill') ?? {
      target: 'bill',
      confirmedAt: new Date().toISOString(),
      files: [],
      tables: [] as ReviewTable[],
      documents: [],
      extractions: { fields: [] }
    };
    const billLedgerTable = dataset.tables.find(table => table.tableId === 'billLedger');
    const table = billLedgerTable ?? { tableId: 'billLedger', sheetName: '票据台账', records: [] as ReviewTable['records'] };
    if (!billLedgerTable) dataset.tables.push(table);
    table.records.push({ ...record, status: record.status || 'holding' });
    saveReviewDataset(dataset);
    return true;
  } catch (error) {
    console.error('[BillView] 手动录入持久化失败：', error);
    return false;
  }
}

function handleManualConfirm(record: Omit<BillRecord, '__id' | 'flowLog'>): void {
  manualOpen.value = false;
  // 空态手动录入：落盘 → 走与上传确认一致的 refresh 回流，dataSource 置 uploaded 让看板真正出现（T9 1-1）
  if (persistManualRecord(record)) {
    refreshBillData('手动录入完成，票据台账已生成并持久化');
  } else {
    // 持久化失败时降级为内存态：本次会话看板仍可用（刷新后丢失）
    billStore.addRecord(record);
    dataSource.value = 'uploaded';
    selectedEntities.value = [];
    toast('手动录入完成（提示：数据未能持久化，刷新后将丢失）');
  }
}

/* ---------- 详情 / 状态 / 编辑 ---------- */
const recordModal = reactive({ open: false, id: '', mode: 'detail' as BillDetailMode });

function openRecord(id: string, mode: BillDetailMode): void {
  recordModal.id = id;
  recordModal.mode = mode;
  recordModal.open = true;
}

function openRecordDetail(id: string): void { openRecord(id, 'detail'); }
function openRecordStatus(id: string): void { openRecord(id, 'status'); }
function openRecordEdit(id: string): void { openRecord(id, 'edit'); }

function handleRecordChanged(message: string): void {
  toast(message);
}

/* ---------- 机器人（本地规则回答，不消耗 FastGPT 额度） ---------- */
function answerBillQuestion(question: string): string {
  const stats = billStore.getStats();
  const text = question.toLowerCase();
  const amountWan = (value: number) => `${(value / 10000).toLocaleString('zh-CN')} 万`;
  if (text.includes('逾期')) {
    const rows = billStore.detailRows('overdueCount');
    if (!rows.length) return '当前没有逾期票据。';
    return `当前逾期票据 ${rows.length} 张：\n${rows.map(row => `· ${row.billNo}｜${row.drawerName}｜${amountWan(row.amount)}｜到期日 ${row.dueDate}`).join('\n')}\n建议逐张确认托收状态并发起催收。`;
  }
  if (text.includes('本月') || text.includes('到期')) {
    const rows = billStore.detailRows('monthDueCount');
    return `本月到期 ${stats.monthDueCount} 张、合计 ${amountWan(stats.monthDueAmount)}，其中待兑付 ${amountWan(stats.monthPendingAmount)}。\n${rows.map(row => `· ${row.dueDate}｜${row.drawerName}｜${amountWan(row.amount)}｜${statusLabel(row)}`).join('\n') || '本月暂无到期票据。'}`;
  }
  if (text.includes('贴现')) {
    const rows = billStore.filteredRecords().filter(record => record.status === 'discounted');
    return `已贴现票据 ${rows.length} 张：\n${rows.map(row => `· ${row.billNo}｜${amountWan(row.amount)}｜贴现日 ${row.discountDate || '--'}｜${row.discountBank || '--'}`).join('\n') || '暂无'} \n需要贴现测算时请提供票面金额、剩余天数与贴现率。`;
  }
  if (text.includes('承兑') || text.includes('集中')) {
    const map = new Map<string, number>();
    billStore.filteredRecords().filter(record => record.status !== 'paid').forEach(record => {
      map.set(record.acceptorName, (map.get(record.acceptorName) || 0) + record.amount);
    });
    const top = [...map.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5);
    return `持有票据承兑人集中度 Top：\n${top.map(([name, value]) => `· ${name}：${amountWan(value)}`).join('\n')}\n商承承兑人建议纳入资信跟踪名单。`;
  }
  if (text.includes('持有') || text.includes('多少')) {
    return `当前持有票据 ${stats.holdingCount} 张、合计 ${amountWan(stats.holdingAmount)}；本月到期 ${stats.monthDueCount} 张 / ${amountWan(stats.monthDueAmount)}；逾期 ${stats.overdueCount} 张。`;
  }
  return '我可以回答票据台账类问题，例如：「本月有哪些票据到期？」「当前逾期票据有哪些？」「已贴现票据明细」「承兑人集中度如何？」';
}

const billBot = useAgentBot({
  botKey: 'bill',
  root: botRoot,
  autoMount: false,
  getConfig: () => v2BotConfigs.bill,
  buildConfig: baseConfig => ({
    ...baseConfig,
    quickActions: [
      { label: '本月有哪些票据到期？', type: 'prompt' },
      { label: '当前逾期票据有哪些？', type: 'prompt' },
      { label: '已贴现票据明细', type: 'prompt' },
      { label: '承兑人集中度如何？', type: 'prompt' },
      { label: '当前持有票据总量？', type: 'prompt' }
    ]
  }),
  send: (text, { runtime }) => {
    const loading = runtime.appendMessage('正在查询票据台账…', 'bot');
    window.setTimeout(() => {
      loading.remove();
      runtime.appendMessage(answerBillQuestion(text), 'bot');
    }, 350);
  },
  onError: error => console.error('[BillView] 机器人挂载失败：', error)
});

/* ---------- 生命周期 ---------- */
function handleKeydown(event: Event): void {
  const keyboardEvent = event as KeyboardEvent;
  if (keyboardEvent.key !== 'Escape') return;
  if (uploadMenuOpen.value) uploadMenuOpen.value = false;
  else if (manualOpen.value) manualOpen.value = false;
  else if (recordModal.open) recordModal.open = false;
  else if (detailModal.open) detailModal.open = false;
}

/** 点击上传下拉外部自动收起。 */
function handleDocClick(event: Event): void {
  if (!uploadMenuOpen.value) return;
  const target = event.target as Node | null;
  if (uploadMenuWrap.value && target && !uploadMenuWrap.value.contains(target)) {
    uploadMenuOpen.value = false;
  }
}

useEventListeners([
  { target: document, type: 'keydown', listener: handleKeydown },
  { target: document, type: 'click', listener: handleDocClick }
]);

onMounted(async () => {
  document.title = '票据管理助手 · 财资智能体';
  requestAnimationFrame(() => { revealed.value = true; });
  if (dataSource.value === 'empty') return;
  window.setTimeout(() => { void billBot.mount(); }, 300);
});

onBeforeUnmount(() => {
  unsubscribe?.();
  billBot.destroy();
});
</script>
