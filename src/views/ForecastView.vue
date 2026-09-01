<template>
  <div class="forecast-page">
    <AgentRail active="agents" />

    <main class="stage">
      <header class="stage-top" data-reveal :class="{ in: revealed }" style="--i:0">
        <div class="agent-title-heading">
          <AgentBackButton label="返回 Agent 列表" />
          <h1 class="display">资金头寸管理</h1>
        </div>
        <!-- 意见#11：第一行只保留起始日期 + 截止日期（均可修改） -->
        <div class="stage-top-actions">
          <RouterLink v-if="!isReadonly" class="back-upload-btn" :to="{ name: 'upload-review', query: { target: 'forecast' } }">＋ 上传资料</RouterLink>
          <UiDatePicker :model-value="startDateIso" label="起始日期" :width="150" @update:model-value="onStartDateChange" />
          <UiDatePicker :model-value="endDateIso" label="截止日期" :width="150" @update:model-value="onEndDateChange" />
        </div>
      </header>

      <DataStateNotice :source="dataSource" target="forecast" :readonly="isReadonly" />

      <!-- 吸顶层级轨道（FC-01）：父层=视图(综合水位/沙盘推演/底表穿透) → 子层=活动曲线(经营/投资/筹资,parent=综合水位) → 孙层=粒度/周期参数；
           快照区 + 导出统一收口（ScopeRails 公共组件，勘探结论见 forecast-轨道接入-勘探与实施.md） -->
      <ScopeRails
        class="fc-rails"
        :levels="railLevels"
        :tools="railsTools"
        sticky
        glass
        flat
        :active="railActive"
        aria-label="资金预测维度导航：视图、活动曲线、粒度与预测周期"
        @update:active="railActive = $event"
        @change="onRailsChange"
      >
        <template #snapshot>
          <SnapshotCapsule
            v-if="!isReadonly"
            :status="snapshotStatus"
            :text="snapshotText"
            :detail="snapshotDetail"
            :versions="snapshotVersions"
            :restore-visible="restoreVisible"
            @revert="onRevertVersion"
            @restore="onRestoreStash"
            @discard="onDiscardStash"
          />
        </template>
      </ScopeRails>

      <section v-if="dataSource !== 'empty'" class="workspace" data-reveal :class="{ in: revealed }" style="--i:2">
        <div class="main-flow">
          <!-- 结论先行（评审 85/88）：顶部一句结论 + 3 张断言卡（FC-02/03），替代 risk-analysis 一段拼接文本 -->
          <section v-if="riskMetrics" class="panel conclusion-band" aria-label="预测结论">
            <p class="conclusion-lead">
              预计预测期最低水位 <b class="hl">{{ riskMetrics.lowestText }}</b>（<b class="hl">{{ riskMetrics.gapDayText }}</b>）
              <span class="conclusion-tone" :class="lowestBelowSafe ? 'is-risk' : 'is-ok'">{{ lowestBelowSafe ? '低于安全线' : '高于安全线' }}</span>
            </p>
            <div class="assert-grid">
              <article v-for="card in assertCards" :key="card.key" class="assert-card">
                <div class="assert-head">
                  <span class="assert-no">{{ card.no }}</span>
                  <h3>{{ card.title }}</h3>
                  <span class="assert-conf" :class="`is-${card.confidence.level}`" :title="card.confidence.label">
                    <i aria-hidden="true"></i>{{ card.confidence.level === 'confirmed' ? '已确认' : '待确认' }}
                  </span>
                </div>
                <p class="assert-conclusion">
                  <template v-for="(seg, index) in card.conclusion" :key="index">
                    <b v-if="seg.hl" class="hl">{{ seg.t }}</b><template v-else>{{ seg.t }}</template>
                  </template>
                </p>
                <details class="assert-evidence">
                  <summary><span class="expand-btn"></span> 依据</summary>
                  <ul>
                    <li v-for="(line, lineIndex) in card.evidence" :key="lineIndex">{{ line }}</li>
                  </ul>
                </details>
              </article>
            </div>
          </section>

          <!-- ① KPI 卡（标题带「当前」，释义化，无趋势数字） -->
          <section id="fc-kpi" class="panel-ink kpi-band" aria-label="核心资金指标">
            <div class="kpi-cell">
              <div class="kpi-title">当前银行余额 <GlossTooltip term="即期流动性" variant="icon" /></div>
              <div class="kpi-value">{{ kpiBankBalance }}<i>万元</i></div>
            </div>
            <div class="kpi-cell">
              <div class="kpi-title">当前已批未提授信 <GlossTooltip term="已批未提授信" variant="icon" /></div>
              <div class="kpi-value">{{ kpiAvailableCredit }}<i>万元</i></div>
            </div>
            <div class="kpi-cell">
              <div class="kpi-title">当月累计应收账款 <GlossTooltip term="当月累计应收账款" variant="icon" /></div>
              <div class="kpi-value">{{ kpiMonthlyReceivable }}<i>万元</i></div>
            </div>
            <div class="kpi-cell">
              <div class="kpi-title">当前票据资产存量 <GlossTooltip term="票据资产存量" variant="icon" /></div>
              <div class="kpi-value">{{ kpiBillAssets }}<i>万元</i></div>
            </div>
          </section>

          <!-- ② 主图 BI（周粒度：流入/流出柱 + 期末折线 + 安全线） -->
          <section class="panel chart-card" aria-label="资金流入流出与综合水位">
            <div class="chart-head">
              <div>
                <h2>资金流入流出与综合水位</h2>
                <p>单位：万元 · 点击节点穿透当日底表依据</p>
              </div>
            </div>
            <div class="chart-body"><div class="chart-box" ref="mainChartEl"></div></div>
            <!-- 主图动作区（FC-06 恢复）：一键下载当期全量现金流明细，按纵向工作流归位主图卡 foot（原 chart-foot） -->
            <div class="chart-foot">
              <button class="soft-btn" type="button" data-test="forecast-main-download" @click="runDetailExport('xlsx')">一键下载</button>
            </div>
          </section>

          <!-- ③ 细分图 ×3（流入/流出柱 + 差值折线） -->
          <div class="sub-grid">
            <section id="fc-sub-op" class="panel chart-card">
              <div class="chart-head"><div><h2>经营活动</h2></div></div>
              <div class="chart-body"><div class="chart-box-sub" ref="subOperatingEl"></div></div>
            </section>
            <section id="fc-sub-iv" class="panel chart-card">
              <div class="chart-head"><div><h2>投资活动</h2></div></div>
              <div class="chart-body"><div class="chart-box-sub" ref="subInvestingEl"></div></div>
            </section>
            <section id="fc-sub-fn" class="panel chart-card">
              <div class="chart-head"><div><h2>筹资活动</h2></div></div>
              <div class="chart-body"><div class="chart-box-sub" ref="subFinancingEl"></div></div>
            </section>
          </div>

          <!-- ④ 风险预警五要素平铺 + AI 预警分析 -->
          <section class="panel" aria-label="风险预警">
            <div class="chart-head">
              <div>
                <h2>风险预警</h2>
              </div>
            </div>
            <div class="panel-pad" style="padding:12px 18px 18px">
              <div class="risk-strip">
                <div class="risk-cell is-warn"><span class="rc-label">最低水位</span><span class="rc-value">{{ rcLowest }}</span></div>
                <div class="risk-cell"><span class="rc-label">低位持续</span><span class="rc-value">{{ rcLowDays }}</span></div>
                <div class="risk-cell is-warn"><span class="rc-label">银行余额占可用头寸比</span><span class="rc-value">{{ rcBankShare }}</span></div>
                <div class="risk-cell" :class="{ 'is-danger': rcCreditShare !== '--' && rcCreditShare !== '0.0%' }"><span class="rc-label">可用授信占头寸比</span><span class="rc-value">{{ rcCreditShare }}</span></div>
                <div class="risk-cell"><span class="rc-label">缺口日</span><span class="rc-value">{{ rcGapDay }}</span></div>
              </div>
              <!-- 结论已上移为断言卡（FC-03），原 risk-analysis 一段文本移除 -->
            </div>
          </section>
        </div>

        <!-- 侧栏 -->
        <aside class="side-column">
          <!-- 沙盘推演区 -->
          <section id="fc-sandbox" class="side-card" aria-label="沙盘推演">
            <h3>沙盘推演 <span class="h-sub">SIMULATION</span></h3>
            <div class="cond-zone">
              <div v-if="!conds.length" class="cond-empty">暂无变动条件。点击「+ 手工调整」或通过 AI 球对话录入。</div>
              <span v-for="cond in conds" :key="cond.id" class="cond-chip">
                {{ typeLabel(cond.type) }} · {{ cond.item }} <b>{{ cond.sign === 1 ? '+' : '-' }}{{ fmtWan(cond.amount) }}万</b> @{{ cond.date.slice(5) }}
                <button v-if="!isReadonly" class="chip-x" type="button" aria-label="删除条件" @click="removeCond(cond.id)">×</button>
              </span>
            </div>
            <div v-if="!isReadonly" class="sandbox-actions">
              <button class="ghost-btn" type="button" @click="openCondModal">+ 手工调整</button>
              <button class="primary-btn" type="button" @click="runSimulation">沙盘推演</button>
              <button class="soft-btn wide" type="button" :disabled="!canOverwrite" @click="overwriteBaseline">一键覆盖为新基线</button>
            </div>
            <div class="history-list">
              <div v-if="!history.length" class="history-item"><span class="hi-meta">暂无覆盖记录 · 当前为初始基线</span></div>
              <template v-else>
                <div v-if="!isReadonly" class="history-item"><span class="hi-meta">修改历史（删除即重算基线）</span></div>
                <div v-for="(item, index) in history" :key="item.id" class="history-item">
                  <span>#{{ index + 1 }} {{ item.conds.map(c => c.item).join('、') }} <span class="hi-meta">{{ item.timeText }}</span></span>
                  <button v-if="!isReadonly" class="hi-x" type="button" :aria-label="'删除该历史'" @click="removeHistory(item.id)">×</button>
                </div>
              </template>
            </div>
          </section>

          <!-- 风险预警列表 -->
          <section class="side-card">
            <h3>预警事项</h3>
            <div class="risk-list">
              <div v-for="(item, index) in riskItems" :key="index" class="risk-item">
                <span class="ri-dot" :style="{ background: item[0] }"></span><span>{{ item[1] }}</span>
              </div>
            </div>
          </section>
        </aside>
      </section>
    </main>

    <!-- 底表穿透模态 -->
    <div v-if="detailModalOpen" class="modal-layer">
      <section class="modal" role="dialog" aria-modal="false">
        <div class="modal-head">
          <div>
            <h2>预测节点底表穿透</h2>
            <p>{{ detailSub }}</p>
          </div>
          <button class="x-btn" type="button" aria-label="关闭" @click="closeDetailModal">×</button>
        </div>
        <div class="modal-body">
          <table class="detail-table">
            <thead><tr><th>类型</th><th>底表事项</th><th>金额(万)</th><th>依据</th></tr></thead>
            <tbody>
              <tr v-for="(row, index) in detailRows" :key="index">
                <td>{{ row[0] }}</td><td>{{ row[1] }}</td><td class="num">{{ fmtWan(row[2]) }}</td><td>{{ row[3] }}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <div class="modal-foot">
          <!-- 底表穿透模态内一键下载（复用 runDetailExport('xlsx')：全量明细/去重/空明细兜底/Toast 行为不变） -->
          <button class="soft-btn" type="button" data-test="forecast-detail-download" @click="runDetailExport('xlsx')">一键下载</button>
        </div>
      </section>
    </div>

    <!-- 手工调整弹窗 -->
    <div v-if="condModalOpen" class="modal-layer">
      <section class="modal" role="dialog" aria-modal="false" style="width:min(440px,calc(100vw - 48px))">
        <div class="modal-head">
          <div>
            <h2>手工调整</h2>
            <p>录入一项现金流变动；细项不填时自动补为「人工增补」</p>
          </div>
          <button class="x-btn" type="button" aria-label="关闭" @click="closeCondModal">×</button>
        </div>
        <div class="modal-body">
          <div class="form-grid">
            <div class="form-row">
              <UiSelect v-model="condForm.type" label="类型" :options="conditionTypeOptions" :width="404" />
            </div>
            <div class="form-row">
              <label>细项（选填）</label>
              <input v-model="condForm.item" type="text" placeholder="如：供应商A货款 / 租金 / 理财购买" />
              <span class="form-hint">不填将自动补为「人工增补」</span>
            </div>
            <div class="form-row">
              <label>金额（万元）</label>
              <input v-model="condForm.amount" type="number" min="0" step="10" placeholder="如：100" />
            </div>
            <div class="form-row"><UiDatePicker v-model="condForm.date" label="时间" :width="178" /></div>
          </div>
        </div>
        <div class="modal-foot">
          <button class="ghost-btn" type="button" @click="closeCondModal">取消</button>
          <button class="primary-btn" type="button" @click="confirmCond">确认录入</button>
        </div>
      </section>
    </div>

    <div class="toast" :class="{ show: toastVisible }">{{ toastText }}</div>

    <!-- 统一机器人挂载点（src/bot 唯一 runtime） -->
    <div ref="botRoot" data-bot-key="forecast"></div>
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, reactive, ref } from 'vue';
import { RouterLink } from 'vue-router';
import AgentRail from '../components/AgentRail.vue';
import AgentBackButton from '../components/AgentBackButton.vue';
import UiDatePicker from '../components/ui/UiDatePicker.vue';
import UiSelect from '../components/ui/UiSelect.vue';
import { v2BotConfigs } from '../bot/v2-bot-configs';
import DataStateNotice from '../components/DataStateNotice.vue';
import ScopeRails from '../components/scope-rails/ScopeRails.vue';
import SnapshotCapsule, { type SnapshotStatus, type SnapshotVersion } from '../components/scope-rails/SnapshotCapsule.vue';
import GlossTooltip from '../components/scope-rails/GlossTooltip.vue';
import { useAutoStash } from '../composables/useAutoStash';
import { useReadonlyView } from '../composables/useReadonlyView';
import { registerTerms, FORECAST_TERMS } from '../data/term-dict';
import { buildAssertionCards, type AssertionCard } from '../components/forecast/forecast-assertions';
import { ensureEcharts, ensureXLSX } from '../utils/vendor-loader';
import { escapeHtml } from '../utils/text';
import { loadForecastSession } from '../services/forecast/forecast-session';
import {
  addDays, aggregate, applyConds, buildOriginal, buildRiskListItems, canOverwriteConditions,
  computeRiskMetrics, defaultConditionDate, diso, fmtWan, formatRatio, historyConds,
  normalizeCondition, typeLabel, validateSandboxCondition,
  type ForecastRiskListItem, type ForecastRiskMetrics
} from '../services/forecast/forecast-calc';
import {
  buildForecastAiContext, detectForecastIntent,
  type ForecastIntent
} from '../services/forecast/forecast-ai-context';
import type {
  ForecastCondition, ForecastConditionType, ForecastDaily, ForecastDataSource,
  ForecastGranularity, ForecastHistoryEntry, ForecastModel, ForecastPeriod,
  ForecastSessionInputs
} from '../services/forecast/forecast-types';
import type { ActiveMap, RailsChangePayload, RailsLevel, RailsTools } from '../components/scope-rails/types';
import type { BotIntent, BotIntentHelpers } from '../types/bot';
import '../styles/forecast.css';

