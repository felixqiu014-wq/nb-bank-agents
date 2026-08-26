<template>
  <div class="bill-page">
    <AgentRail active="bill" />

    <main class="stage">
      <div class="title-band" data-reveal :class="{ in: revealed }" style="--i:1">
        <div class="agent-title-stack bill-title-stack">
          <div class="agent-heading-row">
            <AgentBackButton />
            <h1 class="display">票据管理助手</h1>
          </div>
          <!-- 主体筛选（PRD 4.1）：标题下方，多选，台账/统计/预警/图表全联动 -->
          <EntityFilter
            :entities="holderEntities"
            v-model="selectedEntities"
            label="持票主体"
            entity-label="主体"
            placement="top"
            @change="onEntityFilterChange"
          />
        </div>
        <div class="title-actions bill-actions">
          <!-- 录入入口统一走「上传 → 解析 → 审核预览 → 确认」链路（同融资） -->
          <button class="primary-btn" type="button" @click="openUpload('camera')">拍照 / 扫码</button>
          <button class="soft-btn" type="button" @click="openUpload('file')">文件上传</button>
          <button class="ghost-btn" type="button" @click="openManual">手动录入</button>
          <button class="ghost-btn" type="button" @click="openUpload('ledger')">导入历史台账</button>
        </div>
      </div>

      <DataStateNotice :source="dataSource" target="bill" />

      <template v-if="dataSource !== 'empty'">
        <!-- 统计看板 6 卡（可点击查看明细） -->
        <BillStatsPanel :store="billStore" @card-detail="openCardDetail" />

        <!-- 到期预警条 -->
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

        <!-- 分类台账 -->
        <BillLedgerPanel
          :key="storeTick"
          :store="billStore"
          @detail="openRecordDetail"
          @status="openRecordStatus"
          @edit="openRecordEdit"
        />

        <!-- 统计图表 -->
        <BillChartsPanel :store="billStore" />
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
          <button class="soft-btn" type="button" @click="downloadDetail">下载明细</button>
          <button class="ghost-btn" type="button" @click="detailModal.open = false">知道了</button>
        </div>
      </section>
    </div>

    <!-- 手工录入 -->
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
import EntityFilter from '../components/common/EntityFilter.vue';
import DataStateNotice from '../components/DataStateNotice.vue';
import ToastNotice from '../components/ToastNotice.vue';
import BillStatsPanel from '../components/bill/BillStatsPanel.vue';
import BillLedgerPanel from '../components/bill/BillLedgerPanel.vue';
import BillChartsPanel from '../components/bill/BillChartsPanel.vue';
import BillManualModal from '../components/bill/BillManualModal.vue';
import BillDetailModal, { type BillDetailMode } from '../components/bill/BillDetailModal.vue';
import { useAgentBot } from '../composables/useAgentBot';
import { useEventListeners } from '../composables/useEventListeners';
import { useToast } from '../composables/useToast';
import { createBillStore, effectiveStatus } from '../services/bill/bill-store';
import { loadBillSession, type BillDataSource } from '../services/bill/bill-session';
import { v2BotConfigs } from '../bot/v2-bot-configs';
import type { BillCardKey, BillRecord, BillStore } from '../types/bill';
import { BILL_STATUS_LABELS } from '../types/bill';
import { exportTableExcel } from '../utils/table-export';
import '../styles/financing.css';
import '../styles/bill.css';

/* ---------- 工具 ---------- */
const toastController = useToast();
const toastVisible = computed<boolean>(() => Boolean(toastController.visible.value));
const toastText = computed<string>(() => String(toastController.text.value || ''));
const toast = toastController.show;

/* ---------- 明确 demo 参数时加载演示数据 ---------- */
const DEMO_DATASET_URL = '/tests/fixtures/bill/standard-dataset.json';
const DEMO_KEY = 'bon_review_confirmed_dataset_v2_bill';
const isDemoRequested = () => new URLSearchParams(window.location.hash.split('?')[1] || '').get('demo') === '1';

/** 仅在明确进入 demo 模式时写入演示快照，不参与真实上传确认链路。 */
function primeBillFixture(): boolean {
  try {
    const request = new XMLHttpRequest();
    request.open('GET', DEMO_DATASET_URL, false);
    request.send();
    if (request.status !== 200) return false;
    localStorage.setItem(DEMO_KEY, request.responseText);
    return true;
  } catch (error) {
    console.error('[BillView] 底表数据加载失败：', error);
    return false;
  }
}

