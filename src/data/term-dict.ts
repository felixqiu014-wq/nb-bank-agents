// 术语词典：全站唯一术语解释数据源（scope-rails-spec §1.3 GlossTooltip + TermDict）。
// 职责：GlossTooltip 组件 / v-gloss 指令 / 轨道胶囊 / 规则 ref / 机器人回答共用一份词典；
//       词典数据单一来源，禁止业务页新写气泡或第二套解释体系。
// 初始登记 = 规格 §1.3 登记表（8 份场景文档 T9 汇总）；
// 场景接入时用 registerTerms 补充（如付款审核页 REIMBURSE_TERMS）。

/** 术语条目：term 为规范词，alias 为同义写法（查询与自动标注均命中）。 */
export interface TermEntry {
  term: string;
  /** 同义写法，如 '银企直联' ≡ '银企直连'。 */
  alias?: string[];
  /** 一句话释义（气泡主文）。 */
  brief: string;
  /** 可展开详情（P2 预留，本版不渲染）。 */
  detail?: string;
  category?: 'rate' | 'credit' | 'bill' | 'review' | 'config' | 'flow';
}

/** 初始登记词典：key = 规范术语。 */
export const TERM_DICT: Record<string, TermEntry> = {
  /* ---------- 利率类 ---------- */
  LPR: {
    term: 'LPR',
    alias: ['贷款市场报价利率'],
    brief: '贷款市场报价利率（Loan Prime Rate），由报价行每月报价形成，是贷款利率定价的基准，常见 1 年期与 5 年期以上两档。',
    category: 'rate'
  },
  LIBOR: {
    term: 'LIBOR',
    alias: ['伦敦银行间同业拆借利率'],
    brief: '伦敦银行间同业拆借利率（London Interbank Offered Rate），曾是全球贷款与衍生品定价基准，正逐步被 SOFR 等无风险利率替代。',
    category: 'rate'
  },

  /* ---------- 授信 / 资金类 ---------- */
  敞口: {
    term: '敞口',
    alias: ['风险敞口'],
    brief: '尚未被抵押物、保证金等覆盖的风险暴露金额，是授信与担保管理中衡量潜在损失的核心指标。',
    category: 'credit'
  },
  授信占用: {
    term: '授信占用',
    brief: '已使用或承诺的授信额度部分；占用后可用余额减少，还款或释放后恢复。',
    category: 'credit'
  },
  银企直联: {
    term: '银企直联',
    alias: ['银企直连'],
    brief: '企业资金系统与银行核心系统直连接口，实现余额查询、指令下发的实时交互，减少人工出纳操作。',
    category: 'credit'
  },
  头寸: {
    term: '头寸',
    brief: '资金或资产的可动用余额；正头寸为资金盈余、负头寸为资金缺口，是流动性管理的关键变量。',
    category: 'credit'
  },
  履约保证金: {
    term: '履约保证金',
    brief: '为保证合同义务履行而缴纳的保证金，履约无违约情形的予以退还。',
    category: 'credit'
  },
  信用证保证金: {
    term: '信用证保证金',
    brief: '开立信用证时按一定比例缴存的保证金，用于覆盖开证行的垫款风险。',
    category: 'credit'
  },
  白名单: {
    term: '白名单',
    brief: '经审核纳入授信或准入范围的客户 / 供应商名单，名单内可走简化或免审流程。',
    category: 'credit'
  },
  EBITDA: {
    term: 'EBITDA',
    alias: ['息税折旧摊销前利润'],
    brief: '息税折旧摊销前利润（Earnings Before Interest, Taxes, Depreciation and Amortization），衡量经营性现金盈利能力的常用指标。',
    category: 'credit'
  },
  流动比率: {
    term: '流动比率',
    brief: '流动资产 ÷ 流动负债，衡量短期偿债能力，通常以不低于 2 为稳健参考。',
    category: 'credit'
  },
  资产负债率: {
    term: '资产负债率',
    brief: '负债总额 ÷ 资产总额，衡量财务杠杆与长期偿债风险，行业差异明显。',
    category: 'credit'
  },

  /* ---------- 票据类 ---------- */
  贴现: {
    term: '贴现',
    brief: '持票人在票据到期前将未到期票据转让给银行，银行扣除贴现息后支付现金的融资行为。',
    category: 'bill'
  },
  托收: {
    term: '托收',
    brief: '委托银行向付款人收取款项的结算方式，分为光票托收与跟单托收，付款人见单后承付。',
    category: 'bill'
  },
  背书转让: {
    term: '背书转让',
    brief: '持票人在票据背面签章后转让给他人；背书人需对票据的真实性承担连带责任。',
    category: 'bill'
  },
  银承: {
    term: '银承',
    alias: ['银行承兑汇票'],
    brief: '银行承兑汇票，由银行承诺到期付款的票据，信用等级高、贴现成本低。',
    category: 'bill'
  },
  商承: {
    term: '商承',
    alias: ['商业承兑汇票'],
    brief: '商业承兑汇票，由企业承兑付款，依赖出票人信用，流通性弱于银承。',
    category: 'bill'
  },
  财司: {
    term: '财司',
    alias: ['财务公司'],
    brief: '财务公司（企业集团内部金融机构）承兑或贴现的票据，信用介于银承与商承之间。',
    category: 'bill'
  },
  到期窗口: {
    term: '到期窗口',
    brief: '票据到期的集中时间段；临近到期的票据流动性下降，需提前安排资金或续做业务。',
    category: 'bill'
  },
  拆票: {
    term: '拆票',
    alias: ['拆分开票'],
    brief: '将一笔大额开票需求拆分为多张小额发票 / 票据，用于规避单笔审批限额，是规则引擎需要识别与拦截的异常开票行为。',
    category: 'bill'
  },
  连号: {
    term: '连号',
    brief: '同一销售方、同一开票日开具的连续号码发票，常与拆票配合规避限额，是连号检测规则（R-02）的识别信号。',
    category: 'bill'
  },
  三单一致性: {
    term: '三单一致性',
    brief: '发票、支付记录、报销单三者的金额、对象、时间线一致，是付款复核的核心校验维度（规则 R-03）。',
    category: 'bill'
  },

  /* ---------- 审阅 / 配置类 ---------- */
  三单匹配: {
    term: '三单匹配',
    brief: '将发票实体、支付实体、报销单实体按金额与对象进行核对匹配，确认三单是否一致。',
    category: 'review'
  },
  切片预览: {
    term: '切片预览',
    brief: '将长文档按语义切片后逐段预览，便于人工核对抽取结果与原文位置。',
    category: 'review'
  },
  字段映射: {
    term: '字段映射',
    brief: '将抽取 / 导入字段与业务标准字段建立对应关系，保证异构数据源字段口径统一。',
    category: 'config'
  },
  Prompt: {
    term: 'Prompt',
    brief: '发给大模型的任务指令文本，描述角色、上下文与期望输出格式，直接决定回答质量。',
    category: 'config'
  },
  知识库: {
    term: '知识库',
    brief: '组织好的文档 / FAQ 集合，供 RAG 检索引用，回答以库内事实为准。',
    category: 'config'
  },
  RAG: {
    term: 'RAG',
    alias: ['检索增强生成'],
    brief: '检索增强生成（Retrieval-Augmented Generation）：先检索知识库相关内容，再交给大模型生成回答，降低幻觉。',
    category: 'config'
  }
};

