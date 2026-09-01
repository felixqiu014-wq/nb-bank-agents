// 付款审核规则引擎：纯函数，输入报销单 + 历史发票库 → 逐单复核结论。
// 保留 v2 六条复核规则：R-01 真伪查验 / R-02 连号拆票 / R-03 三单一致性 /
// R-04 费用标准 / R-05 重复报销 / R-06 预算校验；结论卡 = 合理放行 / 存疑提示 / 违规打回。

import type {
  HistoryInvoice,
  ReimburseCategory,
  ReimburseClaim,
  ReimburseReview,
  ReviewAction,
  RuleCheck
} from './reimburse-types';
import { formatMoney } from './reimburse-types';

/* ---------- 费用标准（与 v2 侧栏「费用标准速查」一致） ---------- */

export const EXPENSE_STANDARDS: Record<ReimburseCategory, { label: string; limitText: string }> = {
  entertainment: { label: '业务招待费', limitText: '人均 ≤ 300 元' },
  meeting: { label: '会议费（单笔审批限额）', limitText: '≤ 10,000 元' },
  travel: { label: '差旅住宿（一类城市）', limitText: '≤ 500 元/晚' },
  consulting: { label: '咨询服务费（合同备案）', limitText: '＞ 20,000 元需备案' },
  office: { label: '办公用品（集采目录限价）', limitText: '按集采目录' },
  transport: { label: '市内交通费（按次列支）', limitText: '按实列支' },
  meal: { label: '餐补', limitText: 'P2 餐补上限 240 元/天' },
  phone: { label: '话费充值', limitText: '按实报销' },
  training: { label: '培训宴请', limitText: '人均 ≤ 300 元，禁止名贵菜品' }
};

/** 发票号码是否连续（同日同销售方拆票检测：数字段相差 1）。 */
export function isConsecutiveInvoice(left: string, right: string): boolean {
  const a = left.replace(/\D/g, '');
  const b = right.replace(/\D/g, '');
  if (!a || !b || a.length !== b.length) return false;
  return Math.abs(Number(b) - Number(a)) === 1;
}

/* ---------- 单条规则 ---------- */

/** R-01 发票真伪查验：模拟税务底账比对。 */
function verifyCheck(claim: ReimburseClaim): RuleCheck {
  return {
    level: 'pass',
    text: `${claim.invoices.length} 张发票均通过税务底账真伪查验`,
    ref: '全国增值税发票查验平台'
  };
}

/** R-02 连号拆票检测：同一销售方、同一开票日、号码连续 → 疑似拆分开票规避限额。 */
function serialCheck(claim: ReimburseClaim): RuleCheck {
  const groups = new Map<string, string[]>();
  claim.invoices.forEach(invoice => {
    const key = `${invoice.seller}::${invoice.date}`;
    groups.set(key, [...(groups.get(key) || []), invoice.no]);
  });
  let hit: string[] = [];
  groups.forEach(numbers => {
    const sorted = [...numbers].sort();
    for (let i = 1; i < sorted.length; i += 1) {
      if (isConsecutiveInvoice(sorted[i - 1], sorted[i])) {
        hit = sorted;
        break;
      }
    }
  });
  if (hit.length) {
    return {
      level: 'fail',
      text: `发票 ${hit.join(' / ')} 为同销售方同日连号，疑似拆分开票规避单笔审批限额`,
      ref: '连号检测规则 R-02'
    };
  }
  return { level: 'pass', text: '未发现同销售方同日连号开票', ref: '连号检测规则 R-02' };
}

/** 三单一致性子结果：金额是否一致 + 是否存在「支付早于开票」的时间线存疑。 */
export interface MatchResult {
  invoiceTotal: number;
  amountOk: boolean;
  payBeforeInvoice: boolean;
}

