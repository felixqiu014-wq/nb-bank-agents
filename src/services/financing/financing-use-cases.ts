// 融资管理 Use Case：页面按钮、机器人命令和 AI 意图统一从这里修改业务状态。

import type { FinancingLprCurrent, FinancingRow, FinancingStore } from '../../types/financing';

export type FinancingAction =
  | { type: 'update-loan-balance'; rowId: string; amountWan: unknown }
  | { type: 'update-lpr-rate'; term: 'y1' | 'y5'; rate: unknown }
  | { type: 'replace-lpr'; date: string; y1: unknown; y5: unknown }
  | { type: 'add-credit'; amountWan: unknown; bank?: string; entity?: string };

export interface FinancingActionResult {
  action: FinancingAction['type'];
  ok: boolean;
  changed: boolean;
  message: string;
  row?: FinancingRow;
}

export type FinancingIntent =
  | { type: 'update-loan-balance'; amountWan: number }
  | { type: 'update-lpr-rate'; term: 'y1' | 'y5'; rate: number }
  | { type: 'add-credit'; amountWan: number };

/** 只识别高置信度的结构化修改意图，其余自然语言交给 FastGPT 对话。 */
export function parseFinancingIntent(input: string): FinancingIntent | null {
  const textValue = String(input || '').trim();
  if (!textValue) return null;

  if (/(修改|调整|更改|更新).{0,12}(贷款|融资).{0,12}(余额|本金)|(贷款|融资).{0,12}(余额|本金).{0,12}(改为|修改为|调整为|更新为)/i.test(textValue)) {
    const amount = amountInWanFromText(textValue);
    if (amount != null && amount >= 0) return { type: 'update-loan-balance', amountWan: amount };
  }

  if (/(更新|修改|调整).{0,12}LPR/i.test(textValue)) {
    const rate = ratePercentFromText(textValue);
    if (rate != null && rate >= 0 && rate <= 100) {
      const term = /5\s*年|五年/.test(textValue) ? 'y5' : 'y1';
      return { type: 'update-lpr-rate', term, rate };
    }
  }

  if (/(新增|增加|补录).{0,12}授信/i.test(textValue)) {
    const amount = amountInWanFromText(textValue);
    if (amount != null && amount >= 0) return { type: 'add-credit', amountWan: amount };
  }
  return null;
}

export function executeFinancingIntent(
  store: FinancingStore,
  intent: FinancingIntent
): FinancingActionResult {
  if (intent.type === 'update-loan-balance') {
    const firstLoan = store.getLedger('loans', 'all').rows[0];
    if (!firstLoan?.__id) return failed(intent.type, '当前没有贷款记录可修改');
    return updateLoanBalance(store, firstLoan.__id, intent.amountWan);
  }
  return executeFinancingAction(store, intent.type === 'update-lpr-rate'
    ? intent
    : { type: 'add-credit', amountWan: intent.amountWan });
}

export function executeFinancingAction(
  store: FinancingStore,
  action: FinancingAction
): FinancingActionResult {
  switch (action.type) {
    case 'update-loan-balance':
      return updateLoanBalance(store, action.rowId, action.amountWan);
    case 'update-lpr-rate':
      return updateLprRate(store, action.term, action.rate);
    case 'replace-lpr':
      return replaceLpr(store, action.date, action.y1, action.y5);
    case 'add-credit':
      return addCredit(store, action.amountWan, action.bank, action.entity);
  }
  return failed('add-credit', '不支持的融资业务动作');
}

export function updateLoanBalance(
  store: FinancingStore,
  rowId: string,
  amountValue: unknown
): FinancingActionResult {
  const amountWan = amountInWan(amountValue);
  if (amountWan == null || amountWan < 0) {
    return failed('update-loan-balance', '贷款余额必须是大于等于 0 的有效金额（万元）');
  }
  const row = store.getLedger('loans', 'all').rows.find(item => item.__id === String(rowId));
  if (!row) return failed('update-loan-balance', '未找到要修改的贷款记录');
  const bank = text(row.bank || row.unit || row.contractNo, '该笔贷款');
  const changed = store.updateField('loans', String(rowId), 'balance', amountWan);
  return changed
    ? { action: 'update-loan-balance', ok: true, changed: true, row, message: `已将「${bank}」余额更新为 ${formatAmount(amountWan)} 万元` }
    : failed('update-loan-balance', '贷款余额更新失败');
}

export function updateLprRate(
  store: FinancingStore,
  term: 'y1' | 'y5',
  rateValue: unknown
): FinancingActionResult {
  const rate = ratePercent(rateValue);
  if (rate == null || rate < 0 || rate > 100) {
    return failed('update-lpr-rate', 'LPR 利率必须是 0 至 100 之间的有效数值');
  }
  const patch: Partial<FinancingLprCurrent> = { [term]: `${rate.toFixed(2)}%` };
  store.setLprCurrent(patch);
  return {
    action: 'update-lpr-rate',
    ok: true,
    changed: true,
    message: `${term === 'y1' ? '1 年期' : '5 年期以上'} LPR 已更新为 ${rate.toFixed(2)}%`
  };
}

export function replaceLpr(
  store: FinancingStore,
  date: string,
  y1Value: unknown,
  y5Value: unknown
): FinancingActionResult {
  const y1 = ratePercent(y1Value);
  const y5 = ratePercent(y5Value);
  if (!text(date) || y1 == null || y5 == null || y1 < 0 || y5 < 0 || y1 > 100 || y5 > 100) {
    return failed('replace-lpr', '请完整填写有效的 LPR 生效日期和两档利率');
  }
  store.updateLprCurrent({ date: text(date), y1: `${y1.toFixed(2)}%`, y5: `${y5.toFixed(2)}%` });
  return {
    action: 'replace-lpr',
    ok: true,
    changed: true,
    message: `LPR 已更新：${text(date)} 起执行 1 年期 ${y1.toFixed(2)}% / 5 年期以上 ${y5.toFixed(2)}%`
  };
}

