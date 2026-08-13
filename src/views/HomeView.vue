<template>
  <div class="home-page" :class="{ 'detail-open': selectedAgent }">
    <aside class="rail">
      <RouterLink class="rail-logo" to="/" aria-label="宁波银行首页">
        <img src="/assets/bon-logo.png" alt="宁波银行标志" />
      </RouterLink>
      <nav class="rail-nav" aria-label="主导航">
        <RouterLink class="active" to="/"><i>首</i><span>首页</span></RouterLink>
        <button class="rail-nav-queue" type="button" @click="toggleTaskQueue"><i>队</i><span>任务队列</span></button>
        <RouterLink to="/ai-config"><i>置</i><span>AI配置</span></RouterLink>
      </nav>
      <span class="rail-foot">BANK OF NINGBO</span>
    </aside>

    <main class="stage home-stage">
      <header class="stage-top" data-reveal :class="{ in: revealed }" style="--i:0">
        <p class="eyebrow">财资智能体矩阵</p>
        <div class="top-meta">
          <span class="meta-chip mono">{{ clock }}</span>
          <details class="account-menu">
            <summary class="account-trigger" aria-label="打开我的账户菜单">
              <span class="account-avatar">吴</span>
              <span>我的账户</span>
              <span class="account-caret">⌄</span>
            </summary>
            <div class="account-popover" role="menu" aria-label="我的账户">
              <div class="account-head">
                <span class="big-avatar">吴</span>
                <div class="account-user"><b>吴跃</b><span>已登录</span></div>
              </div>
              <div class="account-list">
                <button v-for="item in accountItems" :key="item" class="account-item" type="button">
                  <strong>{{ item }}</strong><i class="arrow">›</i>
                </button>
                <button class="account-item logout" type="button"><strong>登出</strong></button>
              </div>
            </div>
          </details>
        </div>
      </header>

      <section class="matrix-layout">
        <div class="left-stack">
          <div class="filters" data-reveal :class="{ in: revealed }" style="--i:2" aria-label="智能体筛选">
            <button
              v-for="filter in filters"
              :key="filter"
              class="filter-btn"
              :class="{ active: activeFilter === filter }"
              type="button"
              @click="setFilter(filter)"
            >{{ filter }}</button>
          </div>

          <section class="agent-board" aria-label="智能体列表">
            <article
              v-for="(agent, index) in visibleAgents"
              :key="agent.key"
              class="agent-card"
              :data-agent="agent.key"
              :data-cat="agent.categories.join(' ')"
              :data-no="agent.no"
              data-reveal
              :style="{ '--i': index + 3 }"
              :class="{ ready: agent.ready, active: selectedAgent?.key === agent.key, in: revealed }"
              @click="openDetail(agent)"
            >
              <div class="agent-head"><span class="agent-mark">{{ agent.mark }}</span><span class="agent-status">{{ agent.status }}</span></div>
              <h2 class="agent-name">{{ agent.title }}</h2>
              <p class="agent-desc">{{ agent.shortDesc }}</p>
              <div class="agent-tags"><span v-for="tag in agent.tags" :key="tag">{{ tag }}</span></div>
              <div class="agent-foot">
                <RouterLink v-if="agent.route" class="agent-action" :to="agent.route" @click.stop>进入 <i>→</i></RouterLink>
                <button v-else class="agent-action" type="button">查看 <i>→</i></button>
              </div>
            </article>
          </section>
        </div>

        <aside class="panel-ink detail-panel" :class="{ show: selectedAgent }" aria-label="智能体详情">
          <button class="detail-close" type="button" aria-label="关闭详情" @click="closeDetail">×</button>
          <template v-if="selectedAgent">
            <span class="detail-kicker">{{ selectedAgent.kicker }}</span>
            <h2 class="detail-title">{{ selectedAgent.title }}</h2>
            <p class="detail-desc">{{ selectedAgent.desc }}</p>
            <div class="detail-metrics">
              <div v-for="([value, label]) in selectedAgent.metrics" :key="label"><b>{{ value }}</b><span>{{ label }}</span></div>
            </div>
            <ul class="capability-list"><li v-for="cap in selectedAgent.capabilities" :key="cap">{{ cap }}</li></ul>
            <div class="workflow">
              <div v-for="([name, width]) in selectedAgent.flow" :key="name" class="workflow-row">
                <span>{{ name }}</span><span class="workflow-bar"><i :style="{ '--w': width }"></i></span>
              </div>
            </div>
            <div class="detail-cta">
              <RouterLink v-if="selectedAgent.route" class="btn" :to="selectedAgent.route"><span>进入智能体</span><span class="arr">→</span></RouterLink>
              <button v-else class="btn line" type="button"><span>查看能力卡</span></button>
              <RouterLink class="btn line" to="/ai-config"><span>配置助手</span></RouterLink>
            </div>
          </template>
        </aside>
      </section>

    </main>

    <div ref="assistantRoot" data-bot-key="home"></div>
  </div>
