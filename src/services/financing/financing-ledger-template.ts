/**
 * 融资管理台账 7-sheet 模版（依据《融资管理台账模版0820..xlsx》解析）
 *
 * 7 个 sheet 与页面台账 Tab 一一对应：
 *  1. 流动贷款&项目贷款（47 字段）
 *  2. 银行承兑汇票&国内证&融资性保函（28 字段）
 *  3. 外币贷款（LIBOR 浮动，46 字段）
 *  4. 国际证（币种限美元/欧元，27 字段）
 *  5. 押汇（进口/出口押汇，37 字段）
 *  6. 综合授信额度（17 字段）
 *  7. 还款计划明细（多批次还本）
 *
 * 字段顺序与模版一致；type 决定表格对齐（num 右对齐，date/text 居中）。
 */

import { financingTemplate } from '../../domain/financing-template';
import type { FinancingColumn, FinancingLedgerConfig } from '../../types/financing';

type ColumnSpec = [key: string, label: string, type: 'num' | 'date' | 'text'];

function columns(specs: ColumnSpec[], editable: (key: string) => boolean = () => true): FinancingColumn[] {
  return specs.map(([key, label, type]) => ({
    key,
    label,
    type,
    editable: key === 'seq' ? false : editable(key)
  }));
}

/* ---------- Sheet1 流动贷款&项目贷款（47 字段） ---------- */
const LOAN_COLUMNS: ColumnSpec[] = [
  ['seq', '序号', 'num'],
  ['entity', '借款主体', 'text'],
  ['division', '所属事业部/板块', 'text'],
  ['bank', '金融机构', 'text'],
  ['bankNo', '机构行号', 'text'],
  ['account', '融资账户', 'text'],
  ['repayCcy', '还款账户币种', 'text'],
  ['repayAccount', '还款账户', 'text'],
  ['contractNo', '合同编号', 'text'],
  ['contractName', '合同名称', 'text'],
  ['contractAmount', '借款合同金额', 'num'],
  ['contractSignDate', '借款合同签署日', 'date'],
  ['amount', '借款金额', 'num'],
  ['ccy', '业务币种', 'text'],
  ['financingFee', '融资费用', 'num'],
  ['purpose', '用途', 'text'],
  ['allInCost', '综合资金成本', 'num'],
  ['startDate', '起始日', 'date'],
  ['dueDate', '到期日', 'date'],
  ['repaySource', '还款资金来源', 'text'],
  ['guarantee', '担保方式', 'text'],
  ['floatBenchmark', '浮动标的', 'text'],
  ['lprDate', 'LPR取值日', 'date'],
  ['lprRate', 'LPR利率', 'num'],
  ['floatSpread', '浮动幅度', 'num'],
  ['floatUnit', '浮动幅度单位', 'text'],
  ['rate', '利率(%)', 'num'],
  ['floatMode', '浮动方式', 'text'],
  ['segmentRateStrategy', '分段计息利率策略', 'text'],
  ['rateAdjustDay', '利率调整日', 'text'],
  ['paidPrincipal', '已还本金', 'num'],
  ['paidInterest', '已付利息', 'num'],
  ['balance', '剩余本金', 'num'],
  ['nextPrincipalDate', '下次还本日期', 'date'],
  ['nextPrincipal', '下次应还本金', 'num'],
  ['nextInterestDate', '下次付息日期', 'date'],
  ['nextInterest', '下次应付利息', 'num'],
  ['overdueDays', '逾期天数', 'num'],
  ['overdueRate', '逾期利率(单位:%)', 'num'],
  ['overdueInterest', '逾期利息', 'num'],
  ['repayMode', '还款方式', 'text'],
  ['interestMode', '付息方式', 'text'],
  ['settleDay', '结息日', 'text'],
  ['accrualBasis', '计息基准', 'text'],
  ['interestCalc', '利息计算方式', 'text'],
  ['multiDraw', '是否多次放款', 'text'],
  ['status', '融资状态', 'text']
];