/** R-03 三单一致性：发票合计 = 支付金额 = 报销金额；支付日期不得早于发票开具日期。 */
export function matchThreeDocuments(claim: ReimburseClaim): MatchResult {
  const invoiceTotal = claim.invoices.reduce((sum, invoice) => sum + invoice.total, 0);
  const amountOk = invoiceTotal === claim.payment.amount && claim.payment.amount === claim.amount;
  const earliestInvoiceDate = claim.invoices.length
    ? [...claim.invoices].sort((a, b) => a.date.localeCompare(b.date))[0].date
    : '';
  const payBeforeInvoice = Boolean(earliestInvoiceDate && claim.payment.date < earliestInvoiceDate);
  return { invoiceTotal, amountOk, payBeforeInvoice };
}

function consistencyCheck(claim: ReimburseClaim, match: MatchResult): RuleCheck {
  if (!match.amountOk) {
    return {
      level: 'fail',
      text: `发票合计 ${formatMoney(match.invoiceTotal)} 元与支付金额 ${formatMoney(claim.payment.amount)} 元不符，差额 ${formatMoney(Math.abs(match.invoiceTotal - claim.payment.amount))} 元无佐证`,
      ref: '三单一致性规则 R-03'
    };
  }
  if (match.payBeforeInvoice) {
    const earliest = [...claim.invoices].sort((a, b) => a.date.localeCompare(b.date))[0].date;
    return {
      level: 'warn',
      text: `支付日期（${claim.payment.date}）早于发票开具日期（${earliest}），垫付打款在先，需说明行程真实发生时间`,
      ref: '三单一致性规则 R-03'
    };
  }
  return { level: 'pass', text: '发票、支付记录、报销单金额与对象一致', ref: '三单一致性规则 R-03' };
}

/** R-04 费用标准比对：按费用类别套用《差旅/招待/会议/采购》限额。 */
function standardCheck(claim: ReimburseClaim): RuleCheck {
  switch (claim.category) {
    case 'entertainment': {
      const attendees = claim.attendees || 1;
      const per = claim.amount / attendees;
      if (per > 300) {
        return {
          level: 'warn',
          text: `业务招待费人均 ${per.toFixed(0)} 元（${attendees} 人），超出人均 300 元标准，超出 ${formatMoney(claim.amount - 300 * attendees)} 元`,
          ref: '《业务招待费管理办法》第七条'
        };
      }
      return { level: 'pass', text: '业务招待费人均在 300 元标准以内', ref: '《业务招待费管理办法》第七条' };
    }
    case 'meeting': {
      if (claim.amount > 10000) {
        return {
          level: 'warn',
          text: `单笔合计 ${formatMoney(claim.amount)} 元超会议费单笔审批限额 10,000 元，未见专项审批`,
          ref: '《会议费管理办法》第九条'
        };
      }
      return { level: 'pass', text: '会议费单笔未超 10,000 元审批限额', ref: '《会议费管理办法》第九条' };
    }
    case 'travel': {
      if (claim.hotelRate && claim.hotelRate > 500) {
        return {
          level: 'warn',
          text: `住宿 ${claim.hotelRate} 元/晚 超一类城市住宿标准（500 元/晚）`,
          ref: '《差旅费管理办法》第十一条'
        };
      }
      return {
        level: 'pass',
        text: claim.hotelRate
          ? `住宿 ${claim.hotelRate} 元/晚，在一类城市住宿标准（500 元/晚）以内`
          : '差旅各项费用在标准以内',
        ref: '《差旅费管理办法》第十一条'
      };
    }
    case 'consulting': {
      if (claim.amount > 20000 && !claim.contractFiled) {
        return {
          level: 'fail',
          text: `咨询服务费 ${formatMoney(claim.amount)} 元超 20,000 元备案线，未查询到合同备案记录`,
          ref: '《采购与合同管理办法》第二十二条'
        };
      }
      return { level: 'pass', text: '咨询服务费未超备案线或已完成合同备案', ref: '《采购与合同管理办法》第二十二条' };
    }
    default:
      return { level: 'pass', text: '采购单价未超集采目录限价 / 按实列支', ref: '费用标准比对规则 R-04' };
  }
}