</template>

<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from 'vue';
import { RouterLink } from 'vue-router';
import { useTaskQueue } from '../composables/useTaskQueue';
import '../styles/home.css';

const { toggle: toggleTaskQueue } = useTaskQueue();

const filters = ['全部', '核算', '资金', '经营分析', '内控'];
const accountItems = ['设置', '权限管理', '帮助中心', '开发中心'];
const activeFilter = ref('全部');
const selectedAgent = ref(null);
const clock = ref('--');
const revealed = ref(false);
const assistantRoot = ref(null);
let clockTimer;
let botRuntime;
let botLoadGeneration = 0;
let cancelBotSchedule = () => {};
function handleKeydown(event) {
  if (event.key === 'Escape') closeDetail();
}

const agents = [
  { key: 'forecast', no: '01', mark: '测', status: '已接入', ready: true, categories: ['资金'], title: '资金预测智能体', shortDesc: '现金流滚动预测，支持沙盘推演、底表穿透与覆盖判定。', tags: ['现金流', '沙盘推演', '风险预警'], route: { name: 'upload-review', query: { target: 'forecast' } }, kicker: 'CASH / ROLLING', desc: '现金流滚动预测，支持沙盘推演、底表穿透与覆盖判定。适合每日资金例会、月末资金排布和大额付款前置评估。', metrics: [['滚动', '预测周期'], ['5类', '底表来源'], ['24h', '风险监测']], capabilities: ['综合水位、经营 / 投资 / 筹资活动曲线切换', '授信提款、票据冲抵、理财购买、付款延期四类沙盘', '点击节点穿透到底表，并保留人工覆盖记录'], flow: [['数据接入', '92%'], ['预测计算', '96%'], ['风险预警', '88%']] },
  { key: 'financing', no: '02', mark: '融', status: '已接入', ready: true, categories: ['资金', '内控'], title: '融资管理智能体', shortDesc: '合同台账解析、利率敏感性监测、还款计划与融资报告生成。', tags: ['融资台账', 'LPR', '报告生成'], route: { name: 'upload-review', query: { target: 'financing' } }, kicker: 'FINANCING / REPORT', desc: '解析融资文档、合同台账与额度数据，生成融资结构、利率敏感性、还款计划和风控建议。', metrics: [['6章', '分析报告'], ['2类', '维护入口'], ['Word', '一键导出']], capabilities: ['融资合同、授信额度、LPR、还款计划自动归集', '利率变动和额度占用对现金成本的影响测算', '财务主管一键采纳、覆盖判定或手动修改'], flow: [['解析队列', '90%'], ['报告生成', '94%'], ['主管确认', '84%']] },
  { key: 'transfer', no: '03', mark: '调', status: '策略', ready: false, categories: ['资金'], title: '资金调拨智能体', shortDesc: '跨账户水位监测、资金归集建议与调拨优先级排序。', tags: ['资金归集', '头寸平衡', '审批建议'], kicker: 'CASH / ALLOCATION', desc: '面向集团或多账户资金管理，识别低效沉淀资金，给出归集、调拨和账户水位平衡建议。', metrics: [['多账户', '水位监控'], ['T+0', '调拨建议'], ['3级', '优先级']], capabilities: ['跨账户余额、可用额度和当日付款计划联动', '识别可归集资金与不可动用资金', '生成调拨优先级、预计到账与审批说明'], flow: [['账户读取', '88%'], ['缺口匹配', '92%'], ['调拨建议', '86%']] },
  { key: 'bill', no: '04', mark: '票', status: '策略', ready: false, categories: ['资金'], title: '票据管理智能体', shortDesc: '票据到期、贴现、背书与冲抵策略，联动现金流水位。', tags: ['银票商票', '贴现测算', '到期提醒'], kicker: 'BILL / ASSET', desc: '围绕银票、商票和承兑到期进行资产化管理，辅助判断贴现、背书、持有到期或冲抵付款。', metrics: [['票据池', '动态'], ['贴现', '成本测算'], ['到期', '提醒']], capabilities: ['票据资产按到期日、出票方、银行、可用状态分层', '贴现成本与资金缺口联动测算', '票据背书和冲抵对现金流的替代价值评估'], flow: [['票据识别', '91%'], ['成本测算', '85%'], ['策略建议', '88%']] },
  { key: 'fx', no: '05', mark: '汇', status: '风控', ready: false, categories: ['资金', '内控'], title: '汇率避险智能体', shortDesc: '外币敞口识别、远期锁汇建议、汇兑损益情景推演。', tags: ['外汇敞口', '锁汇', '情景压力'], kicker: 'FX / HEDGE', desc: '识别外币应收应付和借款敞口，结合汇率情景给出远期、掉期或自然对冲建议。', metrics: [['币种', '多敞口'], ['VaR', '压力测试'], ['远期', '锁汇建议']], capabilities: ['外币现金流、订单、借款与应收应付统一敞口', '汇率上下行情景下的损益敏感性', '按期限和金额拆分锁汇节奏建议'], flow: [['敞口识别', '86%'], ['情景推演', '89%'], ['避险建议', '82%']] },
  { key: 'credit', no: '06', mark: '信', status: '风控', ready: false, categories: ['资金', '内控'], title: '授信额度智能体', shortDesc: '授信占用、到期结构、额度缺口与提款节奏建议。', tags: ['额度占用', '提款节奏', '到期结构'], kicker: 'CREDIT / LIMIT', desc: '跟踪已批额度、已提款、未提款、到期和担保条件，判断融资后备空间与短期可提款能力。', metrics: [['额度', '占用率'], ['到期', '结构'], ['缺口', '预判']], capabilities: ['银行维度授信、提款、担保和抵质押条件跟踪', '未来 30 / 60 / 90 天额度到期集中度判断', '结合现金流缺口给出提款节奏'], flow: [['额度归集', '90%'], ['可用判断', '93%'], ['提款节奏', '87%']] },
  { key: 'recon', no: '07', mark: '核', status: '运营', ready: false, categories: ['核算', '内控'], title: '收付款核销智能体', shortDesc: '流水、应收应付与发票匹配，输出异常核销清单。', tags: ['流水识别', '往来核销', '异常清单'], kicker: 'OPS / RECON', desc: '自动匹配银行流水、应收应付、发票和合同事项，输出未核销、异常金额和疑似重复付款。', metrics: [['流水', '自动识别'], ['异常', '清单'], ['核销', '建议']], capabilities: ['流水摘要、往来单位和金额多规则匹配', '识别未达账项、重复付款和金额偏差', '形成核销差异清单和处理建议'], flow: [['流水解析', '88%'], ['匹配核销', '91%'], ['异常输出', '86%']] },
  { key: 'analysis', no: '08', mark: '析', status: '已接入', ready: true, categories: ['经营分析', '资金'], title: '经营分析智能体', shortDesc: '成本 / 利润 / 现金流三大看板，锚点锁定 + AI 穿透归因。', tags: ['成本归因', '利润漏斗', '现金瀑布'], route: { name: 'upload-review', query: { target: 'analysis' } }, kicker: 'OPS / INSIGHT', desc: '上传利润表、科目余额表与资产负债表，成本 / 利润 / 现金流三大看板自由切换；点击图表锁定分析锚点，AI 按需穿透归因。', metrics: [['3类', '分析看板'], ['锚点', '穿透归因'], ['W05', '预警规则']], capabilities: ['成本：固定变动堆叠面积图 + 异常告警 + 拉动排行', '利润：合并利润漏斗 + 业财剪刀差触发器', '现金流：瀑布图 + 风险预警中心 + 板块贡献排行'], flow: [['报表解析', '92%'], ['锚点归因', '95%'], ['预警判定', '89%']] },
  { key: 'audit', no: '09', mark: '审', status: '已接入', ready: true, categories: ['内控'], title: '申请辅助审核智能体', shortDesc: '开户 / 融资 / 预算申请材料接收、规则校验与审批意见生成。', tags: ['材料校验', '白名单', '审批意见'], route: { name: 'audit' }, kicker: 'AUDIT / COMPLIANCE', desc: '覆盖开户、账户变更销户、融资申请与预算活动审核：材料接收分类、要素提取、规则校验、审批意见生成。', metrics: [['6类', '审核场景'], ['4步', '审核流程'], ['Word', '报告导出']], capabilities: ['材料完整性自动比对，缺失即时提示', '白名单 / 银企直联 / 开户必要性合规校验', '审批意见一键采纳、覆盖判定或手动修改'], flow: [['材料分类', '90%'], ['规则校验', '93%'], ['意见生成', '91%']] },
  { key: 'reimburse', no: '10', mark: '票', status: '已接入', ready: true, categories: ['核算', '内控'], title: '发票报销智能体', shortDesc: '发票 + 支付记录实体抽取，AI 逐单复核：合理放行、存疑提示、违规打回。', tags: ['三单匹配', '规则复核', '打回'], route: { name: 'upload-review', query: { target: 'reimburse' } }, kicker: 'EXPENSE / REVIEW', desc: '发票与支付记录经统一上传链路完成实体抽取，AI 按规则引擎逐单复核：三单匹配、连号拆票、费用标准、重复报销，合理项放行、违规项打回。', metrics: [['6条', '复核规则'], ['三单', '一致性匹配'], ['人工', '覆盖判定']], capabilities: ['发票真伪查验 + 连号拆票检测', '发票 × 支付 × 报销单三单一致性匹配', '费用标准比对与重复报销检测，违规直接打回'], flow: [['实体抽取', '91%'], ['规则复核', '94%'], ['打回判定', '88%']] }
];

