<template>
  <div class="forecast-page">
    <!-- 标尺导航 -->
    <AgentRail active="forecast" />

    <main class="stage">
      <div class="title-band" data-reveal :class="{ in: revealed }" style="--i:1">
        <div class="agent-title-stack forecast-title-stack">
          <div class="agent-heading-row">
            <AgentBackButton />
            <h1 class="display">资金头寸管理</h1>
          </div>
          <div class="top-controls forecast-period-controls">
            <UiDatePicker :model-value="startDateIso" label="起始日期" :width="178" @update:model-value="onStartDateChange" />
            <UiDatePicker :model-value="endDateIso" label="截止日期" :width="178" @update:model-value="onEndDateChange" />
          </div>
        </div>
        <button class="primary-btn" type="button" @click="openUpload">＋ 上传资料</button>
      </div>

      <DataStateNotice :source="dataSource" target="forecast" />

      <section v-if="dataSource !== 'empty'" class="workspace" data-reveal :class="{ in: revealed }" style="--i:2">
        <div class="main-flow">
          <!-- ① KPI 卡（标题带「当前」，释义化，无趋势数字） -->
          <section class="panel-ink kpi-band" aria-label="核心资金指标">
            <div class="kpi-cell">
              <div class="kpi-title">当前银行余额 <span class="info-tip" data-tip="即期流动性，为银行存款剔除履约保证金、信用证保证金、承兑汇票保证金这些受限存款后的余额">ⓘ</span></div>
              <div class="kpi-value">{{ kpiBankBalance }}<i>万元</i></div>
            </div>
            <div class="kpi-cell">
              <div class="kpi-title">当前已批未提授信 <span class="info-tip" data-tip="银行已批复且在有效期内、随时可提用的剩余贷款额度">ⓘ</span></div>
              <div class="kpi-value">{{ kpiAvailableCredit }}<i>万元</i></div>
            </div>
            <div class="kpi-cell">
              <div class="kpi-title">当月累计应收账款 <span class="info-tip" data-tip="企业本月（从当天到本月末）累计的应收账款">ⓘ</span></div>
              <div class="kpi-value">{{ kpiMonthlyReceivable }}<i>万元</i></div>
            </div>
            <div class="kpi-cell">
              <div class="kpi-title">当前票据资产存量 <span class="info-tip" data-tip="手中持有的未到期、未贴现/背书的银承及商承总额">ⓘ</span></div>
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
              <div class="chart-toolbar">
                <div class="seg-mini">
                  <button type="button" :class="{ active: gran === 'day' }" @click="setGran('day')">日</button>
                  <button type="button" :class="{ active: gran === 'week' }" @click="setGran('week')">周</button>
                  <button type="button" :class="{ active: gran === 'month' }" @click="setGran('month')">月</button>
                </div>
              </div>
            </div>
            <div class="chart-body"><div class="chart-box" ref="mainChartEl"></div></div>
            <div class="chart-foot">
              <button class="soft-btn" type="button" @click="downloadDetail">一键下载</button>
            </div>
          </section>

          <!-- ③ 细分图 ×3（流入/流出柱 + 差值折线） -->
          <div class="sub-grid">
            <section class="panel chart-card">
              <div class="chart-head"><div><h2>经营活动</h2></div></div>
              <div class="chart-body"><div class="chart-box-sub" ref="subOperatingEl"></div></div>
            </section>
            <section class="panel chart-card">
              <div class="chart-head"><div><h2>投资活动</h2></div></div>
              <div class="chart-body"><div class="chart-box-sub" ref="subInvestingEl"></div></div>
            </section>
            <section class="panel chart-card">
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
              <div class="risk-analysis">{{ riskAnalysis }}</div>
            </div>
          </section>
        </div>

        <!-- 侧栏 -->
        <aside class="side-column">
          <!-- 沙盘推演区 -->
          <section class="side-card" aria-label="沙盘推演">
            <h3>沙盘推演 <span class="h-sub">SIMULATION</span></h3>
            <div class="cond-zone">
              <div v-if="!conds.length" class="cond-empty">暂无变动条件。点击「+ 手工调整」或通过 AI 球对话录入。</div>
              <span v-for="cond in conds" :key="cond.id" class="cond-chip">
                {{ typeLabel(cond.type) }} · {{ cond.item }} <b>{{ cond.sign > 0 ? '+' : '-' }}{{ fmtWan(cond.amount) }}万</b> @{{ cond.date.slice(5) }}
                <button class="chip-x" type="button" aria-label="删除条件" @click="removeCond(cond.id)">×</button>
              </span>
            </div>
            <div class="sandbox-actions">
              <button class="ghost-btn" type="button" @click="openCondModal">+ 手工调整</button>
              <button class="primary-btn" type="button" @click="runSimulation">沙盘推演</button>
              <button class="soft-btn wide" type="button" :disabled="!canOverwrite" @click="overwriteBaseline">一键覆盖为新基线</button>
            </div>
            <div class="history-list">
              <div v-if="!history.length" class="history-item"><span class="hi-meta">暂无覆盖记录 · 当前为初始基线</span></div>
              <template v-else>
                <div class="history-item"><span class="hi-meta">修改历史（删除即重算基线）</span></div>
                <div v-for="(item, index) in history" :key="item.id" class="history-item">
                  <span>#{{ index + 1 }} {{ item.conds.map(c => c.item).join('、') }} <span class="hi-meta">{{ item.timeText }}</span></span>
                  <button class="hi-x" type="button" :aria-label="'删除该历史'" @click="removeHistory(item.id)">×</button>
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

    <!-- 统一上传审阅抽屉 -->
    <UploadReviewDrawer
      v-if="uploadDrawerOpen"
      v-model:open="uploadDrawerOpen"
      target="forecast"
      source=""
      title="上传资金预测资料"
      subtitle="上传现金流、授信与票据资料，解析、校验与字段审核均在此完成"
      @confirmed="handleUploadConfirmed"
      @error="handleUploadError"
    />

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
          <button class="soft-btn" type="button" @click="downloadDetail">一键下载</button>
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
              <label>类型</label>
              <UiSelect v-model="condForm.type" :options="condTypeOptions" :width="220" />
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
            <div class="form-row">
              <label>时间</label>
              <input v-model="condForm.date" type="date" />
            </div>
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

