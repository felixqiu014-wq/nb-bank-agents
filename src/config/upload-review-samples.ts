// 上传审阅示例数据配置表（T12 架构收口）。
// 各 target（forecast/financing/analysis/bill/reimburse/audit）的示例槽位、文件路径、
// 列头映射与展示表头统一收纳于此；UploadReviewPanel 主干按 target 查表并统一遍历加载，
// 不再按 target 展开 if/else 分支。各 target 行为与收口前完全一致。

import type { UploadReviewTarget } from '../types/upload-review';

/** 示例槽位：同一槽可含多张表文件（补充说明槽可承载多份支持材料）。 */
export interface UploadReviewSampleSlot {
  tableId: string;
  sheet?: string;
  files: string[];
}

/** 文件列头 → 归一字段映射（key = 文件名） */
export type UploadReviewHeaderKeys = Record<string, Record<string, string>>;

/** 文件展示表头（key = 文件名） */
export type UploadReviewTableHeaders = Record<string, string[]>;

export interface UploadReviewSampleConfig {
  /** 示例文件基础路径（相对 BASE_URL；audit 场景以 {scene} 占位，运行时替换） */
  basePath: string;
  /** 槽位列表（audit 场景按 scene 分组，见 slotsByScene） */
  slots?: UploadReviewSampleSlot[];
  /** 按审核场景分组的槽位（仅 audit） */
  slotsByScene?: Record<string, UploadReviewSampleSlot[]>;
  /** 文件 MIME 类型 */
  fileType: string;
  /** 是否整槽文件一次性 assign（需要保持同一业务资料槽归属时使用） */
  assignAllAtOnce?: boolean;
  /** 列头 → 归一字段映射（bill/analysis/reimburse 用于预置映射草稿） */
  headerKeys?: UploadReviewHeaderKeys;
  /** 展示表头（bill/analysis/reimburse 用于预置映射草稿） */
  tableHeaders?: UploadReviewTableHeaders;
  /** 载入后是否预置默认映射草稿（bill/analysis/reimburse = true） */
  writeDraft?: boolean;
}

// 资金预测示例：按业务槽归组。同一槽可含多张表文件（补充说明槽含 4 张），跨业务绝不混入同一槽。
// 文件来自 public/data/forecast-customer/sheets/（客户原始工作簿按 sheet 拆分，保留真实列头与数据）。
export const forecastSampleSlots: UploadReviewSampleSlot[] = [
  { tableId: 'bankBalance', files: ['科目余额表.xlsx'] },
  { tableId: 'receivablePlan', files: ['应收账款账龄明细表.xlsx'] },
  { tableId: 'payablePlan', files: ['应付账款账龄明细表.xlsx'] },
  { tableId: 'billAsset', files: ['应收票据备查簿.xlsx'] },
  { tableId: 'forecastCredit', files: ['银行授信额度明细台账.xlsx'] },
  { // 补充说明槽：同一业务下可放多张表
    tableId: 'cashflowEvent',
    files: ['各部门费用预算汇总表.xlsx', '理财未到期明细台账.xlsx', '现金流事件汇总.xlsx', '13周现金流水位测算.xlsx', '测试说明.xlsx']
  }
];