// 轨道胶囊 tooltip 与 KPI ⓘ 共用同一术语词典（FC-10，registerTerms 幂等）。
registerTerms(FORECAST_TERMS);

/* ---------- 工具（fmt/dstr/typeLabel 等下沉至 services/forecast/forecast-calc） ---------- */

const { isReadonly } = useReadonlyView();
const revealed = ref(false);
const toastVisible = ref(false);
const toastText = ref('已更新');
let toastTimer: ReturnType<typeof setTimeout> | null = null;
function toast(msg: string): void {
  toastText.value = msg;
  toastVisible.value = true;
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { toastVisible.value = false; }, 2200);
}

/* ---------- 数据模型（装配下沉至 services/forecast/forecast-session） ---------- */
const initialForecastSession: ForecastSessionInputs = loadForecastSession();
const forecastModel: ForecastModel | null = initialForecastSession.model;
const dataSource: ForecastDataSource = initialForecastSession.source;

const SAFE_LINE: number = forecastModel?.safeLine || 0;
const OPENING: number = forecastModel?.bankBalance || 0;
const INITIAL_START: string = forecastModel?.balanceDate || forecastModel?.events?.map(event => event.date).filter(Boolean).sort()[0] || '';

/* ---------- KPI ---------- */
const kpiBankBalance = ref('--');
const kpiAvailableCredit = ref('--');
const kpiMonthlyReceivable = ref('--');
const kpiBillAssets = ref('--');
const rcBankShare = ref('--');
const rcCreditShare = ref('--');