/* ---------- Sheet3 外币贷款（LIBOR 浮动，46 字段） ---------- */
const FOREX_COLUMNS: ColumnSpec[] = [
  ['seq', '序号', 'num'],
  ['entity', '借款主体', 'text'],
  ['division', '所属事业部/板块', 'text'],
  ['bank', '金融机构', 'text'],
  ['bankNo', '机构行号', 'text'],
  ['account', '融资账户', 'text'],
  ['repayCcy', '还款账户币种', 'text'],
  ['repayAccount', '还款账户', 'text'],
  ['contractNo', '合同编号', 'text'],
  ['contractName', '合同名称', 'text'],
  ['contractAmount', '借款合同金额', 'num'],
  ['contractSignDate', '借款合同签署日', 'date'],
  ['amount', '借款金额', 'num'],
  ['ccy', '业务币种', 'text'],
  ['financingFee', '融资费用', 'num'],
  ['purpose', '用途', 'text'],
  ['allInCost', '综合资金成本', 'num'],
  ['startDate', '起始日', 'date'],
  ['dueDate', '到期日', 'date'],
  ['repaySource', '还款资金来源', 'text'],
  ['guarantee', '担保方式', 'text'],
  ['liborDate', 'LIBOR取值日', 'date'],
  ['liborRate', 'LIBOR利率', 'num'],
  ['floatSpread', '浮动幅度', 'num'],
  ['floatUnit', '浮动幅度单位', 'text'],
  ['rate', '利率(%)', 'num'],
  ['floatMode', '浮动方式', 'text'],
  ['segmentRateStrategy', '分段计息利率策略', 'text'],
  ['rateAdjustDay', '利率调整日', 'text'],
  ['paidPrincipal', '已还本金', 'num'],
  ['paidInterest', '已付利息', 'num'],
  ['balance', '剩余本金', 'num'],
  ['nextPrincipalDate', '下次还本日期', 'date'],
  ['nextPrincipal', '下次应还本金', 'num'],
  ['nextInterestDate', '下次付息日期', 'date'],
  ['nextInterest', '下次应付利息', 'num'],
  ['overdueDays', '逾期天数', 'num'],
  ['overdueRate', '逾期利率(单位:%)', 'num'],
  ['overdueInterest', '逾期利息', 'num'],
  ['repayMode', '还款方式', 'text'],
  ['interestMode', '付息方式', 'text'],
  ['settleDay', '结息日', 'text'],
  ['accrualBasis', '计息基准', 'text'],
  ['interestCalc', '利息计算方式', 'text'],
  ['multiDraw', '是否多次放款', 'text'],
  ['status', '融资状态', 'text']
];

/* ---------- Sheet2 银行承兑汇票&国内证&融资性保函（28 字段） ---------- */
const BILL_COLUMNS: ColumnSpec[] = [
  ['seq', '序号', 'num'],
  ['entity', '融资主体', 'text'],
  ['bank', '金融机构', 'text'],
  ['bankNo', '机构行号', 'text'],
  ['ccy', '业务币种', 'text'],
  ['totalAmount', '业务总金额', 'num'],
  ['financeAmount', '融资金额', 'num'],
  ['margin', '保证金', 'num'],
  ['startDate', '起始日', 'date'],
  ['dueDate', '到期日', 'date'],
  ['fundCcy', '融资账户币种', 'text'],
  ['fundAccount', '融资账户', 'text'],
  ['marginCcy', '保证金账户币种', 'text'],
  ['marginAccount', '保证金账户', 'text'],
  ['instrumentNo', '票据（包）号', 'text'],
  ['contractNo', '业务合同编号', 'text'],
  ['contractSignDate', '借款合同签署日', 'date'],
  ['fee', '手续费', 'num'],
  ['allInCost', '综合成本', 'num'],
  ['payee', '收票人', 'text'],
  ['payeeAccount', '收票人账号', 'text'],
  ['bizDate', '业务日期', 'date'],
  ['accountingSubject', '核算科目', 'text'],
  ['penaltyMethod', '罚息方式', 'text'],
  ['spread', '加点或加息（%）', 'num'],
  ['dayCountBasis', '日利率折算天数方式', 'text'],
  ['contractRate', '合同年利率（%）', 'num'],
  ['multiDraw', '是否多次放款', 'text'],
  ['status', '状态', 'text']
];