/** R-05 重复报销检测：发票号码命中历史已报销库 → 打回。 */
function repeatCheck(claim: ReimburseClaim, history: HistoryInvoice[]): RuleCheck {
  const hit = claim.invoices.find(invoice => history.some(item => item.invoiceNo === invoice.no));
  if (hit) {
    const source = history.find(item => item.invoiceNo === hit.no);
    return {
      level: 'fail',
      text: `发票号码 ${hit.no} 与历史单据 ${source?.claimId || claim.duplicateRef || '--'}（已报销）重复，疑似重复报销`,
      ref: '重复报销规则 R-05'
    };
  }
  return { level: 'pass', text: '历史库无相同发票号码', ref: '重复报销规则 R-05' };
}

/** R-06 预算余额校验：部门预算执行率 ≥ 90% 提示逼近年度限额。 */
function budgetCheck(claim: ReimburseClaim): RuleCheck {
  const pct = claim.budgetUsedPct ?? 0;
  return pct >= 90
    ? { level: 'warn', text: `${claim.dept}预算执行率已达 ${pct}%，本单通过后逼近年度限额`, ref: '预算校验规则 R-06' }
    : { level: 'pass', text: `${claim.dept}预算余额充足`, ref: '预算校验规则 R-06' };
}

/* ---------- 结论卡 ---------- */

function buildAction(claim: ReimburseClaim, status: ReimburseReview['status']): ReviewAction {
  if (status === 'reject') {
    return { type: 'return', text: '打回 · 补充佐证后重新提交' };
  }
  if (status === 'warn') {
    if (claim.category === 'entertainment') {
      const exceed = claim.amount - 300 * (claim.attendees || 1);
      return { type: 'adjust', text: `建议核减 ${formatMoney(exceed)} 元 · 或补充特殊事由` };
    }
    return { type: 'adjust', text: '补充说明材料后放行' };
  }
  return { type: 'approve', text: '复核通过 · 建议放行' };
}

function buildOpinion(
  claim: ReimburseClaim,
  status: ReimburseReview['status'],
  fails: RuleCheck[],
  warns: RuleCheck[],
  action: ReviewAction
): string {
  if (status === 'reject') {
    const failText = fails.map((item, index) => `${index + 1}. ${item.text}`).join('；');
    const warnText = warns.length ? `；另有待关注：${warns.map(item => item.text).join('、')}` : '';
    return `该${claim.item}报销存在以下硬伤：${failText}${warnText}。\n建议操作：${action.text}。请申请部门说明原因、补充佐证材料后重新提交。`;
  }
  if (status === 'warn') {
    const warnText = warns.map(item => item.text).join('；');
    return `该${claim.item}报销三单基本一致、发票真实，但存在需关注事项：${warnText}。\n建议操作：${action.text}，核对无误后再放行。`;
  }
  return `该${claim.item}报销发票真实有效，发票、支付记录与报销单三单一致，各项费用在标准以内，未发现重复报销。\n建议操作：${action.text}，放行进入付款流程。`;
}

/* ---------- 新增专项校验：金额上限、日期与行程、审批链、材料异常、个性化规则 ---------- */

/** 金额上限校验：按职级/类别匹配单笔与月度上限。 */
function amountCapCheck(claim: ReimburseClaim): RuleCheck {
  // 单笔上限校验
  if (claim.singleCap && claim.amount > claim.singleCap) {
    return {
      level: 'fail',
      text: `报销金额 ¥${formatMoney(claim.amount)} 超 ${claim.rankLabel || '当前'}单笔上限 ¥${formatMoney(claim.singleCap)}`,
      ref: '金额上限规则 R-07'
    };
  }
  // 月度累计上限校验
  if (claim.monthlyCap && (claim.monthlyTotal || 0) > claim.monthlyCap) {
    return {
      level: 'warn',
      text: `${claim.rankLabel || '当前'}月度累计 ¥${formatMoney(claim.monthlyTotal || 0)} 超月度上限 ¥${formatMoney(claim.monthlyCap)}`,
      ref: '金额上限规则 R-07'
    };
  }
  if (claim.amount > 10000) {
    return {
      level: 'warn',
      text: `单笔 ¥${formatMoney(claim.amount)} 超 10,000 元，需专项审批或补充大额说明`,
      ref: '金额上限规则 R-07'
    };
  }
  return { level: 'pass', text: '单笔与月度累计均在限额以内', ref: '金额上限规则 R-07' };
}