function renderSourceKpis(): void {
  if (!forecastModel) return;
  kpiBankBalance.value = fmtWan(forecastModel.bankBalance);
  kpiAvailableCredit.value = fmtWan(forecastModel.availableCredit);
  kpiMonthlyReceivable.value = fmtWan(forecastModel.monthlyReceivable);
  kpiBillAssets.value = fmtWan(forecastModel.billAssets);
  rcBankShare.value = formatRatio(forecastModel.bankBalanceShare);
  rcCreditShare.value = formatRatio(forecastModel.creditShare);
}

/* ---------- 全局状态（派生计算下沉至 services/forecast/forecast-calc） ---------- */
/** 页面响应式状态：日期区间 / 粒度 / 日流水 / 沙盘条件与历史 / 模拟盘开关。 */
interface ForecastPageState {
  start: Date;
  days: number;
  gran: ForecastGranularity;
  original: ForecastDaily[];
  history: ForecastHistoryEntry[];
  conds: ForecastCondition[];
  simulatedOn: boolean;
  selectedDay: ForecastPeriod | null;
}

const state = reactive<ForecastPageState>({
  start: (() => {
    const d = INITIAL_START ? new Date(`${INITIAL_START}T00:00:00`) : new Date();
    d.setHours(0, 0, 0, 0);
    return d;
  })(),
  days: 84,
  gran: 'week',
  original: [],
  history: [],
  conds: [],
  simulatedOn: false,
  selectedDay: null
});

state.original = buildOriginal(state.start, state.days, forecastModel);
renderSourceKpis();

/* ---------- 层级轨道（ScopeRails，FC-01/07）：父层=视图(综合水位/沙盘推演/底表穿透) → 子层=活动曲线(经营/投资/筹资, parent=综合水位) → 孙层=粒度/周期
 * 勘探结论：三视角共用同一数据页（父层=视角导航，非三套独立内容）；活动曲线仅综合水位下有细分图（parent 契约）；
 * 粒度上收主图 .seg-mini（FC-07）；周期档位胶囊 + 头部精确日期输入双向同步。 */
