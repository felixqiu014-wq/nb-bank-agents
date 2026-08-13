<template>
  <div class="analysis-page">
    <!-- 标尺导航 -->
    <aside class="rail">
      <RouterLink class="rail-logo" to="/" aria-label="宁波银行首页"><img src="/assets/bon-logo.png" alt="宁波银行标志" /></RouterLink>
      <nav class="rail-nav" aria-label="主导航">
        <RouterLink to="/"><i>首</i><span>首页</span></RouterLink>
        <RouterLink class="active" to="/analysis"><i>析</i><span>经营分析</span></RouterLink>
        <button class="rail-nav-queue" type="button" @click="toggleTaskQueue"><i>队</i><span>任务队列</span></button>
        <RouterLink to="/ai-config"><i>置</i><span>AI配置</span></RouterLink>
      </nav>
      <span class="rail-foot">BANK OF NINGBO</span>
    </aside>

    <main class="stage">
      <header class="stage-top" data-reveal :class="{ in: revealed }" style="--i:0">
        <p class="eyebrow">Business Analysis · 经营洞察</p>
        <div class="mode-segment">
          <button type="button" :class="{ active: mode === 'cost' }" @click="switchMode('cost')">成本分析</button>
          <button type="button" :class="{ active: mode === 'profit' }" @click="switchMode('profit')">利润分析</button>
          <button type="button" :class="{ active: mode === 'cash' }" @click="switchMode('cash')">现金流分析</button>
        </div>
      </header>

      <div class="title-band" data-reveal :class="{ in: revealed }" style="--i:1">
        <div>
          <h1 class="display">经营分析智能体<i>。</i></h1>
        </div>
        <RouterLink class="back-upload-btn" :to="{ name: 'upload-review', query: { target: 'analysis' } }">← 返回上传资料</RouterLink>
      </div>

      <DataStateNotice :source="dataSource" target="analysis" />

      <section v-if="dataSource !== 'empty'" class="workspace" data-reveal :class="{ in: revealed }" style="--i:2">
        <div class="main-flow">
          <!-- ========== 成本分析模式 ========== -->
          <div class="mode-view" :hidden="mode !== 'cost'">
            <section class="panel chart-card">
              <div class="chart-head">
                <div><h2>集团总成本 · 经营杠杆堆叠面积图</h2><p>单位：万元</p></div>
              </div>
              <div class="chart-body"><div class="chart-box" ref="chartStackEl"></div></div>
            </section>
            <div class="half-grid">
              <section class="panel alert-panel">
                <div class="chart-head" style="padding:0"><div><h2>核心成本异常告警中心</h2><p>增速非对称性判定（阈值 15%）</p></div></div>
                <div class="alert-banner" :class="{ 'is-red': costAlertIsRed }" data-anchor="alert" role="button" tabindex="0" @click="lockAlertBanner(true)">
                  <span class="ab-tag">{{ costAlertIsRed ? '红灯预警 · 成本增速' : '数据状态 · 成本变化' }}</span>
                  {{ costAlertText }}
                </div>
                <div class="alert-banner" :class="{ 'is-red': salesAlertIsRed }" data-anchor="alertOk" role="button" tabindex="0" @click="lockAlertBanner(false)">
                  <span class="ab-tag">{{ salesAlertIsRed ? '红灯预警 · 销售费用' : '绿灯正常 · 销售费用' }}</span>
                  {{ salesAlertText }}
                </div>
              </section>
              <section class="panel chart-card">
                <div class="chart-head"><div><h2>各分子公司成本拉动变动额排行</h2><p>{{ analysisModel?.latestPeriod || '当前期间' }} vs {{ analysisModel?.previousPeriod || '上一期间' }}（万元）</p></div></div>
                <div class="chart-body"><div class="chart-box-half" ref="chartRankEl"></div></div>
              </section>
            </div>
          </div>

          <!-- ========== 利润分析模式 ========== -->
          <div class="mode-view" :hidden="mode !== 'profit'">
            <div class="half-grid">
              <section class="panel chart-card">
                <div class="chart-head"><div><h2>集团合并利润层层变动漏斗</h2><p>{{ analysisModel?.latestPeriod || '当前期间' }}</p></div></div>
                <div class="chart-body"><div class="chart-box" ref="chartFunnelEl"></div></div>
              </section>
              <section class="panel">
                <div class="chart-head"><div><h2>业财「剪刀差」异常触发器</h2><p>费用增速 &gt; 营收增速 + 15% 触发红灯</p></div></div>
                <div class="scissor-grid" ref="scissorGrid" @click="onScissorClick"></div>
              </section>
            </div>
          </div>

          <!-- ========== 现金流分析模式 ========== -->
          <div class="mode-view" :hidden="mode !== 'cash'">
            <section class="panel chart-card">
              <div class="chart-head"><div><h2>现金瀑布图 · 期初 → 期末完整变动路径</h2><p>{{ analysisModel?.latestPeriod || '当前期间' }} · 单位：万元</p></div></div>
              <div class="chart-body"><div class="chart-box" ref="chartWaterfallEl"></div></div>
            </section>
            <div class="half-grid">
              <section class="panel">
                <div class="chart-head"><div><h2>现金流风险预警中心</h2><p>阈值判定</p></div></div>
                <div class="warn-list" ref="warnList" @click="onWarnClick"></div>
                <div class="quality-strip">
                  <div class="quality-cell" :class="{ 'is-yellow': cashProfitRatioValue != null, 'is-green': cashProfitRatioValue != null && cashProfitRatioValue >= 1 }" data-anchor="quality" data-q="净现比" role="button" tabindex="0" @click="lockQuality('净现比')">
                    <span class="qc-label">净现比</span>
                    <div class="qc-value">{{ cashProfitRatioValue == null ? '--' : cashProfitRatioValue.toFixed(2) }}</div>
                    <div class="qc-note">{{ cashProfitRatioValue == null ? '缺少现金流量表或净利润字段，暂不计算' : '经营现金流 / 净利润，基于已上传数据计算' }}</div>
                  </div>
                  <div class="quality-cell" data-anchor="quality" data-q="现金周转天数" role="button" tabindex="0" @click="lockQuality('现金周转天数')">
                    <span class="qc-label">现金周转天数 CCC</span>
                    <div class="qc-value">--</div>
                    <div class="qc-note">缺少应收、存货和应付周转明细，暂不计算</div>
                  </div>
                </div>
              </section>
              <section class="panel chart-card">
                <div class="chart-head"><div><h2>各业务板块现金流贡献排行</h2><p>{{ analysisModel?.latestPeriod || '当前期间' }}经营活动现金流量净额（万元）</p></div></div>
                <div class="chart-body"><div class="chart-box-half" ref="chartSectorEl"></div></div>
              </section>
            </div>
          </div>
        </div>

        <!-- 右侧 AI 常驻挂件 -->
        <aside class="ai-panel" aria-label="经营分析 AI 挂件">
          <div class="ai-panel-head">
            <h3>经营分析助手</h3>
          </div>
          <div class="ai-panel-body">
            <div class="anchor-card is-empty" ref="anchorCard">尚未锁定分析对象<br>点击左侧图表 / 卡片锁定锚点</div>
            <div class="preset-row" ref="presetRow" hidden></div>
            <div id="chatFlow" style="display:contents"></div>
          </div>
          <div class="ai-panel-foot">
            <input ref="aiInput" type="text" placeholder="输入自然语言问题…" />
            <button class="send-btn" ref="aiSendBtn" type="button">发送</button>
          </div>
        </aside>
      </section>
    </main>

    <!-- 统一机器人挂载点（src/bot 唯一 runtime） -->
    <div ref="botRoot" data-bot-key="analysis"></div>
  </div>