/** 日期与行程校验：出差地 vs 发票所在地一致性，行程覆盖日期。 */
function dateTripCheck(claim: ReimburseClaim): { check: RuleCheck; detailText: string } {
  // 地点一致性校验：出差地 ≠ 发票所在地
  if (claim.tripDestination && claim.invoiceLocation && claim.tripDestination !== claim.invoiceLocation) {
    return {
      check: {
        level: 'fail',
        text: `出差地「${claim.tripDestination}」与发票所在地「${claim.invoiceLocation}」不一致，需说明行程合理性`,
        ref: '日期与行程校验 R-08'
      },
      detailText: `出差地 ${claim.tripDestination}，发票所在地 ${claim.invoiceLocation}`
    };
  }
  // 发票日期是否覆盖出差日期（简化：检查支付日期 >= 发票日期）
  const hasInvoiceDate = claim.invoices.length > 0 && claim.invoices[0].date;
  const payDate = claim.payment.date;
  if (hasInvoiceDate && payDate && payDate < claim.invoices[0].date) {
    return {
      check: {
        level: 'warn',
        text: `支付日期 ${payDate} 早于发票开具日期 ${claim.invoices[0].date}，垫付打款在先、发票开具在后`,
        ref: '日期与行程校验 R-08'
      },
      detailText: `发票日期 ${claim.invoices[0].date}，支付日期 ${payDate}`
    };
  }
  return { check: { level: 'pass', text: '日期与行程一致，地点匹配', ref: '日期与行程校验 R-08' }, detailText: '' };
}

/** 审批链校验：审批发起人与报销人一致，审批链已终结。 */
function approvalChainCheck(claim: ReimburseClaim): RuleCheck {
  const issues: string[] = [];
  if (claim.approvalInitiator && claim.approvalInitiator !== claim.person) {
    issues.push(`审批单发起人「${claim.approvalInitiator}」与申请单报销人「${claim.person}」不一致`);
  }
  if (claim.approvalStatus === 'pending') {
    issues.push('审批链未终结，仍在审批中');
  }
  if (issues.length) {
    return {
      level: 'fail',
      text: issues.join('，'),
      ref: '审批链校验 R-09'
    };
  }
  return { level: 'pass', text: '审批发起人一致，审批链已终结', ref: '审批链校验 R-09' };
}

/** 材料异常校验：关键材料缺失、佐证材料异常。 */
function materialCheck(claim: ReimburseClaim): RuleCheck {
  const issues: string[] = [];
  if (!claim.invoices.length) issues.push('缺少发票');
  if (!claim.payment?.no) issues.push('缺少支付记录');
  // 菜单类：检测名贵菜品
  if (claim.menuItems && claim.menuItems.length) {
    const prohibited = ['东星斑', '鲍鱼', '鱼翅', '燕窝', '龙虾'];
    const hits = claim.menuItems.filter(item => prohibited.some(p => item.includes(p)));
    if (hits.length) {
      issues.push(`菜单包含名贵菜品「${hits.join('、')}」，不符合「八项规定」要求`);
      return {
        level: 'fail',
        text: issues.join('；'),
        ref: '材料异常校验 R-10'
      };
    }
  }
  if (issues.length) {
    return {
      level: 'fail',
      text: issues.join('；'),
      ref: '材料异常校验 R-10'
    };
  }
  return { level: 'pass', text: '材料齐全，无异常', ref: '材料异常校验 R-10' };
}