const railActive = ref<ActiveMap>({ scope: 'water', activity: 'op', gran: ['week'], cycle: ['84'] });

const railLevels = computed<RailsLevel[]>(() => {
  if (!forecastModel) return [];
  const dayText = (date: Date): string => diso(date).slice(5).replace('-', '/');
  return [
    {
      key: 'scope',
      mode: 'segment',
      label: '视图',
      defaultItem: 'water',
      items: [
        { key: 'water', label: '综合水位', tooltip: 'KPI、主图与三张活动曲线（经营/投资/筹资），默认视图' },
        { key: 'sandbox', label: '沙盘推演', tooltip: '侧栏条件区与模拟盘（金色虚线），满意后可一键覆盖为新基线' },
        { key: 'drill', label: '底表穿透', tooltip: '从水位节点下钻到当日底表明细（模态视图）' }
      ],
      anchors: ['fc-kpi', 'fc-sandbox', '']
    },
    {
      key: 'activity',
      mode: 'segment',
      label: '活动',
      parent: { levelKey: 'scope', itemKey: 'water' },
      defaultItem: 'op',
      items: [
        { key: 'op', label: '经营', tooltip: '经营活动现金流曲线（流入/流出/差值）' },
        { key: 'iv', label: '投资', tooltip: '投资活动现金流曲线（流入/流出/差值）' },
        { key: 'fn', label: '筹资', tooltip: '筹资活动现金流曲线（流入/流出/差值）' }
      ],
      anchors: ['fc-sub-op', 'fc-sub-iv', 'fc-sub-fn']
    },
    {
      key: 'gran',
      mode: 'chips',
      param: true,
      label: '粒度',
      items: [
        { key: 'day', label: '日' },
        { key: 'week', label: '周' },
        { key: 'month', label: '月' }
      ]
    },
    {
      key: 'cycle',
      mode: 'chips',
      param: true,
      label: '周期',
      items: [
        { key: '84', label: `近 84 天 · ${dayText(state.start)}→${dayText(addDays(state.start, 84))}` },
        { key: '180', label: `近 180 天 · ${dayText(state.start)}→${dayText(addDays(state.start, 180))}` }
      ]
    }
  ];
});

/** 按 state.days 归一化周期档位选中态（84→84 档、180→180 档、其他→清空）。 */
function syncCycleSelection(): void {
  const days = state.days;
  const key = days === 180 ? '180' : days === 84 ? '84' : '';
  railActive.value = { ...railActive.value, cycle: key ? [key] : [] };
}

/** 轨道事件 → 现有 state/render 契约（只响应事件，不维护轨道内部状态）。 */
function onRailsChange(payload: RailsChangePayload): void {
  const { levelKey, itemKey, activeMap } = payload;
  if (levelKey === 'scope') {
    if (itemKey === 'sandbox') {
      document.getElementById('fc-sandbox')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      return;
    }
    if (itemKey === 'drill') {
      const periods = lastPeriods.value;
      if (!periods || !periods.length) { toast('图表数据尚未就绪，请稍候'); return; }
      const lowest = periods.reduce((min, period) => (period.ending < min.ending ? period : min), periods[0]);
      openDetail(lowest);
      return;
    }
    document.getElementById('fc-kpi')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    return;
  }
  if (levelKey === 'gran') {
    // param 多选 → 页面受控为单选语义：取最后点击项；取消时保持当前粒度
    const arr = Array.isArray(activeMap[levelKey]) ? activeMap[levelKey] : [];
    const key = arr.length ? arr[arr.length - 1] : state.gran;
    railActive.value = { ...activeMap, [levelKey]: [key] };
    if (key !== state.gran) setGran(key as ForecastGranularity);
    return;
  }
  if (levelKey === 'cycle') {
    const arr = Array.isArray(activeMap[levelKey]) ? activeMap[levelKey] : [];
    const key = arr.length ? arr[arr.length - 1] : '84';
    railActive.value = { ...activeMap, [levelKey]: [key] };
    const days = key === '180' ? 180 : 84;
    if (days !== state.days) {
      state.days = days;
      state.original = buildOriginal(state.start, state.days, forecastModel);
      renderAll();
      syncCycleSelection();
      toast(`预测周期已调整为近 ${days} 天`);
    }
    return;
  }
  // activity（经营/投资/筹资）：平滑滚动由组件 scrollToAnchor（anchors 配置）处理
}

/** 小工具区：轨道仅保留回顶（锚点导航辅助）；导出已按纵向工作流归位主图 foot 与底表穿透模态 foot（FC-06 恢复）。 */
const railsTools = computed<RailsTools>(() => {
  if (dataSource === 'empty') return {};
  return { backTop: true };
});

/* ---------- ECharts ---------- */
const INK = '#222735', GOLD = '#FF8503', UP = '#16B33C', DOWN = '#F24B44', RISK = '#F24B44', MUTE = '#707684';
const axisText = { color: MUTE, fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, "Noto Sans", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif', fontSize: 10 };

/** ECharts tooltip formatter 参数的最小契约（vendor.d.ts 内部接口未导出，页面内联）。 */
interface TooltipParam {
  axisValueLabel?: string;
  name?: string;
  value?: unknown;
  marker?: string;
  seriesName?: string;
}

function formatCompactAxisTooltip(params: TooltipParam | TooltipParam[] = []): string {
  const items = Array.isArray(params) ? params : [params];
  const title = items[0]?.axisValueLabel || items[0]?.name || '';
  const rows = items.map(item => {
    const value = Number(item.value ?? 0);
    return `
      <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;margin-top:4px;">
        <span style="display:inline-flex;align-items:center;gap:5px;min-width:0;color:#5f6675;">${item.marker || ''}<b style="font-weight:500;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escapeHtml(item.seriesName || '')}</b></span>
        <strong style="flex:0 0 auto;color:#222735;font-family:monospace;">${Number.isFinite(value) ? value.toLocaleString('zh-CN') : escapeHtml(String(item.value ?? ''))}</strong>
      </div>
    `;
  }).join('');
  return `<div style="min-width:150px;max-width:220px;padding:2px 0;"><div style="margin-bottom:5px;color:#222735;font-weight:700;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escapeHtml(title)}</div>${rows}</div>`;
}

function compactAxisTooltip(axisPointer: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    trigger: 'axis',
    axisPointer,
    confine: true,
    appendToBody: true,
    className: 'ec-tooltip',
    backgroundColor: 'rgba(255,255,255,.98)',
    borderColor: 'rgba(34,39,53,.14)',
    borderWidth: 1,
    padding: [8, 10],
    extraCssText: 'max-width:240px;white-space:normal;box-shadow:0 14px 34px -22px rgba(34,39,53,.45);border-radius:4px;',
    formatter: formatCompactAxisTooltip
  };
}