/* ---------- Sheet4 国际证（27 字段，币种限美元/欧元） ---------- */
const LC_COLUMNS: ColumnSpec[] = [
  ['seq', '序号', 'num'],
  ['entity', '融资主体', 'text'],
  ['bank', '金融机构', 'text'],
  ['bankNo', '机构行号', 'text'],
  ['ccy', '业务币种', 'text'],
  ['totalAmount', '业务总金额', 'num'],
  ['financeAmount', '融资金额', 'num'],
  ['margin', '保证金', 'num'],
  ['startDate', '起始日', 'date'],
  ['dueDate', '到期日', 'date'],
  ['fundAccount', '融资账户', 'text'],
  ['marginCcy', '保证金账户币种', 'text'],
  ['marginAccount', '保证金账户', 'text'],
  ['instrumentNo', '票据（包）号', 'text'],
  ['contractNo', '业务合同编号', 'text'],
  ['contractSignDate', '借款合同签署日', 'date'],
  ['fee', '手续费', 'num'],
  ['allInCost', '综合成本', 'num'],
  ['payee', '收票人', 'text'],
  ['payeeAccount', '收票人账号', 'text'],
  ['bizDate', '业务日期', 'date'],
  ['accountingSubject', '核算科目', 'text'],
  ['penaltyMethod', '罚息方式', 'text'],
  ['spread', '加点或加息（%）', 'num'],
  ['dayCountBasis', '日利率折算天数方式', 'text'],
  ['contractRate', '合同年利率（%）', 'num'],
  ['multiDraw', '是否多次放款', 'text'],
  ['status', '状态', 'text']
];

/* ---------- Sheet5 押汇（进口/出口押汇，37 字段） ---------- */
const ADVANCE_COLUMNS: ColumnSpec[] = [
  ['seq', '序号', 'num'],
  ['entity', '押汇主体', 'text'],
  ['division', '所属事业部/板块', 'text'],
  ['advanceNo', '押汇编号', 'text'],
  ['bizType', '业务类型', 'text'],
  ['advanceContractNo', '押汇合同/协议号', 'text'],
  ['relatedTradeInfo', '关联贸易信息', 'text'],
  ['amount', '押汇金额', 'num'],
  ['ccy', '融资币种', 'text'],
  ['rateType', '利率类型', 'text'],
  ['rate', '押汇利率', 'num'],
  ['allInCost', '融资总成本', 'num'],
  ['startDate', '起始日', 'date'],
  ['dueDate', '到期日', 'date'],
  ['tenor', '融资期限', 'date'],
  ['counterparty', '交易对手', 'text'],
  ['guarantee', '担保方式', 'text'],
  ['margin', '保证金', 'num'],
  ['collateralInfo', '押品/单据信息', 'text'],
  ['recourse', '有无追索权', 'text'],
  ['paidPrincipal', '已还本金', 'num'],
  ['balance', '剩余本金', 'num'],
  ['prepaidInterest', '预扣利息', 'num'],
  ['payableInterest', '应付利息', 'num'],
  ['paidInterest', '已付利息', 'num'],
  ['actualRepayDate', '实际还款日', 'date'],
  ['overdueDays', '逾期天数', 'num'],
  ['overdueRate', '逾期利率(单位:%)', 'num'],
  ['overdueInterest', '逾期利息', 'num'],
  ['repayMode', '还款方式', 'text'],
  ['accrualBasis', '计息基准', 'text'],
  ['status', '押汇状态', 'text'],
  ['remark', '备注', 'text'],
  ['liborDate', 'LIBOR取值日', 'date'],
  ['liborRate', 'LIBOR利率', 'num'],
  ['floatSpread', '浮动幅度', 'num'],
  ['floatUnit', '浮动幅度单位', 'text']
];

/* ---------- Sheet6 综合授信额度（17 字段） ---------- */
const CREDIT_COLUMNS: ColumnSpec[] = [
  ['creditMode', '模式', 'text'],
  ['creditEntity', '借款主体', 'text'],
  ['creditBank', '金融机构', 'text'],
  ['bankNo', '机构行号', 'text'],
  ['creditStart', '起始日', 'date'],
  ['creditEnd', '到期日', 'date'],
  ['revolving', '授信是否可循环', 'text'],
  ['creditLimit', '总额度', 'num'],
  ['ccy', '币种', 'text'],
  ['creditContract', '合同编号', 'text'],
  ['guarantee', '担保方式', 'text'],
  ['scopeNote', '授信范围说明', 'text'],
  ['loanNature', '贷款性质', 'text'],
  ['renewable', '可否续贷', 'text'],
  ['guaranteeMortgage', '担保抵押方式', 'text'],
  ['remark', '备注', 'text'],
  ['creditType', '额度类型', 'text'],
  ['status', '状态', 'text']
];