<script setup>
import { computed, defineAsyncComponent, onBeforeUnmount, onMounted, reactive, ref } from 'vue';
import AgentRail from '../components/AgentRail.vue';
import AgentBackButton from '../components/AgentBackButton.vue';
import UiDatePicker from '../components/ui/UiDatePicker.vue';
import UiSelect from '../components/ui/UiSelect.vue';
import { v2BotConfigs } from '../bot/v2-bot-configs';
import DataStateNotice from '../components/DataStateNotice.vue';
import { agentData } from '../domain/agent-data';
import { ensureEcharts, ensureXLSX } from '../utils/vendor-loader';
import { createChartTooltip, formatCompactChartTooltip } from '../utils/chart-tooltip';
import '../styles/forecast.css';

/* ---------- 工具 ---------- */
const fmt = (n) => Math.round(Number(n)).toLocaleString('zh-CN');
// 展示层：把“元”折成“万元”。model 金额与流水均为元；页面对外统一展示万元。
const fmtWan = (yuan) => fmt(Number(yuan) / 1e4);
const dstr = (d) => `${d.getMonth() + 1}/${d.getDate()}`;
const diso = (d) => {
  const date = d instanceof Date ? d : new Date(d);
  return Number.isNaN(date.getTime()) ? '' : date.toISOString().slice(0, 10);
};
const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };

const revealed = ref(false);
const toastVisible = ref(false);
const toastText = ref('已更新');
let toastTimer = null;
function toast(msg) {
  toastText.value = msg;
  toastVisible.value = true;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { toastVisible.value = false; }, 2200);
}

/* ---------- 数据模型 ---------- */
const DEMO_DATASET_URL = '/tests/fixtures/forecast/standard-dataset.json';
const DEMO_KEY = 'bon_review_confirmed_dataset_v3_forecast';
const isDemoRequested = () => new URLSearchParams(window.location.hash.split('?')[1] || '').get('demo') === '1';