const mainChartEl = ref<HTMLElement | null>(null);
const subOperatingEl = ref<HTMLElement | null>(null);
const subInvestingEl = ref<HTMLElement | null>(null);
const subFinancingEl = ref<HTMLElement | null>(null);

/** ECharts 实例类型：从 window.echarts（vendor.d.ts）推导的最小契约。 */
type ForecastChart = ReturnType<NonNullable<typeof window.echarts>['init']>;
const charts: Record<string, ForecastChart> = {};
let chartInitGeneration = 0;
let cancelChartSchedule: () => void = () => {};

function initChart(key: string, el: HTMLElement | null): ForecastChart | null {
  if (!el || !window.echarts) return null;
  if (!charts[key]) charts[key] = window.echarts.init(el);
  return charts[key];
}

/* ---------- 风险要素与预警 ---------- */
const rcLowest = ref('--');
const rcLowDays = ref('--');
const rcGapDay = ref('--');
const riskItems = ref<Array<[string, string]>>([]);

/* ---------- 断言卡（FC-02/03）：结论先行，复用 computeRiskMetrics 已有派生（不新增口径） ---------- */
const riskMetrics = ref<ForecastRiskMetrics | null>(null);
const lastPeriods = ref<ForecastPeriod[]>([]);
const assertCards = ref<AssertionCard[]>([]);
const lowestBelowSafe = computed(() => (riskMetrics.value ? riskMetrics.value.lowestEnding < SAFE_LINE : false));

/** 主图 series 元素的最小形状（ECharts option.series）。 */
type ChartSeries = Record<string, unknown>;

function renderMain(): { baseP: ForecastPeriod[]; simP: ForecastPeriod[] | null } {
  const baseDaily = applyConds(state.original, historyConds(state.history), state.start);
  const simDaily = state.simulatedOn ? applyConds(baseDaily, state.conds, state.start) : null;
  const baseP = aggregate(baseDaily, state.gran, OPENING);
  const simP = simDaily ? aggregate(simDaily, state.gran, OPENING) : null;

  const x = baseP.map((p) => p.label);
  const series: ChartSeries[] = [
    { name: '资金流入', type: 'bar', stack: 'io', data: baseP.map((p) => Math.round(p.inflow)), itemStyle: { color: UP }, barWidth: 14 },
    { name: '资金流出', type: 'bar', stack: 'io', data: baseP.map((p) => -Math.round(p.outflow)), itemStyle: { color: DOWN } },
    { name: '期末余额', type: 'line', smooth: true, data: baseP.map((p) => Math.round(p.ending)),
      lineStyle: { color: GOLD, width: 2.5 }, itemStyle: { color: GOLD }, symbolSize: 8, z: 5 },
    { name: '资金安全线', type: 'line', data: baseP.map(() => SAFE_LINE),
      lineStyle: { color: RISK, width: 1.5, type: 'dashed' }, itemStyle: { color: RISK }, symbol: 'none' }
  ];
  if (simP) {
    series.push({ name: '模拟盘（推演）', type: 'line', smooth: true, data: simP.map((p) => Math.round(p.ending)),
      lineStyle: { color: GOLD, width: 2, type: 'dashed', opacity: .85 }, itemStyle: { color: GOLD }, symbol: 'emptyCircle', symbolSize: 7, z: 6 });
  }
  const chart = initChart('mainChart', mainChartEl.value);
  if (chart) {
    chart.setOption({
      tooltip: compactAxisTooltip(),
      legend: { bottom: 0, textStyle: axisText, itemWidth: 12, itemHeight: 8 },
      grid: { left: 8, right: 18, top: 26, bottom: 26, containLabel: true },
      xAxis: { type: 'category', data: x, axisLabel: { ...axisText, interval: Math.ceil(x.length / 14) } },
      yAxis: { type: 'value', axisLabel: axisText, splitLine: { lineStyle: { color: 'rgba(34,39,53,.08)' } } },
      series
    }, { replaceMerge: ['series'] });

    chart.off('click');
    chart.on('click', (params) => {
      const dataIndex = (params as { dataIndex?: number }).dataIndex;
      const p = typeof dataIndex === 'number' ? baseP[dataIndex] : undefined;
      if (!p) return;
      state.selectedDay = p;
      openDetail(p);
    });
  }

  const risk = computeRiskMetrics(baseP, SAFE_LINE, state.original);
  rcLowest.value = risk.lowestText;
  rcGapDay.value = risk.gapDayText;
  rcLowDays.value = risk.lowDaysText;
  riskMetrics.value = risk;
  lastPeriods.value = baseP;
  assertCards.value = buildAssertionCards({
    risk,
    safeLine: SAFE_LINE,
    model: forecastModel,
    bankShareText: rcBankShare.value,
    creditShareText: rcCreditShare.value
  });
  return { baseP, simP };
}

/* ---------- 细分图（三类活动：流入/流出柱 + 差值折线） ---------- */
/** 日流水流入/流出字段（与 TYPE_META.field 同域）。 */
type FlowField = 'opIn' | 'opOut' | 'ivIn' | 'ivOut' | 'fnIn' | 'fnOut';