if (isDemoRequested()) primeBillFixture();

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
const botRoot = ref<HTMLElement | null>(null);

let unsubscribe = billStore.subscribe(() => {
  storeTick.value += 1;
});

/* ---------- 主体筛选 ---------- */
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

function onEntityFilterChange(ids: string[]): void {
  selectedEntities.value = ids;
  billStore.setEntityFilter(ids);
  toast(ids.length === 0 || ids.length === holderEntities.value.length
    ? '已切换为全部主体，台账 / 统计 / 预警 / 图表已联动刷新'
    : `已按 ${ids.length} 个主体过滤，全页数据已联动刷新`);
}

/* ---------- 预警 ---------- */
const warnings = computed(() => {
  void storeTick.value;
  return billStore.getWarnings();
});
const overdueWarnings = computed(() => warnings.value.filter(item => item.level === 'overdue'));
const dueSoonWarnings = computed(() => warnings.value.filter(item => item.level === 'due-soon'));
const dueNextWarnings = computed(() => warnings.value.filter(item => item.level === 'due-next-month'));

/* ---------- 统计卡明细 ---------- */
const CARD_TITLES: Record<BillCardKey, string> = {
  holdingCount: '持有票据明细',
  holdingAmount: '持有票据明细',
  monthDueCount: '本月到期票据明细',
  monthDueAmount: '本月到期票据明细',
  monthPendingAmount: '本月到期票据明细',
  overdueCount: '逾期票据明细'
};
const detailModal = reactive({ open: false, title: '', rows: [] as BillRecord[], kind: 'holdingCount' as BillCardKey });

function openCardDetail(key: BillCardKey): void {
  detailModal.kind = key;
  detailModal.title = CARD_TITLES[key];
  detailModal.rows = billStore.detailRows(key);
  detailModal.open = true;
}

function statusLabel(record: BillRecord): string {
  return BILL_STATUS_LABELS[effectiveStatus(record, billStore.getState().today)];
}

function downloadDetail(): void {
  exportTableExcel(
    `${detailModal.title}.xls`,
    ['票据号码', '金额(元)', '到期日', '出票人', '持票主体', '状态'],
    detailModal.rows.map(row => [row.billNo, row.amount, row.dueDate, row.drawerName, row.holder, statusLabel(row)])
  );
  toast('明细已导出 Excel');
}

/* ---------- 统一上传审阅（文件审核与预览） ---------- */
const UploadReviewDrawer = defineAsyncComponent(() => import('../components/upload-review/UploadReviewDrawer.vue'));
const uploadDrawerOpen = ref(false);
const activeUploadSource = ref('bill');
const uploadDrawerTitleText = ref('上传票据资料');
const uploadDrawerSubtitleText = ref('上传票据影像 / 历史台账，在此完成解析、字段审核与预览，确认后生成台账');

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
  refreshBillData();
}

function handleUploadError(error: Error): void {
  toast(`上传审阅失败：${error.message}`);
}

/** 无刷新回流：重新读取确认数据 → store 原地更新 → 重算全部视图。 */
function refreshBillData(): void {
  const next = loadBillSession();
  dataSource.value = next.source;
  billStore.refresh({
    records: next.records,
    snapshotId: next.snapshotId,
    sourceType: next.source === 'uploaded' ? 'review-dataset' : 'empty',
    today: next.today
  });
  selectedEntities.value = [];
  toast('上传审阅确认完成，票据台账已原地更新');
}

/* ---------- 手工录入 ---------- */
const manualOpen = ref(false);

function openManual(): void {
  manualOpen.value = true;
}

function handleManualConfirm(record: Omit<BillRecord, '__id' | 'flowLog'>): void {
  billStore.addRecord(record);
  manualOpen.value = false;
  toast('已生成台账记录（初始状态：持有），统计看板与图表已更新');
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
  if (manualOpen.value) manualOpen.value = false;
  else if (recordModal.open) recordModal.open = false;
  else if (detailModal.open) detailModal.open = false;
}

useEventListeners([{ target: document, type: 'keydown', listener: handleKeydown }]);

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