// 资金预测示例的列头映射（键与 metadata 注册表字段 key 一致，sheet 名与生成文件一致）。
// 按 sheet 文件名的表头映射（键 = 拆分后的 sheet 文件名）。
export const forecastHeaderKeys: UploadReviewHeaderKeys = {
  '科目余额表.xlsx': { '会计期间': 'balanceDate', '科目编码': 'accountNo', '科目名称': 'accountName', '期末余额': 'bookBalance', '取数口径/现金流语义': 'usageMark', '备注': 'evidence' },
  '应收账款账龄明细表.xlsx': { '客户名称': 'customerName', '单据编号': 'businessNo', '未回款金额': 'receivableAmount', '预计回款日': 'expectedReceiveDate', '回款状态': 'receivableStatus' },
  '应付账款账龄明细表.xlsx': { '供应商名称': 'vendorName', '单据编号': 'businessNo', '未付款金额': 'payableAmount', '计划付款日': 'plannedPayDate', '付款状态': 'payableStatus', '付款优先级': 'payPriority' },
  '应收票据备查簿.xlsx': { '票据编号': 'billNo', '票据类型': 'billType', '票面金额': 'billAmount', '可贴现金额': 'discountableBalance', '出票日': 'issueDate', '到期日': 'billMaturity', '当前状态': 'endorseStatus' },
  '银行授信额度明细台账.xlsx': { '授信银行': 'creditBank', '授信总额度': 'creditLimit', '已提用金额': 'creditUsed', '可用额度': 'approvedUndrawn', '授信起始日': 'creditStart', '授信到期日': 'creditEnd' },
  '各部门费用预算汇总表.xlsx': { '部门名称': 'entityName', '费用项目': 'detailItem', '费用类别': 'flowType', '预算金额': 'amount', '预算期间': 'occurrenceMonth', '预计发生日期': 'expectedDate' },
  '理财未到期明细台账.xlsx': { '产品名称': 'detailItem', '购买银行': 'counterparty', '购买日期': 'date', '购买金额': 'amount', '到期日': 'expectedDate', '到账日': 'arrivalDate' },
  '现金流事件汇总.xlsx': { '日期': 'date', '现金流方向': 'flowDirection', '现金流类别': 'flowType', '项目/对象': 'detailItem', '金额': 'amount', '来源表': 'sourceTable', '来源编号': 'sourceNo', '是否可调整': 'adjustable', '备注': 'evidence' },
  '13周现金流水位测算.xlsx': {}
};

export const forecastTableHeaders: UploadReviewTableHeaders = {
  '科目余额表.xlsx': ['会计期间', '科目编码', '科目名称', '期初余额', '本期借方发生额', '本期贷方发生额', '期末余额', '借贷方向', '取数口径/现金流语义', '备注'],
  '应收账款账龄明细表.xlsx': ['客户名称', '单据编号', '合同编号', '销售类型', '开票日期', '应收金额', '已回款金额', '未回款金额', '账龄天数', '预计回款日', '回款状态', '风险等级', '备注'],
  '应付账款账龄明细表.xlsx': ['供应商名称', '单据编号', '合同编号', '采购/费用类型', '发票日期', '应付金额', '已付款金额', '未付款金额', '账龄天数', '计划付款日', '付款状态', '付款优先级', '是否可延期', '备注'],
  '应收票据备查簿.xlsx': ['票据编号', '票据类型', '出票人/付款人', '收票客户', '票面金额', '可贴现金额', '出票日', '到期日', '当前状态', '是否已背书', '背书对象/供应商', '背书日期', '是否已贴现', '贴现率', '备注'],
  '银行授信额度明细台账.xlsx': ['授信银行', '授信品种', '授信总额度', '已提用金额', '可用额度', '授信起始日', '授信到期日', '贷款年利率', '计息方式', '还款方式', '结息日', '当前状态', '贷款合同编号', '放款日', '贷款金额', '贷款到期还本日', '月度利息', '备注'],
  '各部门费用预算汇总表.xlsx': ['部门名称', '费用项目', '费用类别', '预算金额', '预算期间', '预计发生日期', '支出频率', '是否付现', '费用性质', '审批状态', '是否计入预测', '现金流类别', '备注'],
  '理财未到期明细台账.xlsx': ['产品名称', '购买银行', '购买日期', '购买金额', '到期日', '到账日', '预期收益率', '收益计算方式', '当前状态', '是否可提前赎回', '提前赎回规则', '备注']
};

// 票据示例：文件列头 → 归一字段（bill 场景 18 列映射，收口前保持一致）。
// 同槽混合：台账 xlsx + 3 张票据影像图（review 页按扩展名自动分流：xlsx→表格视图、jpg→图片场景布局）。
// 四份文件共用同一套 18 列票据标签映射（持票主体 → holder 等），标签映射与预置草稿行为不变。
const BILL_HEADER_KEY_MAP: Record<string, string> = {
  '持票主体': 'holder', '票据类型': 'billType', '票据号码': 'billNo', '票面金额(元)': 'amount',
  '出票日期': 'issueDate', '到期日期': 'dueDate', '出票人全称': 'drawerName', '出票人账号': 'drawerAccount',
  '出票人开户银行': 'drawerBank', '收款人全称': 'payeeName', '收款人账号': 'payeeAccount',
  '承兑人': 'acceptorName', '承兑人开户行': 'acceptorBank', '收票日期': 'receiveDate',
  '关联业务单号': 'bizOrderNo', '票据状态': 'status', '处理方式': 'handleMethod', '备注': 'remark'
};
const BILL_HEADER_LABELS: string[] = ['持票主体', '票据类型', '票据号码', '票面金额(元)', '出票日期', '到期日期', '出票人全称', '出票人账号', '出票人开户银行', '收款人全称', '收款人账号', '承兑人', '承兑人开户行', '收票日期', '关联业务单号', '票据状态', '处理方式', '备注'];