function renderSub(chartKey: string, el: HTMLElement | null, inKey: FlowField, outKey: FlowField): void {
  const baseDaily = applyConds(state.original, historyConds(state.history), state.start);
  const P = aggregate(baseDaily, state.gran, OPENING);
  const chart = initChart(chartKey, el);
  if (!chart) return;
  chart.setOption({
    tooltip: compactAxisTooltip(),
    legend: { bottom: 0, textStyle: axisText, itemWidth: 12, itemHeight: 8 },
    grid: { left: 8, right: 12, top: 20, bottom: 24, containLabel: true },
    xAxis: { type: 'category', data: P.map((p) => p.label), axisLabel: { ...axisText, interval: Math.ceil(P.length / 8) } },
    yAxis: { type: 'value', axisLabel: axisText, splitLine: { lineStyle: { color: 'rgba(34,39,53,.08)' } } },
    series: [
      { name: '流入', type: 'bar', stack: 'io', data: P.map((p) => Math.round(p[inKey])), itemStyle: { color: UP }, barWidth: 10 },
      { name: '流出', type: 'bar', stack: 'io', data: P.map((p) => -Math.round(p[outKey])), itemStyle: { color: DOWN } },
      { name: '差值', type: 'line', smooth: true, data: P.map((p) => Math.round(p[inKey] - p[outKey])),
        lineStyle: { color: INK, width: 2 }, itemStyle: { color: INK }, symbolSize: 5 }
    ]
  }, { replaceMerge: ['series'] });
}
function renderAll(): void {
  renderMain();
  renderSub('subOperating', subOperatingEl.value, 'opIn', 'opOut');
  renderSub('subInvesting', subInvestingEl.value, 'ivIn', 'ivOut');
  renderSub('subFinancing', subFinancingEl.value, 'fnIn', 'fnOut');
  renderRiskList();
}

/* ---------- 底表穿透模态 ---------- */
const detailModalOpen = ref(false);
const detailSub = ref('--');
const detailRows = ref<Array<[string, string, number, string]>>([]);

function openDetail(p: ForecastPeriod): void {
  const end = p.ending;
  detailSub.value = `${p.firstDate.getMonth() + 1}月${p.firstDate.getDate()}日的现金流量余额为 ${fmtWan(end)} 万元`;
  detailRows.value = p.details.length ? p.details : [['经营流入', '日常经营回款净额', Math.round(p.inflow - p.outflow), '银企直联 · 流水汇总']];
  detailModalOpen.value = true;
}
function closeDetailModal(): void { detailModalOpen.value = false; }

/* ---------- 一键下载（当期全量现金流事件明细表） ---------- */
async function downloadDetail(format: 'xlsx' | 'csv' = 'xlsx'): Promise<void> {
  await ensureXLSX();
  if (!window.XLSX) return;
  // 导出预测期内全部现金流事件明细（经营/投资/筹资，含沙盘调整项），不是只导出选中日/首日。
  const rows: Array<Array<string | number>> = [['日期', '类型', '底表事项', '金额(万)', '依据']];
  const baseDaily = applyConds(state.original, historyConds(state.history), state.start);
  const seenKey = new Set<string>();
  baseDaily.forEach(day => {
    (day.details || []).forEach((d) => {
      const type = String(d[0] || '');
      const name = String(d[1] || '');
      const rawAmount = d[2];
      const source = String(d[3] || '');
      const key = diso(day.date) + '|' + type + '|' + name + '|' + rawAmount;
      if (seenKey.has(key)) return; // 去重（避免沙盘/重算重复真实发生事件）
      seenKey.add(key);
      rows.push([diso(day.date), type, name, Math.round(Number(rawAmount)) / 1e4, source]);
    });
  });
  // 若某天无 details 但有净发生额，也给出汇总一行，保证不空白。
  baseDaily.forEach(day => {
    if ((day.details || []).length) return;
    const inf = (day.opIn || 0) + (day.ivIn || 0) + (day.fnIn || 0);
    const outf = (day.opOut || 0) + (day.ivOut || 0) + (day.fnOut || 0);
    const net = inf - outf;
    if (net !== 0) rows.push([diso(day.date), '汇总', '当日净现金流', Math.round(net) / 1e4, '']);
  });
  const ws = window.XLSX.utils.aoa_to_sheet(rows);
  const wb = window.XLSX.utils.book_new();
  window.XLSX.utils.book_append_sheet(wb, ws, '现金流明细');
  window.XLSX.writeFile(wb, `资金明细_${diso(state.start)}_${diso(addDays(state.start, state.days - 1))}.${format}`);
  toast(`已导出 ${rows.length - 1} 行现金流明细`);
}

/* ---------- 导出统一入口（FC-06 恢复）：主图 foot / 模态 foot 共用，导出期间快照区切计算态 ---------- */
const exporting = ref(false);
async function runDetailExport(format: 'xlsx' | 'csv' = 'xlsx'): Promise<void> {
  if (exporting.value) return;
  exporting.value = true;
  try {
    await downloadDetail(format);
  } finally {
    exporting.value = false;
  }
}

/* ---------- 沙盘推演：条件 chips ---------- */
let condSeq = 0;
const conds = state.conds;
const history = state.history;

function removeCond(id: number): void {
  state.conds = state.conds.filter((c) => c.id !== id);
  if (state.simulatedOn) renderMain();
  markSandboxDirty();
}

const canOverwrite = computed(() => canOverwriteConditions(state.simulatedOn, state.conds));

/* 手工调整弹窗 */
const condModalOpen = ref(false);

/** 手工调整弹窗表单：原生控件绑定值（type/amount/date 均为字符串），确认录入时再归一化。 */
interface CondFormState {
  type: string;
  item: string;
  amount: string;
  date: string;
}
const condForm = reactive<CondFormState>({ type: 'op_in', item: '', amount: '', date: '' });
const conditionTypeOptions = [
  { value: 'op_in', label: '经营流入' },
  { value: 'op_out', label: '经营流出' },
  { value: 'iv_in', label: '投资流入' },
  { value: 'iv_out', label: '投资流出' },
  { value: 'fn_in', label: '筹资流入' },
  { value: 'fn_out', label: '筹资流出' }
];

function openCondModal(): void {
  condForm.date = defaultConditionDate(state.start);
  condModalOpen.value = true;
}
function closeCondModal(): void { condModalOpen.value = false; }
function confirmCond(): void {
  const type = condForm.type as ForecastConditionType;
  const amount = Number(condForm.amount);
  const date = condForm.date;
  const error = validateSandboxCondition(amount, date);
  if (error) { toast(error); return; }
  state.conds.push(normalizeCondition({ type, item: condForm.item, amount, date }, ++condSeq));
  closeCondModal();
  toast('条件已录入，点击「沙盘推演」查看模拟效果');
  markSandboxDirty();
}

/* 沙盘推演 → 虚线模拟盘 */
function runSimulation(): void {
  if (!state.conds.length) { toast('请先录入变动条件'); return; }
  state.simulatedOn = true;
  renderMain();
  toast('已生成模拟盘（金色虚线），实盘数据未修改');
  markSandboxDirty();
}