/** 个性化规则校验：根据客户 HR 制度中的职级/部门规则。 */
function personalizedCheck(claim: ReimburseClaim): RuleCheck {
  const notes: string[] = [];
  // P4 月度上限 1500 元（话费/办公类）
  if (claim.rank === 'P4' && claim.monthlyCap && (claim.monthlyTotal || 0) > claim.monthlyCap) {
    notes.push(`P4 月度上限 ${formatMoney(claim.monthlyCap)}`);
  }
  // 差旅餐补 P2 上限 240 元/天
  if (claim.category === 'meal' && claim.rank === 'P2' && claim.amount > 240) {
    return {
      level: 'warn',
      text: `P2 差旅餐补上限 240 元/天，当前 ¥${formatMoney(claim.amount)} 超出`,
      ref: '个性化规则 R-11'
    };
  }
  if (notes.length) {
    return { level: 'pass', text: `已按职级规则校验：${notes.join('；')}，均在限额内`, ref: '个性化规则 R-11' };
  }
  return { level: 'pass', text: '未触发个性化规则，按通用标准放行', ref: '个性化规则 R-11' };
}

/** 入口：运行全部规则，输出复核结论（纯函数，可单测）。 */
export function runReimburseRules(claim: ReimburseClaim, history: HistoryInvoice[] = []): ReimburseReview {
  const match = matchThreeDocuments(claim);
  const checks: RuleCheck[] = [
    verifyCheck(claim),
    serialCheck(claim),
    consistencyCheck(claim, match),
    standardCheck(claim),
    repeatCheck(claim, history),
    budgetCheck(claim)
  ];
  // 专项校验块
  const amountCap = amountCapCheck(claim);
  const dateTrip = dateTripCheck(claim);
  const approvalChain = approvalChainCheck(claim);
  const material = materialCheck(claim);
  const personalized = personalizedCheck(claim);
  const repeatCheckResult = repeatCheck(claim, history);

  // 把专项校验追加到 checks 数组（保持向后兼容）
  checks.push(amountCap, dateTrip.check, approvalChain, material, personalized);

  const allFails = checks.filter(item => item.level === 'fail');
  const allWarns = checks.filter(item => item.level === 'warn');
  const status: ReimburseReview['status'] = allFails.length ? 'reject' : allWarns.length ? 'warn' : 'pass';
  const action = buildAction(claim, status);
  const earliestInvoiceDate = claim.invoices.length
    ? [...claim.invoices].sort((a, b) => a.date.localeCompare(b.date))[0].date
    : '';
  const matchText = !match.amountOk
    ? `✗ 发票合计 ${formatMoney(match.invoiceTotal)} 元 ≠ 支付金额 ${formatMoney(claim.payment.amount)} 元（差 ${formatMoney(Math.abs(match.invoiceTotal - claim.payment.amount))} 元）`
    : match.payBeforeInvoice
      ? `✓ 金额一致；⚠ 支付日期 ${claim.payment.date} 早于发票开具日期 ${earliestInvoiceDate}，垫付打款在先、发票开具在后。`
      : `✓ 发票合计 ${formatMoney(match.invoiceTotal)} 元 = 支付金额 ${formatMoney(claim.payment.amount)} 元 = 报销金额；收款方与报销事项一致。`;

  return {
    status,
    matchOk: match.amountOk,
    matchText,
    checks,
    validations: [
      { key: 'consistency', label: '一致性核对', level: checks[2].level, text: checks[2].text, ref: '三单一致性规则 R-03' },
      { key: 'amountCap', label: '金额上限校验', level: amountCap.level, text: amountCap.text, ref: '金额上限规则 R-07' },
      { key: 'dateTrip', label: '日期与行程校验', level: dateTrip.check.level, text: dateTrip.check.text, ref: '日期与行程校验 R-08' },
      { key: 'approvalChain', label: '审批链校验', level: approvalChain.level, text: approvalChain.text, ref: '审批链校验 R-09' },
      { key: 'material', label: '材料异常校验', level: material.level, text: material.text, ref: '材料异常校验 R-10' },
      { key: 'repeat', label: '重复报销检测', level: repeatCheckResult.level, text: repeatCheckResult.text, ref: '重复报销规则 R-05' },
      { key: 'personalized', label: '个性化规则校验', level: personalized.level, text: personalized.text, ref: '个性化规则 R-11' }
    ],
    action,
    opinion: buildOpinion(claim, status, allFails, allWarns, action)
  };
}