function primeForecastFixture() {
  if (!isDemoRequested()) return;
  try {
    const request = new XMLHttpRequest();
    request.open('GET', DEMO_DATASET_URL, false);
    request.send();
    if (request.status === 200) localStorage.setItem(DEMO_KEY, request.responseText);
  } catch (error) {
    console.error('[ForecastView] 演示数据加载失败：', error);
  }
}

primeForecastFixture();
function loadForecastModel() {
  const persistedDataset = agentData.getDataset('forecast');
  const forecastDataset = agentData.isSyntheticDataset(persistedDataset) ? null : persistedDataset;
  return agentData.buildForecastModel(forecastDataset);
}

let forecastModel = loadForecastModel();
const dataSource = ref(forecastModel ? 'uploaded' : 'empty');

let SAFE_LINE = forecastModel?.safeLine || 0;
let OPENING = forecastModel?.bankBalance || 0;
let INITIAL_START = forecastModel?.balanceDate || forecastModel?.events?.map(event => event.date).filter(Boolean).sort()[0] || '';

function formatRatio(value) {
  return value == null || !Number.isFinite(value) ? '--' : `${(value * 100).toFixed(1)}%`;
}

function genUploadedOriginal(startDate, days, events) {
  const daily = Array.from({ length: days }, (_, index) => ({
    date: addDays(startDate, index), opIn: 0, opOut: 0, ivIn: 0, ivOut: 0, fnIn: 0, fnOut: 0, details: []
  }));
  events.forEach(event => {
    const eventDate = new Date(event.date);
    const index = Math.round((eventDate - startDate) / 86400000);
    if (Number.isNaN(index) || index < 0 || index >= daily.length) return;
    const incoming = Number(event.amount) >= 0;
    const field = event.category === 'investing'
      ? (incoming ? 'ivIn' : 'ivOut')
      : event.category === 'financing'
        ? (incoming ? 'fnIn' : 'fnOut')
        : (incoming ? 'opIn' : 'opOut');
    daily[index][field] += Math.abs(Number(event.amount) || 0);
    daily[index].details.push([event.type, event.name, Number(event.amount) || 0, event.source]);
  });
  return daily;
}

function buildOriginal(startDate, days) {
  return forecastModel ? genUploadedOriginal(startDate, days, forecastModel.events) : [];
}

/* ---------- KPI ---------- */
const kpiBankBalance = ref('--');
const kpiAvailableCredit = ref('--');
const kpiMonthlyReceivable = ref('--');
const kpiBillAssets = ref('--');
const rcBankShare = ref('--');
const rcCreditShare = ref('--');

function renderSourceKpis() {
  if (!forecastModel) return;
  kpiBankBalance.value = fmtWan(forecastModel.bankBalance);
  kpiAvailableCredit.value = fmtWan(forecastModel.availableCredit);
  kpiMonthlyReceivable.value = fmtWan(forecastModel.monthlyReceivable);
  kpiBillAssets.value = fmtWan(forecastModel.billAssets);
  rcBankShare.value = formatRatio(forecastModel.bankBalanceShare);
  rcCreditShare.value = formatRatio(forecastModel.creditShare);
}