/* 一键覆盖 → 模拟更新为新基线，条件清空，写入历史 */
function overwriteBaseline(): void {
  if (!state.conds.length) return;
  state.history.push({ id: Date.now(), time: new Date(), timeText: new Date().toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' }), conds: [...state.conds] });
  state.conds = [];
  state.simulatedOn = false;
  renderAll();
  autoStash.stash();
  toast('模拟结果已覆盖为新基线，并写入修改历史');
}

/* 修改历史：可删除某条（重算基线），全删回最初状态 */
function removeHistory(id: number): void {
  state.history = state.history.filter((h) => h.id !== Number(id));
  renderAll();
  toast(state.history.length ? '已删除该条变动，基线已重算' : '全部变动已删除，回到初始基线');
  markSandboxDirty();
}

/* ---------- 快照区三态（FC-08/09）：沙盘 dirty + 数据快照版本 + 计算态；useAutoStash 暂存恢复协议 ---------- */
const autoStash = useAutoStash({
  key: 'bon_forecast_draft',
  source: () => JSON.stringify({
    conds: state.conds,
    history: state.history.map(h => ({ id: h.id, time: h.time.toISOString(), timeText: h.timeText, conds: h.conds })),
    gran: state.gran,
    days: state.days,
    start: diso(state.start)
  }),
  debounce: 2000,
  beforeUnload: true
});

/** 沙盘/历史修改 → 置 dirty（2s debounce 自动暂存）。 */
function markSandboxDirty(): void { autoStash.dirty.value = true; }

function formatUpdatedAt(at: string): string {
  if (!at) return '已确认';
  const date = new Date(at);
  if (Number.isNaN(date.getTime())) return at;
  return `${date.getMonth() + 1} 月 ${date.getDate()} 日 ${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
}

const snapshotStatus = computed<SnapshotStatus>(() => {
  if (exporting.value) return 'computing';
  if (autoStash.dirty.value) return 'dirty';
  return dataSource === 'uploaded' ? 'saved' : 'info';
});
const snapshotText = computed(() => {
  if (exporting.value) return '导出生成中…';
  if (autoStash.dirty.value) return state.conds.length ? `模拟盘 ${state.conds.length} 条调整 · 未覆盖` : '基线已重算 · 未暂存';
  if (dataSource === 'uploaded') return state.history.length ? '已覆盖新基线' : '初始基线';
  return '待上传数据';
});
const snapshotDetail = computed(() => {
  if (exporting.value) return '正在生成现金流明细文件';
  if (autoStash.dirty.value) return '2s 自动暂存 · 刷新可恢复';
  if (dataSource === 'uploaded') {
    const hist = state.history.length ? `修改历史 ${state.history.length} 条 · ` : '';
    return `${hist}${formatUpdatedAt(initialForecastSession.snapshotId)} 更新`;
  }
  return '上传并确认资金资料后开始预测';
});

/** 快照版本列表：初始底表基线（base）+ 每次覆盖（override，回滚=删除该历史重算基线）。 */
const snapshotVersions = computed<SnapshotVersion[]>(() => {
  if (dataSource !== 'uploaded') return [];
  const list: SnapshotVersion[] = [{
    id: 'base',
    label: '初始底表基线',
    at: formatUpdatedAt(initialForecastSession.snapshotId),
    type: 'base',
    current: state.history.length === 0
  }];
  state.history.forEach((h, index) => {
    list.push({
      id: String(h.id),
      label: `覆盖 #${index + 1} · ${h.conds.map(c => c.item).join('、')}`,
      at: h.timeText,
      type: 'override',
      current: index === state.history.length - 1
    });
  });
  return list;
});

function onRevertVersion(id: string): void {
  if (id === 'base') {
    state.history = [];
    renderAll();
    toast('已回滚到初始底表基线');
    return;
  }
  removeHistory(Number(id));
}

/** 刷新后检测到未暂存沙盘草稿 → 恢复浮层。 */
const restoreVisible = computed(
  () => !autoStash.dirty.value && autoStash.hasStash() && autoStash.stashedVersion.value !== autoStash.currentVersion()
);

/** 暂存负载结构（autoStash source() 序列化的 JSON 形状）。 */
interface ForecastStashPayload {
  conds?: ForecastCondition[];
  history?: Array<{ id: number; time: string; timeText: string; conds: ForecastCondition[] }>;
  gran?: ForecastGranularity;
  days?: number;
  start?: string;
}

function onRestoreStash(): void {
  const record = autoStash.restore();
  if (!record) return;
  try {
    const parsed = JSON.parse(record.payload) as ForecastStashPayload;
    if (parsed && Array.isArray(parsed.conds)) state.conds = parsed.conds;
    if (parsed && Array.isArray(parsed.history)) {
      state.history = parsed.history.map(h => ({ ...h, time: new Date(h.time) }));
    }
    if (parsed?.gran) state.gran = parsed.gran;
    if (parsed?.days) state.days = parsed.days;
    if (parsed?.start) {
      const d = new Date(`${parsed.start}T00:00:00`);
      if (!Number.isNaN(d.getTime())) state.start = d;
    }
    state.original = buildOriginal(state.start, state.days, forecastModel);
    renderAll();
    syncCycleSelection();
    railActive.value = { ...railActive.value, gran: [state.gran] };
    autoStash.stash();
    toast(`已恢复沙盘草稿（${state.conds.length} 条条件、${state.history.length} 条历史）`);
  } catch (error) {
    console.error('[ForecastView] 沙盘草稿恢复失败', error);
    toast('沙盘草稿恢复失败，已放弃暂存');
    autoStash.discard();
  }
}
function onDiscardStash(): void {
  autoStash.discard();
  toast('已放弃暂存草稿');
}

/* ---------- 预警事项列表 ---------- */
const RISK_TONE_COLOR: Record<ForecastRiskListItem['tone'], string> = { danger: RISK, warn: GOLD, info: DOWN, ok: UP };

function renderRiskList(): void {
  riskItems.value = buildRiskListItems({
    model: forecastModel,
    original: state.original,
    history: state.history,
    safeLine: SAFE_LINE,
    start: state.start,
    opening: OPENING
  }).map(item => [RISK_TONE_COLOR[item.tone], item.text]);
}

/* ---------- 顶部日期控件 ---------- */
const startDateIso = ref(diso(state.start));
const endDateIso = ref(diso(addDays(state.start, state.days)));