export const billSampleSlots: UploadReviewSampleSlot[] = [
  { tableId: 'billLedger', sheet: '票据台账', files: ['01-应收票据台账.xlsx', 'bill-001.jpg', 'bill-002.jpg', 'bill-003.jpg'] }
];

export const billHeaderKeys: UploadReviewHeaderKeys = {
  '01-应收票据台账.xlsx': { ...BILL_HEADER_KEY_MAP },
  'bill-001.jpg': { ...BILL_HEADER_KEY_MAP },
  'bill-002.jpg': { ...BILL_HEADER_KEY_MAP },
  'bill-003.jpg': { ...BILL_HEADER_KEY_MAP }
};

export const billTableHeaders: UploadReviewTableHeaders = {
  '01-应收票据台账.xlsx': [...BILL_HEADER_LABELS],
  'bill-001.jpg': [...BILL_HEADER_LABELS],
  'bill-002.jpg': [...BILL_HEADER_LABELS],
  'bill-003.jpg': [...BILL_HEADER_LABELS]
};

// 经营分析示例：五大报表槽位 + 列头映射。
// 注意：利润表/资产负债表/现金流量表示例为「项目行 + 本期金额(万元)/对比期金额(万元)列」的纵向报表结构，
// 标准列头映射机制只能消费行记录（每行=一条记录），无法直接把这三种纵向报表映射为
// analysis-model 需要的 revenue/operatingCost/period 等键；确认回流时由
// analysisRowTableConfig 驱动 bootstrap 行转置（见 upload-review-bootstrap 的 adaptAnalysisSampleTables）。
export const analysisSampleSlots: UploadReviewSampleSlot[] = [
  { tableId: 'incomeStatement', sheet: '利润表', files: ['01-利润表.xlsx'] },
  { tableId: 'subjectBalance', sheet: '科目余额表', files: ['02-科目余额表.xlsx'] },
  { tableId: 'balanceSheet', sheet: '资产负债表', files: ['03-资产负债表.xlsx'] },
  { tableId: 'cashFlowStatement', sheet: '现金流量表', files: ['04-现金流量表.xlsx'] },
  { tableId: 'budgetTable', sheet: '预算表', files: ['05-预算表.xlsx'] }
];

export const analysisHeaderKeys: UploadReviewHeaderKeys = {
  // 利润表/资产负债表/现金流量表：键 = 纵向报表的「项目」行值（确认回流行转置的 rowKeyMap 来源）。
  '01-利润表.xlsx': { '营业收入': 'revenue', '营业成本': 'operatingCost', '销售费用': 'salesExpense', '管理费用': 'adminExpense', '研发费用': 'rdExpense', '财务费用': 'financeExpense', '非营业收入': 'nonOperatingIncome', '非营业支出': 'nonOperatingExpense', '所得税费用': 'incomeTaxExpense', '净利润': 'netProfit' },
  '02-科目余额表.xlsx': { '科目编码': 'subjectCode', '科目名称': 'subjectL1', '期初余额(万元)': 'openingBalance', '本期借方发生额(万元)': 'debitAmount', '本期贷方发生额(万元)': 'creditAmount', '期末余额(万元)': 'endingBalance', '借贷方向': 'costBehavior' },
  '03-资产负债表.xlsx': { '货币资金': 'monetaryFund', '应收账款': 'arBalance', '存货': 'inventory', '流动资产合计': 'currentAssets', '固定资产净额': 'fixedAsset', '非流动资产合计': 'nonCurrentAssets', '资产总计': 'totalAssets', '短期借款': 'shortTermLoan', '应付账款': 'apBalance', '流动负债合计': 'currentLiabilities', '非流动负债合计': 'nonCurrentLiabilities', '所有者权益': 'netAssets' },
  '04-现金流量表.xlsx': { '期初现金': 'openingCash', '经营现金流入': 'opCashIn', '经营现金流出': 'opCashOut', '经营净现金流': 'opCashNet', '资本性支出': 'capexCashOut', '投资净现金流': 'investingCashNet', '筹资净现金流': 'financingCashNet', '汇率影响': 'exchangeImpact', '期末现金': 'endingCash' },
  '05-预算表.xlsx': { '预算类别': 'budgetType', '预算项目': 'budgetItem', '预算科目': 'budgetSubject', '预算金额(万元)': 'budgetAmount', '预算期间': 'budgetPeriod', '责任部门': 'responsibleDepartment' }
};