/* ---------- Sheet7 还款计划明细（多批次还本） ---------- */
const REPAYMENT_COLUMNS: ColumnSpec[] = [
  ['seq', '序号', 'num'],
  ['bank', '金融机构名称', 'text'],
  ['contractNo', '合同编号', 'text'],
  ['repaymentDate', '还本日期', 'date'],
  ['principal', '应还本金', 'num'],
  ['interest', '应付利息', 'num'],
  ['type', '还款类型', 'text'],
  ['repaySource', '还款资金来源', 'text'],
  ['fundingStatus', '资金状态', 'text']
];

/* ---------- 债券（7-sheet 之外，保留既有债券数据能力） ---------- */
function bondColumns(): FinancingColumn[] {
  return financingTemplate.getDisplayFields('bondLedger').map(field => ({
    key: field.uiKey || field.key,
    label: field.label,
    type: ['number', 'amount', 'percentage', 'currency'].includes(field.type)
      ? 'num'
      : field.type === 'date'
        ? 'date'
        : 'text',
    editable: field.uiKey !== 'seq' && field.key !== 'serialNo'
  }));
}

export interface FinancingLedgerTemplateSheet {
  id: string;
  label: string;
  fileName: string;
  columns: FinancingColumn[];
}

/** 7-sheet 台账模版（顺序即页面 Tab 顺序） */
export const FINANCING_LEDGER_TEMPLATE: FinancingLedgerTemplateSheet[] = [
  { id: 'loans', label: '流动贷款&项目贷款', fileName: '流动贷款项目贷款', columns: columns(LOAN_COLUMNS) },
  { id: 'bills', label: '银行承兑汇票&国内证&保函', fileName: '银行承兑汇票国内证保函', columns: columns(BILL_COLUMNS) },
  { id: 'forex', label: '外币贷款', fileName: '外币贷款', columns: columns(FOREX_COLUMNS) },
  { id: 'lc', label: '国际证', fileName: '国际证', columns: columns(LC_COLUMNS) },
  { id: 'advance', label: '押汇', fileName: '押汇', columns: columns(ADVANCE_COLUMNS) },
  { id: 'credit', label: '综合授信额度', fileName: '综合授信额度', columns: columns(CREDIT_COLUMNS) },
  { id: 'repayment', label: '还款计划明细', fileName: '还款计划明细', columns: columns(REPAYMENT_COLUMNS) }
];

/** 核心字段视图（每个台账默认展示的核心列，其余进「全部字段」） */
export const FINANCING_LEDGER_CORE_FIELDS: Record<string, string[]> = {
  loans: ['seq', 'entity', 'division', 'bank', 'contractNo', 'amount', 'rate', 'startDate', 'dueDate', 'balance', 'nextPrincipalDate', 'status'],
  bills: ['seq', 'entity', 'bank', 'ccy', 'totalAmount', 'financeAmount', 'margin', 'startDate', 'dueDate', 'instrumentNo', 'contractRate', 'status'],
  forex: ['seq', 'entity', 'bank', 'contractNo', 'amount', 'ccy', 'rate', 'startDate', 'dueDate', 'balance', 'status'],
  lc: ['seq', 'entity', 'bank', 'ccy', 'totalAmount', 'financeAmount', 'margin', 'startDate', 'dueDate', 'instrumentNo', 'status'],
  advance: ['seq', 'entity', 'bizType', 'advanceNo', 'amount', 'ccy', 'rate', 'startDate', 'dueDate', 'balance', 'status'],
  credit: ['creditMode', 'creditEntity', 'creditBank', 'creditStart', 'creditEnd', 'creditLimit', 'ccy', 'guarantee', 'status'],
  repayment: ['seq', 'bank', 'contractNo', 'repaymentDate', 'principal', 'interest', 'fundingStatus'],
  bonds: ['seq', 'issuer', 'category', 'creditor', 'balance', 'rate', 'dueDate', 'status']
};

/** 组装 store 可用的台账配置（7-sheet + 债券兼容） */
export function buildFinancingLedgerTabs(): Record<string, FinancingLedgerConfig> {
  const tabs: Record<string, FinancingLedgerConfig> = {};
  FINANCING_LEDGER_TEMPLATE.forEach(sheet => {
    tabs[sheet.id] = {
      label: sheet.label,
      fileName: sheet.fileName,
      columns: sheet.columns,
      rows: []
    };
  });
  tabs.bonds = {
    label: '债券明细',
    fileName: '债券明细',
    columns: bondColumns(),
    rows: []
  };
  return tabs;
}