function onStartDateChange(value: string): void {
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return;
  state.start = d;
  state.original = buildOriginal(state.start, state.days, forecastModel);
  renderAll();
  syncCycleSelection();
  toast('已按新起始日期重算预测');
}

function onEndDateChange(value: string): void {
  const d = new Date(value);
  if (Number.isNaN(d.getTime()) || d <= state.start) return;
  state.days = Math.min(180, Math.round((d.getTime() - state.start.getTime()) / 86400000));
  state.original = buildOriginal(state.start, state.days, forecastModel);
  renderAll();
  syncCycleSelection();
  toast('已按新截止日期重算预测');
}

/* 粒度切换（孙层 chips 单选语义，同步 railActive） */
function setGran(g: ForecastGranularity): void {
  state.gran = g;
  railActive.value = { ...railActive.value, gran: [g] };
  renderAll();
}

/* ---------- AI 助手钩子（统一 src/bot 运行时，沙盘意图写入条件区；意图识别下沉至 services/forecast/forecast-ai-context） ---------- */
/* 机器人：注册 forecast 配置 + 页面钩子（等价 v2 bots-v2.js 桥接行为） */
const botRoot = ref<HTMLElement | null>(null);
let botRuntime: InstanceType<typeof import('../bot/index').BotRuntime> | null = null;

let botMountGeneration = 0;
let cancelBotSchedule: () => void = () => {};

async function mountForecastBot(): Promise<void> {
  const generation = ++botMountGeneration;
  const baseConfig = v2BotConfigs.forecast;
  if (!baseConfig) {
    console.error('[ForecastView] 未找到机器人配置：forecast');
    return;
  }
  const TOUR_ACTION = { label: '📖 页面引导', type: 'local', action: 'replayTour' };
  const hooks: { intents: BotIntent[] } = {
    intents: [{
      test: (t: string) => {
        const intent = detectForecastIntent(t);
        return intent && intent.kind === 'sandbox' ? intent : null;
      },
      describe: (_t: string, intent: unknown) => {
        const sandbox = intent as Extract<ForecastIntent, { kind: 'sandbox' }>;
        const dateTxt = sandbox.delay ? `（推迟 ${sandbox.delay} 天后生效）` : '';
        return `<b>意图识别</b> · 识别为【沙盘推演】<br>变更一笔${typeLabel(sandbox.type)}：${sandbox.item || '人工增补'}，金额 ${fmtWan(sandbox.amount)} 万元${dateTxt}。`;
      },
      onConfirm: (_t: string, intent: unknown, api: BotIntentHelpers) => {
        const sandbox = intent as Extract<ForecastIntent, { kind: 'sandbox' }>;
        state.conds.push(normalizeCondition({
          type: sandbox.type,
          item: sandbox.item || '',
          amount: sandbox.amount,
          date: diso(addDays(state.start, sandbox.delay || 3))
        }, ++condSeq));
        api.reply('已录入沙盘条件区。点击侧栏「沙盘推演」即可在主视图查看模拟盘（金色虚线）与实盘对比；满意后可「一键覆盖」更新基线。');
      }
    }]
  };

  try {
    const { registerBot, mountBot } = await import('../bot/index');
    if (generation !== botMountGeneration || !botRoot.value) return;
    registerBot('forecast', {
      ...baseConfig,
      intents: hooks.intents,
      quickActions: [...(baseConfig.quickActions || []), TOUR_ACTION]
    });
    if (generation !== botMountGeneration || !botRoot.value) return;
    const root = botRoot.value;
    botRuntime = mountBot('forecast', root, {
      actions: {
        replayTour: () => '已为你重新打开页面引导。'
      },
      getContext: (): Record<string, unknown> => buildForecastAiContext({
        model: forecastModel,
        source: dataSource,
        snapshotId: initialForecastSession.snapshotId,
        gran: state.gran,
        conds: state.conds,
        start: state.start,
        days: state.days,
        opening: OPENING,
        safeLine: SAFE_LINE
      }) as unknown as Record<string, unknown>
    });
  } catch (error) {
    if (generation === botMountGeneration) console.error('[ForecastView] 机器人挂载失败：', error);
  }
}

/* ---------- 初始化 ---------- */
function handleResize(): void {
  Object.values(charts).forEach((c) => c.resize());
}

onMounted(async () => {
  document.title = '资金头寸管理 · 财资智能体';
  if (dataSource === 'empty') {
    requestAnimationFrame(() => { revealed.value = true; });
    return;
  }
  requestAnimationFrame(() => { revealed.value = true; });

  const chartGeneration = ++chartInitGeneration;
  const loadCharts = (): void => {
    void ensureEcharts().then(() => {
      if (chartGeneration !== chartInitGeneration || !window.echarts) return;
      renderAll();
    }).catch(error => {
      if (chartGeneration === chartInitGeneration) console.error('[ForecastView] 图表加载失败：', error);
    });
  };
  let chartTimerId = 0;
  const chartFrameId = window.requestAnimationFrame(() => {
    // 延后到首帧之后再请求 ECharts，避免第三方脚本抢占首屏主线程。
    chartTimerId = window.setTimeout(loadCharts, 120);
  });
  cancelChartSchedule = () => {
    window.cancelAnimationFrame(chartFrameId);
    if (chartTimerId) window.clearTimeout(chartTimerId);
  };

  const scheduleBotMount = (): void => {
    cancelBotSchedule = () => {};
    void mountForecastBot();
  };
  let botTimerId = 0;
  const botFrameId = window.requestAnimationFrame(() => {
    botTimerId = window.setTimeout(scheduleBotMount, 300);
  });
  cancelBotSchedule = () => {
    window.cancelAnimationFrame(botFrameId);
    if (botTimerId) window.clearTimeout(botTimerId);
  };
  window.addEventListener('resize', handleResize);
});

onBeforeUnmount(() => {
  botMountGeneration += 1;
  chartInitGeneration += 1;
  cancelChartSchedule();
  cancelChartSchedule = () => {};
  cancelBotSchedule();
  cancelBotSchedule = () => {};
  window.removeEventListener('resize', handleResize);
  if (toastTimer) clearTimeout(toastTimer);
  Object.values(charts).forEach((c) => {
    if (c && typeof c.dispose === 'function') c.dispose();
  });
  botRuntime?.destroy();
});
</script>