/* ---------- 全局状态 ---------- */
const state = reactive({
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

state.original = buildOriginal(state.start, state.days);
renderSourceKpis();

// 模板切换按钮用到的粒度（state.gran 的解构，修复裸引用警告与按钮高亮失效）。
const gran = computed(() => state.gran);

const TYPE_META = {
  op_in:  { label: '经营流入', sign: +1, field: 'opIn' },
  op_out: { label: '经营流出', sign: -1, field: 'opOut' },
  iv_in:  { label: '投资流入', sign: +1, field: 'ivIn' },
  iv_out: { label: '投资流出', sign: -1, field: 'ivOut' },
  fn_in:  { label: '筹资流入', sign: +1, field: 'fnIn' },
  fn_out: { label: '筹资流出', sign: -1, field: 'fnOut' }
};

function typeLabel(type) { return TYPE_META[type].label; }

/* ---------- 序列计算：base = original + history；sim = base + conds ---------- */
function applyConds(daily, condList) {
  const out = daily.map((f) => ({ ...f }));
  condList.forEach((c) => {
    const idx = Math.round((new Date(c.date) - state.start) / 86400000);
    if (idx < 0 || idx >= out.length) return;
    const meta = TYPE_META[c.type];
    out[idx][meta.field] += c.amount;
    out[idx].details = [...(out[idx].details || []), [meta.label, c.item, meta.sign * c.amount, '人工调整 · 沙盘']];
  });
  return out;
}
function historyConds() { return state.history.flatMap((h) => h.conds); }

function aggregate(daily, gran) {
  const size = gran === 'day' ? 1 : gran === 'week' ? 7 : 30;
  const periods = [];
  for (let i = 0; i < daily.length; i += size) {
    const chunk = daily.slice(i, i + size);
    const sum = (k) => chunk.reduce((s, f) => s + f[k], 0);
    periods.push({
      label: gran === 'day' ? dstr(chunk[0].date) : `${dstr(chunk[0].date)}~${dstr(chunk[chunk.length - 1].date)}`,
      firstDate: chunk[0].date,
      inflow: sum('opIn') + sum('ivIn') + sum('fnIn'),
      outflow: sum('opOut') + sum('ivOut') + sum('fnOut'),
      opIn: sum('opIn'), opOut: sum('opOut'),
      ivIn: sum('ivIn'), ivOut: sum('ivOut'),
      fnIn: sum('fnIn'), fnOut: sum('fnOut'),
      details: chunk.flatMap((f) => f.details || []),
      dayIdx: chunk.map((_, j) => i + j)
    });
  }
  let prev = OPENING;
  periods.forEach((p) => {
    p.ending = prev + p.inflow - p.outflow;
    prev = p.ending;
  });
  return periods;
}

/* ---------- ECharts ---------- */
const INK = '#222735', GOLD = '#FF8503', UP = '#16B33C', DOWN = '#F24B44', RISK = '#F24B44', MUTE = '#707684';
const axisText = { color: MUTE, fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, "Noto Sans", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif', fontSize: 10 };

function compactAxisTooltip(chartEl, axisPointer = {}) {
  return createChartTooltip('axis', formatCompactChartTooltip, chartEl, axisPointer);
}

const mainChartEl = ref(null);
const subOperatingEl = ref(null);
const subInvestingEl = ref(null);
const subFinancingEl = ref(null);
const charts = {};
let chartInitGeneration = 0;
let cancelChartSchedule = () => {};

function initChart(key, el) {
  if (!el || !window.echarts) return null;
  if (!charts[key]) charts[key] = window.echarts.init(el);
  return charts[key];
}

/* ---------- 风险要素与预警 ---------- */
const rcLowest = ref('--');
const rcLowDays = ref('--');
const rcGapDay = ref('--');
const riskAnalysis = ref('');
const riskItems = ref([]);

function renderMain() {
  const baseDaily = applyConds(state.original, historyConds());
  const simDaily = state.simulatedOn ? applyConds(baseDaily, state.conds) : null;
  const baseP = aggregate(baseDaily, state.gran);
  const simP = simDaily ? aggregate(simDaily, state.gran) : null;

  const x = baseP.map((p) => p.label);
  const series = [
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
      tooltip: compactAxisTooltip(mainChartEl.value),
      legend: { bottom: 0, textStyle: axisText, itemWidth: 12, itemHeight: 8 },
      grid: { left: 8, right: 18, top: 26, bottom: 26, containLabel: true },
      xAxis: { type: 'category', data: x, axisLabel: { ...axisText, interval: Math.ceil(x.length / 14) } },
      yAxis: { type: 'value', axisLabel: axisText, splitLine: { lineStyle: { color: 'rgba(34,39,53,.08)' } } },
      series
    }, { replaceMerge: ['series'] });

    chart.off('click');
    chart.on('click', (params) => {
      const p = baseP[params.dataIndex];
      if (!p) return;
      state.selectedDay = p;
      openDetail(p);
    });
  }

  const lowest = baseP.reduce((m, p) => (p.ending < m.ending ? p : m), baseP[0]);
  rcLowest.value = fmtWan(lowest.ending) + '万';
  rcGapDay.value = dstr(lowest.firstDate);
  const lowDays = baseP.filter((p) => p.ending < SAFE_LINE * 0.6).length;
  rcLowDays.value = lowDays + ' 期';
  const eventSummary = baseP.flatMap(period => period.details || []).slice(0, 3)
    .map(detail => `${detail[1]} ${fmtWan(Math.abs(Number(detail[2]) || 0))}万`).join('、');
  riskAnalysis.value =
    `预警分析：预测期最低水位出现在 ${dstr(lowest.firstDate)}，为 ${fmtWan(lowest.ending)} 万元，安全线为 ${fmtWan(SAFE_LINE)} 万元。` +
    `预测期共识别 ${state.original.reduce((sum, day) => sum + day.details.length, 0)} 个现金流事项` +
    `${eventSummary ? `，代表事项包括${eventSummary}` : ''}。请结合底表依据安排资金备付。`;
  return { baseP, simP };
}

/* ---------- 细分图（三类活动：流入/流出柱 + 差值折线） ---------- */
function renderSub(chartKey, el, inKey, outKey) {
  const baseDaily = applyConds(state.original, historyConds());
  const P = aggregate(baseDaily, state.gran);
  const chart = initChart(chartKey, el);
  if (!chart) return;
  chart.setOption({
    tooltip: compactAxisTooltip(el),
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
function renderAll() {
  renderMain();
  renderSub('subOperating', subOperatingEl.value, 'opIn', 'opOut');
  renderSub('subInvesting', subInvestingEl.value, 'ivIn', 'ivOut');
  renderSub('subFinancing', subFinancingEl.value, 'fnIn', 'fnOut');
  renderRiskList();
}

/* ---------- 统一上传审阅 ---------- */
const UploadReviewDrawer = defineAsyncComponent(() => import('../components/upload-review/UploadReviewDrawer.vue'));
const uploadDrawerOpen = ref(false);

function openUpload() {
  uploadDrawerOpen.value = true;
}

function handleUploadConfirmed() {
  uploadDrawerOpen.value = false;
  refreshForecastData();
  toast('上传审阅确认完成，资金预测看板已更新');
}

function handleUploadError(error) {
  toast(`上传审阅失败：${error.message}`);
}

function refreshForecastData() {
  forecastModel = loadForecastModel();
  dataSource.value = forecastModel ? 'uploaded' : 'empty';
  SAFE_LINE = forecastModel?.safeLine || 0;
  OPENING = forecastModel?.bankBalance || 0;
  INITIAL_START = forecastModel?.balanceDate || forecastModel?.events?.map(event => event.date).filter(Boolean).sort()[0] || '';

  state.start = INITIAL_START ? new Date(`${INITIAL_START}T00:00:00`) : new Date();
  state.start.setHours(0, 0, 0, 0);
  state.original = buildOriginal(state.start, state.days);
  state.history = [];
  state.conds = [];
  state.simulatedOn = false;
  state.selectedDay = null;
  startDateIso.value = diso(state.start);
  endDateIso.value = diso(addDays(state.start, state.days));
  renderSourceKpis();
  renderAll();
}

/* ---------- 底表穿透模态 ---------- */
const detailModalOpen = ref(false);
const detailSub = ref('--');
const detailRows = ref([]);

function openDetail(p) {
  const end = p.ending;
  detailSub.value = `${p.firstDate.getMonth() + 1}月${p.firstDate.getDate()}日的现金流量余额为 ${fmtWan(end)} 万元`;
  detailRows.value = p.details.length ? p.details : [['经营流入', '日常经营回款净额', Math.round(p.inflow - p.outflow), '银企直联 · 流水汇总']];
  detailModalOpen.value = true;
}
function closeDetailModal() { detailModalOpen.value = false; }

/* ---------- 一键下载（当期全量现金流事件明细表） ---------- */
async function downloadDetail() {
  await ensureXLSX();
  if (!window.XLSX) return;
  // 导出预测期内全部现金流事件明细（经营/投资/筹资，含沙盘调整项），不是只导出选中日/首日。
  const rows = [['日期', '类型', '底表事项', '金额(万)', '依据']];
  const baseDaily = applyConds(state.original, historyConds());
  const seenKey = new Set();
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
  window.XLSX.writeFile(wb, `资金明细_${diso(state.start)}_${diso(addDays(state.start, state.days - 1))}.xlsx`);
  toast(`已导出 ${rows.length - 1} 行现金流明细`);
}

/* ---------- 沙盘推演：条件 chips ---------- */
let condSeq = 0;
const conds = state.conds;
const history = state.history;

function removeCond(id) {
  state.conds = state.conds.filter((c) => c.id !== id);
  if (state.simulatedOn) renderMain();
}

const canOverwrite = computed(() => state.simulatedOn && state.conds.length > 0);

/* 手工调整弹窗 */
const condModalOpen = ref(false);
const condForm = reactive({ type: 'op_in', item: '', amount: '', date: '' });
const condTypeOptions = [
  { value: 'op_in', label: '经营流入' },
  { value: 'op_out', label: '经营流出' },
  { value: 'iv_in', label: '投资流入' },
  { value: 'iv_out', label: '投资流出' },
  { value: 'fn_in', label: '筹资流入' },
  { value: 'fn_out', label: '筹资流出' }
];

function openCondModal() {
  condForm.date = diso(addDays(state.start, 7));
  condModalOpen.value = true;
}
function closeCondModal() { condModalOpen.value = false; }
function confirmCond() {
  const type = condForm.type;
  const item = condForm.item.trim() || '人工增补';   // 意见#7：细项缺省补「人工增补」
  const amount = Number(condForm.amount);
  const date = condForm.date;
  if (!amount || !date) { toast('请填写金额与时间'); return; }
  state.conds.push({ id: ++condSeq, type, item, amount, date });
  closeCondModal();
  toast('条件已录入，点击「沙盘推演」查看模拟效果');
}

/* 沙盘推演 → 虚线模拟盘 */
function runSimulation() {
  if (!state.conds.length) { toast('请先录入变动条件'); return; }
  state.simulatedOn = true;
  renderMain();
  toast('已生成模拟盘（金色虚线），实盘数据未修改');
}

/* 一键覆盖 → 模拟更新为新基线，条件清空，写入历史 */
function overwriteBaseline() {
  if (!state.conds.length) return;
  state.history.push({ id: Date.now(), time: new Date(), timeText: new Date().toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' }), conds: [...state.conds] });
  state.conds = [];
  state.simulatedOn = false;
  renderAll();
  toast('模拟结果已覆盖为新基线，并写入修改历史');
}

/* 修改历史：可删除某条（重算基线），全删回最初状态 */
function removeHistory(id) {
  state.history = state.history.filter((h) => h.id !== Number(id));
  renderAll();
  toast(state.history.length ? '已删除该条变动，基线已重算' : '全部变动已删除，回到初始基线');
}

/* ---------- 预警事项列表 ---------- */
function renderRiskList() {
  const baseDaily = applyConds(state.original, historyConds());
  const periods = aggregate(baseDaily, 'day');
  const lowest = periods.reduce((min, item) => item.ending < min.ending ? item : min, periods[0]);
  const items = [
    [lowest.ending < SAFE_LINE ? RISK : GOLD, `最低水位：${dstr(lowest.firstDate)} 预计 ${fmtWan(lowest.ending)} 万元，安全线 ${fmtWan(SAFE_LINE)} 万元`],
    [DOWN, `预测期共识别 ${state.original.reduce((sum, day) => sum + day.details.length, 0)} 个现金流事项，时间变化会直接影响综合水位`],
    [UP, `缓冲区可用：已批未提授信 ${fmtWan(forecastModel?.availableCredit || 0)} 万 + 可贴现票据 ${fmtWan(forecastModel?.billAssets || 0)} 万`]
  ];
  riskItems.value = items;
}

/* ---------- 顶部日期控件 ---------- */
const startDateIso = ref(diso(state.start));
const endDateIso = ref(diso(addDays(state.start, state.days)));
function onStartDateChange(value) {
  if (!value) return;
  const d = new Date(`${value}T00:00:00`);
  if (isNaN(d)) return;
  startDateIso.value = value;
  state.start = d;
  state.original = buildOriginal(state.start, state.days);
  renderAll();
  toast('已按新起始日期重算预测');
}

function onEndDateChange(value) {
  if (!value) return;
  const d = new Date(`${value}T00:00:00`);
  if (isNaN(d) || d <= state.start) return;
  endDateIso.value = value;
  state.days = Math.min(180, Math.round((d - state.start) / 86400000));
  state.original = buildOriginal(state.start, state.days);
  renderAll();
  toast('已按新截止日期重算预测');
}

/* 粒度切换 */
function setGran(g) {
  state.gran = g;
  renderAll();
}

/* ---------- AI 助手钩子（统一 src/bot 运行时，沙盘意图写入条件区） ---------- */
function detectIntent(text) {
  const amount = (text.match(/(\d+(?:\.\d+)?)\s*万/) || [])[1];
  const days = (text.match(/(\d+)\s*天/) || [])[1];
  const isOut = /付款|支付|支出|租金|缴纳|还/.test(text);
  const isDelay = /推迟|延期|延后/.test(text);
  const isIncome = /回款|收款|收入|融资|借款|理财赎回/.test(text);
  if (/买.*理财|理财.*影响/.test(text) && amount) return { kind: 'wealth', amount: Number(amount) };
  if (amount && (isDelay || isOut || isIncome)) {
    return {
      kind: 'sandbox',
      type: isDelay || isOut ? 'op_out' : 'op_in',
      item: (text.match(/供应商\s*([A-Za-z一-龥])/)) ? '供应商' + RegExp.$1 + '货款' : undefined,
      amount: Number(amount),
      delay: days ? Number(days) : 0
    };
  }
  return null;
}

/* 机器人：注册 forecast 配置 + 页面钩子（等价 v2 bots-v2.js 桥接行为） */
const botRoot = ref(null);
let botRuntime = null;

let botMountGeneration = 0;
let cancelBotSchedule = () => {};

async function mountForecastBot() {
  const generation = ++botMountGeneration;
  const baseConfig = v2BotConfigs.forecast;
  if (!baseConfig) {
    console.error('[ForecastView] 未找到机器人配置：forecast');
    return;
  }
  const TOUR_ACTION = { label: '📖 页面引导', type: 'local', action: 'replayTour' };
  const hooks = {
    intents: [{
      test: (t) => {
        const intent = detectIntent(t);
        return intent && intent.kind === 'sandbox' ? intent : null;
      },
      describe: (t, intent) => {
        const dateTxt = intent.delay ? `（推迟 ${intent.delay} 天后生效）` : '';
        return `<b>意图识别</b> · 识别为【沙盘推演】<br>变更一笔${TYPE_META[intent.type].label}：${intent.item || '人工增补'}，金额 ${fmtWan(intent.amount)} 万元${dateTxt}。`;
      },
      onConfirm: (t, intent, api) => {
        state.conds.push({
          id: ++condSeq, type: intent.type,
          item: intent.item || '人工增补',
          amount: intent.amount,
          date: diso(addDays(state.start, intent.delay || 3))
        });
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
    botRuntime = mountBot('forecast', botRoot.value, {
      actions: {
        replayTour: () => '已为你重新打开页面引导。'
      },
      getContext: () => ({ gran: state.gran, conds: state.conds.length })
    });
  } catch (error) {
    if (generation === botMountGeneration) console.error('[ForecastView] 机器人挂载失败：', error);
  }
}

/* ---------- 初始化 ---------- */
function handleResize() {
  Object.values(charts).forEach((c) => c.resize());
}

onMounted(async () => {
  document.title = '资金头寸管理 · 财资智能体';
  if (dataSource.value === 'empty') {
    requestAnimationFrame(() => { revealed.value = true; });
    return;
  }
  requestAnimationFrame(() => { revealed.value = true; });

  const chartGeneration = ++chartInitGeneration;
  const loadCharts = () => {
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

  const scheduleBotMount = () => {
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
  clearTimeout(toastTimer);
  Object.values(charts).forEach((c) => {
    if (c && typeof c.dispose === 'function') c.dispose();
  });
  botRuntime?.destroy();
});
</script>