export function addCredit(
  store: FinancingStore,
  amountValue: unknown,
  bank = '待补录',
  entity = '待补录'
): FinancingActionResult {
  const amountWan = amountInWan(amountValue);
  if (amountWan == null || amountWan < 0) {
    return failed('add-credit', '授信额度必须是大于等于 0 的有效金额（万元）');
  }
  const index = store.getLedger('credit', 'all').rows.length + 1;
  const row = store.addRow('credit', {
    creditMode: '集团授信',
    creditEntity: text(entity, '待补录'),
    creditBank: text(bank, '待补录'),
    creditStart: '',
    creditEnd: '',
    creditLimit: amountWan,
    ccy: 'CNY',
    creditContract: `待补录授信-${String(index).padStart(2, '0')}`,
    guarantee: '待补录'
  });
  if (!row) return failed('add-credit', '当前数据源不支持新增授信');
  return {
    action: 'add-credit',
    ok: true,
    changed: true,
    row,
    message: `已新增一笔 ${formatAmount(amountWan)} 万元授信额度`
  };
}

export function buildFinancingReportText(
  store: FinancingStore,
  now: Date = new Date()
): string {
  const kpis = store.getKpis();
  const alerts = store.getAlerts();
  const credit = store.getCreditSummary();
  const exposure = store.getBankExposure().slice(0, 3);
  const entities = store.getEntityDistribution().slice(0, 3);
  const lpr = store.getLpr().current;
  const next = alerts.nextDate.sub || '暂无可识别到期事项';
  const bankText = exposure.length
    ? exposure.map(row => `${row.bank} ${formatAmount(row.used)}（已用）/ ${formatAmount(row.remain)}（剩余）`).join('、')
    : '暂无银行敞口数据';
  const entityText = entities.length
    ? entities.map(row => `${row.entity} ${formatAmount(row.amount)} 万`).join('、')
    : '暂无主体分布数据';
  return `融资管理报告
报告日期：${now.toLocaleDateString('zh-CN')}　　数据来源：${store.getState().source.type === 'review-dataset' ? '上传审阅数据' : '未加载业务数据'}
编制部门：资金管理部

第一部分 · 摘要与概览
当前存量融资 ${formatAmount(kpis.totalOutstanding)} 万元，加权平均成本率 ${kpis.weightedCostRate.toFixed(2)}%，授信总额度 ${formatAmount(kpis.totalCredit)} 万元，本月到期规模 ${formatAmount(kpis.currentMonthDue)} 万元。
融资主体余额前三：${entityText}。

第二部分 · 存量融资结构分析
当前合作机构敞口：${bankText}。
授信机构 ${credit.count} 家，已用额度 ${formatAmount(credit.used)} 万元，剩余可用额度 ${formatAmount(credit.remain)} 万元。

第三部分 · 到期与还款计划
${alerts.principal.sub}；${alerts.interest.sub}。下一到期节点：${next}。

第四部分 · 额度与利率风险提示
当前 LPR：${lpr.date} 起，1 年期 ${lpr.y1}，5 年期以上 ${lpr.y5}。请重点关注短期集中兑付、单一机构集中度和浮动利率重定价影响。

第五部分 · 管理建议
一、提前复核近期到期本金与利息，完成续贷或备付安排；
二、结合剩余授信空间优化机构结构，降低单一机构依赖；
三、持续跟踪 LPR 调整，并复核浮动利率合同的重定价条款。`;
}

function failed(action: FinancingAction['type'], message: string): FinancingActionResult {
  return { action, ok: false, changed: false, message };
}

function amountInWan(value: unknown): number | null {
  const raw = String(value ?? '').replace(/[,，\s]/g, '').trim();
  if (!raw) return null;
  const numeric = raw.match(/[+-]?\d+(?:\.\d+)?/);
  if (!numeric) return null;
  const number = Number(numeric[0]);
  if (!Number.isFinite(number)) return null;
  if (/亿元/.test(raw)) return number * 10000;
  if (/万元?|万(?!元)/.test(raw)) return number;
  if (/元/.test(raw)) return number / 10000;
  return number;
}

function amountInWanFromText(value: string): number | null {
  const matches = [...String(value || '').matchAll(/[+-]?\d+(?:\.\d+)?\s*(?:亿元|万元|万|元)?/g)];
  const match = matches.at(-1)?.[0];
  return match ? amountInWan(match) : null;
}

function ratePercentFromText(value: string): number | null {
  const textValue = String(value || '');
  const percentMatches = [...textValue.matchAll(/[+-]?\d+(?:\.\d+)?\s*%/g)];
  if (percentMatches.length) return ratePercent(percentMatches.at(-1)?.[0]);
  const numbers = [...textValue.matchAll(/[+-]?\d+(?:\.\d+)?/g)];
  return ratePercent(numbers.at(-1)?.[0]);
}

function ratePercent(value: unknown): number | null {
  const raw = String(value ?? '').replace(/[,，\s]/g, '').trim();
  if (!raw) return null;
  const numeric = raw.match(/[+-]?\d+(?:\.\d+)?/);
  if (!numeric) return null;
  const number = Number(numeric[0]);
  if (!Number.isFinite(number)) return null;
  return number <= 1 && !raw.includes('%') ? number * 100 : number;
}

function formatAmount(value: number): string {
  return value.toLocaleString('zh-CN', { maximumFractionDigits: 2 });
}

function text(value: unknown, fallback = ''): string {
  const result = String(value ?? '').trim();
  return result || fallback;
}