/** 场景补充词登记（已存在则保留原条目，避免场景覆盖初始释义）。 */
export function registerTerms(entries: TermEntry[]): void {
  entries.forEach(entry => {
    if (!TERM_DICT[entry.term]) TERM_DICT[entry.term] = entry;
  });
}

/** 精确查询：先按规范词，再按别名命中。 */
export function lookupTerm(text: string): TermEntry | undefined {
  const direct = TERM_DICT[text];
  if (direct) return direct;
  for (const entry of Object.values(TERM_DICT)) {
    if (entry.alias?.includes(text)) return entry;
  }
  return undefined;
}

/* ================= 付款审核场景补充词（RB-23：规则 ref / 费用标准术语） =================
 * 由 ReimburseView 接入时 registerTerms 注册；费用标准速查与规则 ref 是术语最密集区。 */

export const REIMBURSE_TERMS: TermEntry[] = [
  {
    term: '费用标准',
    brief: '各类费用按类别设定的报销限额与审批要求，是费用标准比对规则（R-04）的比对依据。',
    category: 'review'
  },
  {
    term: '业务招待费',
    brief: '企业为业务往来发生的餐饮、礼品等招待支出，通常按人均限额管理（如人均 ≤ 300 元）。',
    category: 'review'
  },
  {
    term: '会议费',
    brief: '举办 / 参加会议发生的场地、食宿、材料等支出，单笔超审批限额（10,000 元）需专项审批。',
    category: 'review'
  },
  {
    term: '差旅住宿',
    brief: '差旅期间的住宿费用，按城市类别设定每晚限额（一类城市 ≤ 500 元 / 晚）。',
    category: 'review'
  },
  {
    term: '咨询服务费',
    brief: '外部咨询、法律服务等服务性支出，超备案线（20,000 元）需合同备案并留存记录。',
    category: 'review'
  },
  {
    term: '办公用品',
    brief: '办公耗材与设备类支出，按集采目录限价执行，超目录需说明采购渠道。',
    category: 'review'
  },
  {
    term: '市内交通费',
    brief: '市内出行的交通支出，按次列支、按实报销，需保留行程凭据。',
    category: 'review'
  },
  {
    term: '重复报销',
    brief: '同一发票号码在历史已报销库中再次出现即判定重复报销（规则 R-05），命中直接打回。',
    category: 'review'
  },
  {
    term: '预算执行率',
    brief: '部门实际预算使用 ÷ 年度预算，执行率 ≥ 90% 时提示本单通过后逼近年度限额（规则 R-06）。',
    category: 'review'
  }
];