/**
 * 经营分析「纵向报表」行转置配置（target=analysis 确认回流适配）。
 * 利润表/资产负债表/现金流量表示例为「项目行 + 本期/对比期金额列」，标准列头映射无法直接消费；
 * 确认回流时 bootstrap 按本配置把项目行转置为 analysis-model 需要的标准记录：
 * 每个值列生成一条 { period: valueColumns[列头], [rowKeyMap[项目名]]: 单元格值 } 记录。
 * period 与示例预算表「预算期间」对齐（本期 2026-08 / 对比期 2026-07），保持口径一致。
 */
export interface AnalysisRowTableConfig {
  /** 值列头 → 期间键（确认回流时按列转置为 period） */
  valueColumns: Record<string, string>;
  /** 项目名 → 字段键（复用 analysisHeaderKeys 的项目映射） */
  rowKeyMap: UploadReviewHeaderKeys[string];
}

export const analysisRowTableConfig: Record<string, AnalysisRowTableConfig> = {
  incomeStatement: {
    valueColumns: { '本期金额(万元)': '2026-08', '对比期金额(万元)': '2026-07' },
    rowKeyMap: analysisHeaderKeys['01-利润表.xlsx']
  },
  balanceSheet: {
    valueColumns: { '本期金额(万元)': '2026-08', '对比期金额(万元)': '2026-07' },
    rowKeyMap: analysisHeaderKeys['03-资产负债表.xlsx']
  },
  cashFlowStatement: {
    valueColumns: { '本期金额(万元)': '2026-08', '对比期金额(万元)': '2026-07' },
    rowKeyMap: analysisHeaderKeys['04-现金流量表.xlsx']
  }
};

/**
 * 示例文件解析后的审阅文件名：xlsx/xls 由 legacy 解析链路按 sheet 拆分为
 * `<原名>---<sheet>.csv`（见 upload-review-document-actions.buildUploadItems），
 * 预置映射草稿键必须使用解析后的文件名，否则 restoreMappingDraft 永远读不到示例预置映射。
 */
export function sampleParsedFileName(fileName: string, sheetName = ''): string {
  return /\.(xlsx|xls)$/i.test(fileName)
    ? `${fileName.replace(/\.(xlsx|xls)$/i, '')}---${sheetName}.csv`
    : fileName;
}

export const analysisTableHeaders: UploadReviewTableHeaders = {
  '01-利润表.xlsx': ['项目', '本期金额(万元)', '对比期金额(万元)'],
  '02-科目余额表.xlsx': ['科目编码', '科目名称', '期初余额(万元)', '本期借方发生额(万元)', '本期贷方发生额(万元)', '期末余额(万元)', '借贷方向'],
  '03-资产负债表.xlsx': ['项目', '本期金额(万元)', '对比期金额(万元)'],
  '04-现金流量表.xlsx': ['项目', '本期金额(万元)', '对比期金额(万元)'],
  '05-预算表.xlsx': ['预算类别', '预算项目', '预算科目', '预算金额(万元)', '预算期间', '责任部门']
};

// 付款审核示例：直接使用客户传来的申请单、真实发票、审批单和员工档案；费用制度仍由规则知识库提供。
// 不使用固定单号、图片顺序或手工拼接的报销快照；申请单中的“报销申请单号”作为业务主键，
// Excel 内嵌 DISPIMG 图片由上传审阅链路按 imageId / cellRef 保留来源。
export const reimburseSampleSlots: UploadReviewSampleSlot[] = [
  {
    tableId: 'reimburseClaims',
    files: ['申请单.xlsx', 'tims52.pdf', '肯德基38.8.pdf', '星巴克47.9.pdf']
  },
  // 保留支付记录槽位索引，客户本次资料未提供独立支付回单，不填充虚构图片。
  { tableId: 'reimbursePayments', files: [] },
  {
    tableId: 'reimburseSupport',
    files: ['出差审批单.png', '员工档案.xlsx']
  }
];