const visibleAgents = computed(() => activeFilter.value === '全部'
  ? agents
  : agents.filter(agent => agent.categories.includes(activeFilter.value)));

function setFilter(filter) {
  activeFilter.value = filter;
  selectedAgent.value = null;
}

function openDetail(agent) {
  selectedAgent.value = agent;
}

function closeDetail() {
  selectedAgent.value = null;
}

function tick() {
  clock.value = new Date().toTimeString().slice(0, 5);
}

onMounted(async () => {
  tick();
  clockTimer = window.setInterval(tick, 1000);
  await nextTick();
  requestAnimationFrame(() => { revealed.value = true; });
  window.addEventListener('keydown', handleKeydown);
  // 机器人不是首屏核心内容，先让首页完成绘制，再在浏览器空闲时加载运行时。
  const generation = ++botLoadGeneration;
  const loadBot = async () => {
    try {
      if (!assistantRoot.value || generation !== botLoadGeneration) return;
      const { mountBot } = await import('../bot/index');
      if (generation !== botLoadGeneration || !assistantRoot.value) return;
      botRuntime = mountBot('home', assistantRoot.value);
    } catch (error) {
      if (generation === botLoadGeneration) console.error('首页机器人挂载失败：', error);
    }
  };
  let timerId = 0;
  const frameId = window.requestAnimationFrame(() => {
    // 确保首帧完成后再加载机器人，避免空闲回调抢在 FCP 前执行。
    timerId = window.setTimeout(loadBot, 300);
  });
  cancelBotSchedule = () => {
    window.cancelAnimationFrame(frameId);
    if (timerId) window.clearTimeout(timerId);
  };
});

onBeforeUnmount(() => {
  botLoadGeneration += 1;
  cancelBotSchedule();
  cancelBotSchedule = () => {};
  window.clearInterval(clockTimer);
  window.removeEventListener('keydown', handleKeydown);
  botRuntime?.destroy();
});
</script>