/* ================= 资金预测场景补充词（FC-10：水位/沙盘/底表/头寸术语） =================
 * 由 ForecastView 接入时 registerTerms 注册；KPI ⓘ（GlossTooltip icon 变体）与
 * 断言卡/轨道胶囊（title 透传）共用同一词典。LPR/敞口/授信占用/头寸/银企直联/
 * 履约保证金/信用证保证金 已在初始词典登记，此处只补预测页专属词。 */

export const FORECAST_TERMS: TermEntry[] = [
  {
    term: '综合水位',
    brief: '预测期内每日期末资金余额的轨迹，是流入流出轧差后的净头寸，低于安全线即为流动性缺口信号。',
    category: 'credit'
  },
  {
    term: '沙盘推演',
    brief: '在不改动实盘基线的前提下，录入假设条件并预览其对综合水位的模拟影响（金色虚线）；满意后可一键覆盖为新基线。',
    category: 'credit'
  },
  {
    term: '模拟盘',
    brief: '沙盘推演生成的虚拟水位曲线（金色虚线），与实盘实线对比；仅覆盖后才写入修改历史。',
    category: 'credit'
  },
  {
    term: '底表穿透',
    brief: '从聚合水位节点下钻到当日现金流事件的明细依据（类型/底表事项/金额/数据来源），用于核验预测口径。',
    category: 'credit'
  },
  {
    term: '安全线',
    brief: '模型设定的资金保底水位；期末余额低于安全线 60% 计为低水位期数，是缺口预警的触发阈值。',
    category: 'credit'
  },
  {
    term: '可动用头寸',
    brief: '当前可随时动用的资金合计 = 银行余额 + 已批未提授信 + 票据资产存量，是备付能力的主要来源。',
    category: 'credit'
  },
  {
    term: '即期流动性',
    brief: '即期银行余额，为银行存款剔除履约保证金、信用证保证金、承兑汇票保证金等受限存款后的余额。',
    category: 'credit'
  },
  {
    term: '已批未提授信',
    brief: '银行已批复且在有效期内、随时可提用的剩余贷款额度；提用后计入授信占用。',
    category: 'credit'
  },
  {
    term: '票据资产存量',
    brief: '手中持有的未到期、未贴现/背书的银承及商承总额，可通过贴现转化为现金。',
    category: 'bill'
  },
  {
    term: '当月累计应收账款',
    brief: '企业本月（从当天到本月末）累计的应收账款，反映近端回款潜力。',
    category: 'credit'
  },
  {
    term: '承兑汇票保证金',
    brief: '开立银承/信用证时按比例缴存的保证金存款，属受限存款，不计入可动用流动性。',
    category: 'credit'
  },
  {
    term: '低位持续',
    brief: '期末水位低于安全线 60% 的期数；持续越久说明资金缺口越深、越需要外部融资补足。',
    category: 'credit'
  }
];

/* ================= 经营分析场景补充词（A9：口径 / 指标组 / 期间术语） =================
 * 由 AnalysisView 接入时 registerTerms 注册；轨道胶囊 tooltip（title 透传）与
 * AnalysisMetricPanel 的 relation 副标题（虚线底气泡）共用同一词典。 */

/* ================= 审计审核场景补充词（A-11：制度原文 / 结论卡术语） =================
 * 由 AuditView 接入时 registerTerms 注册；白名单 / 银企直联 / EBITDA / 资产负债率 /
 * 流动比率 / 敞口 已在初始登记中，v-gloss 容器模式直接命中。 */

export const AUDIT_TERMS: TermEntry[] = [
  {
    term: '非必要不开户',
    brief: '集团账户管理原则：已有同类账户的不得重复开立，开户须有新增业务实际需要（依据《账户管理办法》第九条）。',
    category: 'credit'
  },
  {
    term: '三公经费',
    brief: '因公出国（境）费、公务用车购置及运行费、公务接待费三项经费，须单独列示且不得超标准列支。',
    category: 'credit'
  },
  {
    term: '偿债能力',
    brief: '企业以资产或经营现金流清偿债务的能力，常用流动比率、资产负债率、EBITDA 利息保障倍数衡量。',
    category: 'credit'
  },
  {
    term: '财务性投资',
    brief: '以获取财务回报为目的的投资（如理财、股权类），资本性预算资金不得用于该方向（依据《资本预算管理办法》第九条）。',
    category: 'credit'
  }
];

export const ANALYSIS_TERMS: TermEntry[] = [
  {
    term: '环比',
    brief: '与上一期间（如上月）对比的变化口径，用于衡量相邻期间的波动幅度。'
  },
  {
    term: '同比',
    brief: '与上年同期对比的变化口径，用于剔除季节性波动后的年度趋势判断。'
  },
  {
    term: '集团合并口径',
    brief: '全集团合并报表口径：集团内资金池归集与内部往来已单独标识，不计入对外经营现金流判断。'
  },
  {
    term: '数据完整度',
    brief: '已确认资料对本期 / 对比期 / 历史期间数据的覆盖程度；缺失项标注「缺数据」并可手动补录计算。'
  },
  {
    term: '异动穿透',
    brief: '从异常指标逐层穿透至集团→子公司→业务→科目→项目的贡献链路，用于定位指标异动的根因。'
  }
];