/** 客户申请单第一张 Sheet 的列头映射。 */
const REIMBURSE_APPLICATION_KEYS: Record<string, string> = {
  '时间': 'date', '报销申请单号': 'claimId', '报销类型': 'category', '企业名称（宴请）': 'companyName',
  '报销金额': 'amount', '支付优惠金额（满减等\n例：1.23）': 'discountAmount', '报销人': 'person',
  '发票': 'invoice', '支付记录（500以上提供）': 'payment', '菜单（1000以上提供）': 'menu',
  '行程单': 'itinerary', '其他所需凭证': 'otherEvidence', '备注': 'note'
};
/** 客户申请单第二张 Sheet 的列头映射。 */
const REIMBURSE_TRAVEL_KEYS: Record<string, string> = {
  '出发日期': 'startDate', '返回日期': 'endDate', '报销申请单号': 'claimId', '出差员工': 'person',
  '出差人数': 'travelerCount', '出差天数': 'travelDays', '餐补上限': 'mealAllowance', '报销金额': 'amount',
  '情况说明': 'item', '状态': 'status'
};

export const reimburseHeaderKeys: UploadReviewHeaderKeys = {
  '申请单.xlsx::部分费用报销': REIMBURSE_APPLICATION_KEYS,
  '申请单.xlsx::差旅餐费报销': REIMBURSE_TRAVEL_KEYS,
  // 兼容 legacy 未提供 sheetName 的旧解析结果。
  '申请单.xlsx': { ...REIMBURSE_APPLICATION_KEYS, ...REIMBURSE_TRAVEL_KEYS },
  'tims52.pdf': {},
  '肯德基38.8.pdf': {},
  '星巴克47.9.pdf': {},
  '出差审批单.png': {},
  '员工档案.xlsx': {}
};

export const reimburseTableHeaders: UploadReviewTableHeaders = {
  '申请单.xlsx::部分费用报销': Object.keys(REIMBURSE_APPLICATION_KEYS),
  '申请单.xlsx::差旅餐费报销': Object.keys(REIMBURSE_TRAVEL_KEYS),
  '申请单.xlsx': [...new Set([...Object.keys(REIMBURSE_APPLICATION_KEYS), ...Object.keys(REIMBURSE_TRAVEL_KEYS)])],
  'tims52.pdf': [],
  '肯德基38.8.pdf': [],
  '星巴克47.9.pdf': [],
  '出差审批单.png': [],
  '员工档案.xlsx': []
};