</template>

<script setup>
import { onBeforeUnmount, onMounted, ref } from 'vue';
import { RouterLink } from 'vue-router';
import { useTaskQueue } from '../composables/useTaskQueue';
import { v2BotConfigs } from '../bot/v2-bot-configs';
import DataStateNotice from '../components/DataStateNotice.vue';
import { agentData } from '../domain/agent-data';
import { ensureEcharts } from '../utils/vendor-loader';
import { escapeHtml } from '../utils/text';
import '../styles/analysis.css';

const INK = '#222735', GOLD = '#FF8503', UP = '#16B33C', DOWN = '#F24B44', RISK = '#F24B44', MUTE = '#707684';
const { toggle: toggleTaskQueue } = useTaskQueue();
const axisText = { color: MUTE, fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, "Noto Sans", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif', fontSize: 10 };

function formatCompactAxisTooltip(params = []) {
  const items = Array.isArray(params) ? params : [params];
  const title = items[0]?.axisValueLabel || items[0]?.name || '';
  const rows = items.filter(item => item.seriesName !== '辅助').map(item => {
    const raw = Array.isArray(item.value) ? item.value[item.value.length - 1] : item.value;
    const value = Number(raw ?? 0);
    const displayValue = Number.isFinite(value) ? value.toLocaleString('zh-CN') : escapeHtml(raw);
    return `
      <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;margin-top:4px;">
        <span style="display:inline-flex;align-items:center;gap:5px;min-width:0;color:#5f6675;">${item.marker || ''}<b style="font-weight:500;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escapeHtml(item.seriesName || '')}</b></span>
        <strong style="flex:0 0 auto;color:#222735;font-family:monospace;">${displayValue}</strong>
      </div>
    `;
  }).join('');
  return `<div style="min-width:150px;max-width:220px;padding:2px 0;"><div style="margin-bottom:5px;color:#222735;font-weight:700;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escapeHtml(title)}</div>${rows}</div>`;
}

function compactAxisTooltip(axisPointer = {}, formatter = formatCompactAxisTooltip) {
  return {
    trigger: 'axis',
    axisPointer,
    confine: true,
    appendToBody: true,
    className: 'bi-compact-tooltip',
    backgroundColor: 'rgba(255,255,255,.98)',
    borderColor: 'rgba(34,39,53,.14)',
    borderWidth: 1,
    padding: [8, 10],
    extraCssText: 'max-width:240px;white-space:normal;box-shadow:0 14px 34px -22px rgba(34,39,53,.45);border-radius:4px;',
    formatter
  };
}

function compactItemTooltip(formatter) {
  return {
    trigger: 'item',
    confine: true,
    appendToBody: true,
    className: 'bi-compact-tooltip',
    backgroundColor: 'rgba(255,255,255,.98)',
    borderColor: 'rgba(34,39,53,.14)',
    borderWidth: 1,
    padding: [8, 10],
    extraCssText: 'max-width:220px;white-space:normal;box-shadow:0 14px 34px -22px rgba(34,39,53,.45);border-radius:4px;',
    formatter
  };
}

const charts = {};
let chartsReady = false;
let chartInitGeneration = 0;
let cancelChartSchedule = () => {};
const persistedAnalysisDataset = agentData.getDataset('analysis');
const analysisDataset = agentData.isSyntheticDataset(persistedAnalysisDataset) ? null : persistedAnalysisDataset;
const analysisModel = agentData.buildAnalysisModel(analysisDataset);
const dataSource = analysisModel ? 'uploaded' : 'empty';
const latestPeriodLabel = analysisModel?.latestPeriod || '当前期间';
const previousPeriodLabel = analysisModel?.previousPeriod || '上一期间';
const costSummary = analysisModel?.costSummary || null;
const costAlertIsRed = Boolean(costSummary?.comparable && costSummary.totalGrowth >= 15);
const salesAlertIsRed = Boolean(costSummary?.comparable && costSummary.salesGrowth >= 15);
const formatGrowth = (value) => `${value >= 0 ? '+' : ''}${Number(value || 0).toFixed(1)}%`;
const costAlertText = costSummary?.comparable
  ? `${latestPeriodLabel} vs ${previousPeriodLabel} 期间费用${formatGrowth(costSummary.totalGrowth)}，${costAlertIsRed ? '超过 15% 预警阈值，请结合底表穿透核验。' : '处于 15% 预警阈值以内。'}`
  : '已上传数据缺少可比较的期间费用字段，暂不做增速判断。';
const salesAlertText = costSummary?.comparable
  ? `${latestPeriodLabel} vs ${previousPeriodLabel} 销售费用${formatGrowth(costSummary.salesGrowth)}，${salesAlertIsRed ? '超过 15% 预警阈值，请复核收入与费用明细。' : '处于正常波动区间。'}`
  : '已上传数据未提供销售费用期间明细，暂不做单项预警判断。';
const cashProfitRatioValue = typeof analysisModel?.quality?.cashProfitRatio === 'number'
  ? analysisModel.quality.cashProfitRatio
  : null;

/* ---------- 锚点锁定协议 ---------- */
let anchorCtx = null;
const PRESETS = {
  stack:    ['🚨 定位成本变化主体', '🔍 穿透该成本构成', '📈 查看期间趋势'],
  alert:    ['⚡ 剖析激增原因', '📋 查看异常明细账', '📊 对比预算偏差'],
  rank:     ['🔍 穿透明细', '📊 对比集团均值', '📈 查看该公司连续趋势'],
  funnel:   ['🐳 挖出亏损黑洞', '🔧 拆解漏斗断层', '📊 对比上期结构'],
  scissor:  ['✂ 剖析费用失控点', '📋 查看收入与费用明细', '🎯 评估整改优先级'],
  waterfall:['🔍 穿透该科目变动明细', '📋 查看收付款方Top5', '📊 对比上月结构'],
  warning:  ['🚑 诊断失血原因', '⏳ 测算剩余安全期限', '📋 查看资金缺口明细'],
  sector:   ['🔍 剖析正/负贡献原因', '📊 对比回款与付款周期', '📋 查看该板块现金流构成'],
  quality:  ['📊 解读质量指标变化原因']
};

const anchorCard = ref(null);
const presetRow = ref(null);
const revealed = ref(false);

function lockAnchor(ctx) {
  anchorCtx = ctx;
  const card = anchorCard.value;
  card.className = 'anchor-card';
  card.innerHTML = `<span class="ac-kicker">已锁定分析对象</span><div class="ac-body">📌 ${escapeHtml(ctx.label)}</div>`;
  const row = presetRow.value;
  row.hidden = false;
  row.innerHTML = '';
  (PRESETS[ctx.source] || []).forEach((label) => {
    const btn = document.createElement('button');
    btn.className = 'preset-btn';
    btn.type = 'button';
    btn.textContent = label;
    btn.onclick = () => triggerAI(label);
    row.appendChild(btn);
  });
}
function clearAnchor() {
  anchorCtx = null;
  anchorCard.value.className = 'anchor-card is-empty';
  anchorCard.value.innerHTML = '尚未锁定分析对象<br>点击左侧图表 / 卡片锁定锚点';
  presetRow.value.hidden = true;
  presetRow.value.innerHTML = '';
}
window.MERIDIAN_ANCHOR = { lock: lockAnchor, clear: clearAnchor };

/* ---------- AI 输出：只通过已配置的 FastGPT 服务，不维护静态回答库 ---------- */

/* 机器人实例（v2 中为 window.v2BotRuntime；v3 保存 mountBot 返回值） */
let botRuntime = null;
let pendingAIQuestion = null;

function triggerAI(question) {
  const text = anchorCtx ? `【已锁定：${anchorCtx.label}】${question}` : question;
  const runtime = botRuntime;
  if (!runtime) {
    // 用户在机器人空闲加载完成前点击预置问题时保留最后一次意图，避免点击无效。
    pendingAIQuestion = text;
    return;
  }
  runtime.open();
  runtime.send(text);
}

/* ---------- 模式切换（懒初始化图表，切走时保持实例） ---------- */
const mode = ref('cost');
const inited = { cost: false, profit: false, cash: false };
function initializeModeChart(next) {
  if (!chartsReady || !window.echarts) return;
  const initFn = ({ cost: initCost, profit: initProfit, cash: initCash })[next];
  if (!initFn) return;
  if (!inited[next]) {
    inited[next] = true;
    initFn();
  } else {
    Object.values(charts).forEach((c) => c.resize());
  }
}
function switchMode(next) {
  if (next === mode.value) return;
  mode.value = next;
  initializeModeChart(next);
}

/* ---------- 成本分析 ---------- */
const chartStackEl = ref(null);
const chartRankEl = ref(null);
function initCost() {
  const months = analysisModel?.costTrend?.map(item => item.period) || [];
  const fixedCosts = analysisModel?.costTrend?.map(item => item.fixed) || [];
  const variableCosts = analysisModel?.costTrend?.map(item => item.variable) || [];
  charts.stack = window.echarts.init(chartStackEl.value);
  charts.stack.setOption({
    tooltip: compactAxisTooltip(),
    legend: { bottom: 0, textStyle: axisText, itemWidth: 12, itemHeight: 8 },
    grid: { left: 8, right: 18, top: 26, bottom: 26, containLabel: true },
    xAxis: { type: 'category', data: months, axisLabel: axisText, boundaryGap: false },
    yAxis: { type: 'value', axisLabel: axisText, splitLine: { lineStyle: { color: 'rgba(34,39,53,.08)' } } },
    series: [
      { name: '刚性固定成本', type: 'line', stack: 't', smooth: true, areaStyle: { color: 'rgba(34,39,53,.72)' },
        lineStyle: { color: INK, width: 1.5 }, itemStyle: { color: INK }, symbol: 'none',
        data: fixedCosts },
      { name: '弹性变动成本', type: 'line', stack: 't', smooth: true, areaStyle: { color: 'rgba(255,133,3,.55)' },
        lineStyle: { color: GOLD, width: 1.5 }, itemStyle: { color: GOLD }, symbol: 'none',
        data: variableCosts }
    ]
  });
  charts.stack.on('click', (p) => {
    window.MERIDIAN_ANCHOR.lock({
      source: 'stack',
      label: `全集团 | ${months[p.dataIndex]} | ${p.seriesName} ${Number(p.value || 0).toLocaleString('zh-CN')}万`
    });
  });

  const uploadedChanges = analysisModel?.costChanges?.filter(item => item.company !== '集团合计').slice(-8) || [];
  const companies = uploadedChanges.map(item => item.company);
  const deltas = uploadedChanges.map(item => Number(item.delta.toFixed(2)));
  const latestPeriod = analysisModel?.latestPeriod || '当前期间';
  charts.rank = window.echarts.init(chartRankEl.value);
  charts.rank.setOption({
    tooltip: compactAxisTooltip({ type: 'shadow' }),
    grid: { left: 8, right: 30, top: 10, bottom: 8, containLabel: true },
    xAxis: { type: 'value', axisLabel: axisText, splitLine: { lineStyle: { color: 'rgba(34,39,53,.08)' } } },
    yAxis: { type: 'category', data: companies, axisLabel: { ...axisText, fontSize: 11, color: INK } },
    series: [{
      name: '成本拉动变动额', type: 'bar', barWidth: 14,
      data: deltas.map((v) => ({ value: v, itemStyle: { color: v >= 0 ? DOWN : UP } })),
      label: { show: true, position: 'right', ...axisText, formatter: '{c}' }
    }]
  });
  charts.rank.on('click', (p) => {
    window.MERIDIAN_ANCHOR.lock({ source: 'rank', label: `${companies[p.dataIndex]} | ${latestPeriod}成本拉动 ${deltas[p.dataIndex] >= 0 ? '+' : ''}${deltas[p.dataIndex]}万` });
  });
}

function lockAlertBanner(isRed) {
  window.MERIDIAN_ANCHOR.lock({
    source: 'alert',
    label: isRed
      ? `成本变化 | ${latestPeriodLabel} vs ${previousPeriodLabel} ${formatGrowth(costSummary?.totalGrowth || 0)}`
      : `销售费用 | ${latestPeriodLabel} vs ${previousPeriodLabel} ${formatGrowth(costSummary?.salesGrowth || 0)}`
  });
}

/* ---------- 利润分析 ---------- */
const chartFunnelEl = ref(null);
function initProfit() {
  const latestPeriod = analysisModel?.latestPeriod || '当前期间';
  charts.funnel = window.echarts.init(chartFunnelEl.value);
  charts.funnel.setOption({
    tooltip: compactItemTooltip(p => `${escapeHtml(p.name)}：${Number(p.value || 0).toLocaleString('zh-CN')} 万元`),
    series: [{
      type: 'funnel', left: '8%', right: '8%', top: 12, bottom: 12,
      sort: 'descending', gap: 4,
      label: { show: true, position: 'inside', formatter: '{b}\n{c} 万', color: '#FFFFFF', fontSize: 11 },
      itemStyle: { borderColor: '#F5F5F5', borderWidth: 2 },
      data: (analysisModel?.profitFunnel || [])
        .map((item, index) => ({ ...item, itemStyle: { color: [INK, GOLD, UP][index] } }))
    }]
  });
  charts.funnel.on('click', (p) => {
    window.MERIDIAN_ANCHOR.lock({ source: 'funnel', label: `集团合并 | ${latestPeriod}${p.name} ${Number(p.value || 0).toLocaleString('zh-CN')}万` });
  });

  const signedPercent = value => `${value >= 0 ? '+' : ''}${Number(value.toFixed(1))}%`;
  const SCISSOR = (analysisModel?.scissor || []).slice(0, 8).map(item => ({
    name: item.company,
    rev: signedPercent(item.revenueGrowth),
    fee: signedPercent(item.feeGrowth),
    gap: Number(item.gap.toFixed(1)),
    red: item.gap >= 10
  }));
  scissorGrid.value.innerHTML = SCISSOR.map((s, i) => `
    <div class="scissor-card ${s.red ? 'is-red' : ''}" data-idx="${i}" role="button" tabindex="0">
      <div class="sc-name">${escapeHtml(s.name)} ${s.red ? '🚨' : '✅'}</div>
      <div class="sc-nums"><span>营收 ${escapeHtml(s.rev)}</span><span>费用 ${escapeHtml(s.fee)}</span></div>
      <div class="sc-gap">剪刀差 ${escapeHtml(s.gap)}%${s.red ? ' · 红灯预警' : ''}</div>
    </div>`).join('');
  scissorGrid.value._SCISSOR = SCISSOR;
}

const scissorGrid = ref(null);
function onScissorClick(event) {
  const card = event.target.closest('.scissor-card');
  if (!card) return;
  const s = scissorGrid.value?._SCISSOR?.[Number(card.dataset.idx)];
  if (!s) return;
  window.MERIDIAN_ANCHOR.lock({ source: 'scissor', label: `${s.name} | 剪刀差 ${s.gap}% | ${s.red ? '费用增速超收入增速' : '增速匹配正常'}` });
}

/* ---------- 现金流分析 ---------- */
const chartWaterfallEl = ref(null);
const chartSectorEl = ref(null);
const warnList = ref(null);
function initCash() {
  const SEGS = (analysisModel?.cashWaterfall || []).map(item => ({
    name: item.name,
    v: item.value,
    total: item.total
  }));
  let cum = 0;
  const bases = [], heights = [], colors = [];
  SEGS.forEach((s, i) => {
    if (s.total) {
      bases.push(0); heights.push(s.v); colors.push(INK);
      if (i === 0) cum = s.v;
    } else {
      if (s.v >= 0) { bases.push(cum); heights.push(s.v); cum += s.v; colors.push(UP); }
      else { cum += s.v; bases.push(cum); heights.push(-s.v); colors.push(DOWN); }
    }
  });
  charts.waterfall = window.echarts.init(chartWaterfallEl.value);
  charts.waterfall.setOption({
    tooltip: compactAxisTooltip({ type: 'shadow' }, (ps = []) => {
      const item = ps.find(p => p.seriesIndex === 1) || ps[1] || ps[0];
      const seg = SEGS[item?.dataIndex || 0];
      if (!seg) return '';
      return `<div style="max-width:220px;"><b>${escapeHtml(seg.name)}</b><br><span style="color:#707684;">变动金额</span> <strong style="font-family:monospace;color:#222735;">${Number(seg.v || 0).toLocaleString('zh-CN')} 万元</strong></div>`;
    }),
    grid: { left: 8, right: 18, top: 20, bottom: 8, containLabel: true },
    xAxis: { type: 'category', data: SEGS.map((s) => s.name), axisLabel: { ...axisText, interval: 0 } },
    yAxis: { type: 'value', axisLabel: axisText, splitLine: { lineStyle: { color: 'rgba(34,39,53,.08)' } } },
    series: [
      { type: 'bar', stack: 'w', data: bases, itemStyle: { color: 'transparent' }, silent: true, barWidth: 26 },
      { type: 'bar', stack: 'w', data: heights.map((h, i) => ({ value: h, itemStyle: { color: colors[i] } })) }
    ]
  });
  charts.waterfall.on('click', (p) => {
    const seg = SEGS[p.dataIndex];
    if (!seg || seg.total) return;
    window.MERIDIAN_ANCHOR.lock({
      source: 'waterfall',
      label: seg.name === '经营流出'
        ? `经营现金流出 | ${analysisModel?.latestPeriod || '当前期间'} ${seg.v}万`
        : seg.name === '投资净影响'
          ? `投资活动净影响 | ${analysisModel?.latestPeriod || '当前期间'} ${seg.v}万`
          : `${seg.name} | ${analysisModel?.latestPeriod || '当前期间'} ${seg.v}万`
    });
  });

  const latestPeriod = analysisModel?.latestPeriod || '当前期间';
  const operatingNet = SEGS
    .filter(segment => segment.name === '经营流入' || segment.name === '经营流出')
    .reduce((sum, segment) => sum + segment.v, 0);
  const negativeSector = (analysisModel?.sectorContribution || []).find(item => item.value < 0);
  const hasCashFlowData = Boolean(analysisModel?.counts.cashFlows);
  const WARNS = [
    ...(!hasCashFlowData ? [{
      c: GOLD,
      t: `${latestPeriod} 未上传现金流量表，现金流风险暂无法完整判定，请补充资料`,
      ctx: `${latestPeriod} 缺少现金流量表`
    }] : []),
    ...(hasCashFlowData && operatingNet < 0 ? [{ 
      c: RISK,
      t: `经营现金流为负（${latestPeriod} ${operatingNet.toLocaleString('zh-CN')} 万元），请立即关注`,
      ctx: `经营现金流为负 | ${latestPeriod} ${operatingNet} 万元`
    }] : []),
    ...(cashProfitRatioValue != null && cashProfitRatioValue < 1 ? [{
      c: DOWN,
      t: `净现比低于 1（${cashProfitRatioValue.toFixed(2)}），利润现金含量需要复核`,
      ctx: `净现比偏低 | ${latestPeriod}`
    }] : []),
    ...(negativeSector ? [{
      c: DOWN,
      t: `${negativeSector.company} 经营现金流为负（${negativeSector.value.toLocaleString('zh-CN')} 万元），请穿透回款与付款明细`,
      ctx: `${negativeSector.company} 经营现金流 | ${negativeSector.value} 万元`
    }] : []),
    ...(hasCashFlowData && operatingNet >= 0 && !negativeSector && cashProfitRatioValue != null && cashProfitRatioValue >= 1 ? [{
      c: UP,
      t: `${latestPeriod} 暂未生成现金流风险预警`,
      ctx: `${latestPeriod} 暂无现金流风险预警`
    }] : [])
  ];
  warnList.value.innerHTML = WARNS.map((w, i) => `
    <div class="warn-item" data-idx="${i}" role="button" tabindex="0">
      <span class="wi-dot" style="background:${w.c}"></span><span>${escapeHtml(w.t)}</span>
    </div>`).join('');
  warnList.value._WARNS = WARNS;

  const SECTORS = (analysisModel?.sectorContribution || []).map(item => item.company);
  const FLOWS = (analysisModel?.sectorContribution || []).map(item => item.value);
  charts.sector = window.echarts.init(chartSectorEl.value);
  charts.sector.setOption({
    tooltip: compactAxisTooltip({ type: 'shadow' }),
    grid: { left: 8, right: 40, top: 10, bottom: 8, containLabel: true },
    xAxis: { type: 'value', axisLabel: axisText, splitLine: { lineStyle: { color: 'rgba(34,39,53,.08)' } } },
    yAxis: { type: 'category', data: SECTORS, axisLabel: { ...axisText, fontSize: 10, color: INK } },
    series: [{
      type: 'bar', barWidth: 13,
      data: FLOWS.map((v) => ({ value: v, itemStyle: { color: v >= 0 ? UP : DOWN } })),
      label: { show: true, position: 'right', ...axisText, formatter: (p) => `${FLOWS[p.dataIndex].toLocaleString('zh-CN')}${FLOWS[p.dataIndex] < 0 ? ' · 需关注' : ''}` }
    }]
  });
  charts.sector.on('click', (p) => {
    window.MERIDIAN_ANCHOR.lock({
      source: 'sector',
      label: `${SECTORS[p.dataIndex]} | ${analysisModel?.latestPeriod || '当前期间'}经营现金流 ${FLOWS[p.dataIndex]}万`
    });
  });
}

function onWarnClick(event) {
  const item = event.target.closest('.warn-item');
  if (!item) return;
  const warning = warnList.value?._WARNS?.[Number(item.dataset.idx)];
  if (warning) window.MERIDIAN_ANCHOR.lock({ source: 'warning', label: warning.ctx });
}

function lockQuality(q) {
  window.MERIDIAN_ANCHOR.lock({ source: 'quality', label: `现金流质量 | ${q}` });
}

/* ---------- 机器人 ---------- */
const botRoot = ref(null);
let botMountGeneration = 0;
let cancelBotSchedule = () => {};

async function mountAnalysisBot() {
  const generation = ++botMountGeneration;
  const baseConfig = v2BotConfigs.analysis;
  if (!baseConfig) {
    console.error('[AnalysisView] 未找到机器人配置：analysis');
    return;
  }
  const TOUR_ACTION = { label: '📖 页面引导', type: 'local', action: 'replayTour' };
  const hooks = {
    getContext: () => ({ page: 'analysis', anchor: anchorCtx ? anchorCtx.label : '' }),
    variables: (ctx) => ({ anchor: ctx.anchor || '' })
  };

  try {
    const { registerBot, mountBot } = await import('../bot/index');
    if (generation !== botMountGeneration || !botRoot.value) return;
    registerBot('analysis', {
      ...baseConfig,
      variables: hooks.variables,
      quickActions: [...(baseConfig.quickActions || []), TOUR_ACTION]
    });
    if (generation !== botMountGeneration || !botRoot.value) return;
    botRuntime = mountBot('analysis', botRoot.value, {
      actions: {
        replayTour: () => '已为你重新打开页面引导。'
      },
      getContext: hooks.getContext
    });
    if (pendingAIQuestion) {
      const question = pendingAIQuestion;
      pendingAIQuestion = null;
      botRuntime.open();
      void botRuntime.send(question);
    }
  } catch (error) {
    if (generation === botMountGeneration) console.error('[AnalysisView] 机器人挂载失败：', error);
  }
}

/* ---------- 初始化 ---------- */
function handleResize() {
  Object.values(charts).forEach((c) => c.resize());
}

onMounted(() => {
  document.title = '经营分析看板 · 财资智能体';
  if (dataSource === 'empty') {
    requestAnimationFrame(() => { revealed.value = true; });
    return;
  }
  requestAnimationFrame(() => { revealed.value = true; });

  const chartGeneration = ++chartInitGeneration;
  const loadCharts = () => {
    cancelChartSchedule = () => {};
    void ensureEcharts().then(() => {
      if (chartGeneration !== chartInitGeneration || !window.echarts) return;
      chartsReady = true;
      initializeModeChart(mode.value);
    }).catch(error => {
      if (chartGeneration === chartInitGeneration) console.error('[AnalysisView] 图表加载失败：', error);
    });
  };
  let chartTimerId = 0;
  const chartFrameId = window.requestAnimationFrame(() => {
    // 延后到首帧之后再请求 ECharts，避免第三方脚本抢占首屏主线程。
    chartTimerId = setTimeout(loadCharts, 120);
  });
  cancelChartSchedule = () => {
    window.cancelAnimationFrame(chartFrameId);
    if (chartTimerId) clearTimeout(chartTimerId);
  };

  const scheduleBotMount = () => {
    cancelBotSchedule = () => {};
    void mountAnalysisBot();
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
  chartsReady = false;
  pendingAIQuestion = null;
  cancelChartSchedule();
  cancelChartSchedule = () => {};
  cancelBotSchedule();
  cancelBotSchedule = () => {};
  window.removeEventListener('resize', handleResize);
  Object.values(charts).forEach((c) => {
    if (c && typeof c.dispose === 'function') c.dispose();
  });
  botRuntime?.destroy();
  delete window.MERIDIAN_ANCHOR;
});
</script>