// 申请辅助审核示例：按审核场景（scene）分组，槽位顺序与 audit 场景材料清单一一对应（末槽为补充说明）。
// 示例材料为 .md 模拟公文（申请材料 + 支持材料），本地 markdown 解析即可进入审阅，不依赖远端文档解析 Workflow；
// 文件内容与 tests/manual-fixtures/audit/ 测试材料及 SCENARIOS 场景要点对齐，支撑「材料接收 → 审批意见 → 导出」闭环。
export const auditSlotsByScene: Record<string, UploadReviewSampleSlot[]> = {
  open: [
    { tableId: 'open', files: ['01-开立银行账户申请报告.md'] },
    { tableId: 'open', files: ['02-开立银行账户申请表.md'] },
    { tableId: 'open', files: ['03-法人证书及批复文件.md'] },
    { tableId: 'open', files: ['04-上级单位批复文件.md'] },
    { tableId: 'open', files: ['05-补充说明-银企直联接入说明.md'] }
  ],
  change: [
    { tableId: 'change', files: ['01-中央预算单位银行账户备案表.md'] },
    { tableId: 'change', files: ['02-撤户备案报告及证明材料.md'] },
    { tableId: 'change', files: ['03-负责人或地址变更证明材料.md'] },
    { tableId: 'change', files: ['04-补充说明-项目结项说明.md'] }
  ],
  finance: [
    { tableId: 'finance', files: ['01-融资申请报告.md'] },
    { tableId: 'finance', files: ['02-年度融资预算审批文件.md'] },
    { tableId: 'finance', files: ['03-公司章程及内部决策文件.md'] },
    { tableId: 'finance', files: ['04-财务状况及偿债能力分析.md'] },
    { tableId: 'finance', files: ['05-外部审批备案说明.md'] },
    { tableId: 'finance', files: ['06-近三个会计年度审计报告摘要.md', '07-项目可研与还款来源测算.md'] }
  ],
  expense: [
    { tableId: 'expense', files: ['01-费用预算明细表.md'] },
    { tableId: 'expense', files: ['02-费用开支标准依据.md'] },
    { tableId: 'expense', files: ['03-三公经费单独列示说明.md'] },
    { tableId: 'expense', files: ['04-补充说明-执行率提升措施.md'] }
  ],
  capital: [
    { tableId: 'capital', files: ['01-资本预算支出计划建议.md'] },
    { tableId: 'capital', files: ['02-项目可行性研究报告.md'] },
    { tableId: 'capital', files: ['03-项目审批备案文件.md'] },
    { tableId: 'capital', files: ['04-资本预算执行计划.md'] },
    { tableId: 'capital', files: ['05-补充说明-对标与回报率说明.md'] }
  ],
  adjust: [
    { tableId: 'adjust', files: ['01-预算调整申请书.md'] },
    { tableId: 'adjust', files: ['02-调整理由说明.md'] },
    { tableId: 'adjust', files: ['03-调整前后预算指标对比.md'] },
    { tableId: 'adjust', files: ['04-预算委员会审议记录.md'] },
    { tableId: 'adjust', files: ['05-补充说明-中标与拆分调整说明.md'] }
  ]
};

// 融资示例：6 槽各一份（槽位顺序与 metadata 融资标签组一致）
export const financingSampleSlots: UploadReviewSampleSlot[] = [
  { tableId: 'loanContract', files: ['01-loan-contract-ledger.xlsx'] },
  { tableId: 'creditFacility', files: ['02-credit-facility.xlsx'] },
  { tableId: 'repaymentSchedule', files: ['03-repayment-schedule.xlsx'] },
  { tableId: 'lprHistory', files: ['04-lpr-history.xlsx'] },
  { tableId: 'instrumentLedger', files: ['06-instrument-ledger.xlsx'] },
  { tableId: 'forex', sheet: '外币贷款', files: ['07-foreign-loan-ledger.csv'] }
];

export const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
export const MD_MIME = 'text/markdown; charset=utf-8';
export const IMAGE_MIME = 'image/jpeg';

/** 各 target 示例数据配置（键与 UploadReviewTarget 一致；unknown 无配置）。 */
export const uploadReviewSamples: Partial<Record<UploadReviewTarget, UploadReviewSampleConfig>> = {
  forecast: {
    basePath: 'data/forecast-customer/sheets/',
    slots: forecastSampleSlots,
    fileType: XLSX_MIME,
    assignAllAtOnce: true,
    headerKeys: forecastHeaderKeys,
    tableHeaders: forecastTableHeaders
  },
  financing: {
    basePath: 'data/financing-samples/',
    slots: financingSampleSlots,
    fileType: XLSX_MIME
  },
  analysis: {
    basePath: 'data/analysis-samples/',
    slots: analysisSampleSlots,
    fileType: XLSX_MIME,
    headerKeys: analysisHeaderKeys,
    tableHeaders: analysisTableHeaders,
    writeDraft: true
  },
  bill: {
    basePath: 'data/bill-samples/',
    slots: billSampleSlots,
    fileType: IMAGE_MIME,
    headerKeys: billHeaderKeys,
    tableHeaders: billTableHeaders,
    writeDraft: true
  },
  reimburse: {
    basePath: 'data/reimburse-customer/',
    slots: reimburseSampleSlots,
    fileType: XLSX_MIME,
    // 客户发票资料需整体归入“发票”卡，避免 assignFiles 按空 pending slot 自动分散到补充材料。
    assignAllAtOnce: true,
    headerKeys: reimburseHeaderKeys,
    tableHeaders: reimburseTableHeaders,
    writeDraft: true
  },
  audit: {
    basePath: 'data/audit-samples/{scene}/',
    slotsByScene: auditSlotsByScene,
    fileType: MD_MIME
  }
};
