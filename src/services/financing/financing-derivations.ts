// 融资派生计算模块：从 financing-store 拆出的纯函数派生层。
//
// 职责：所有「读 state → 返回纯数据」的派生视图（KPI/告警/卡片/分布/产品台账/利息/授信），
// 只读 state（通过 buildFinancingDerivations 闭包捕获），无内部写操作。
// store 注入与状态相关的 helper（entityAllowed / getToday），其余工具均为本模块纯函数。
//
// 同时导出 store / ledger-model 共享的纯函数工具（numberValue/text/dateKey/normalizeRows 等），
// 保持各文件行为与拆前完全一致。

import { calculateInterest, type InterestCalculationInput, type InterestPrincipalPayment } from '../../domain/interest-calculation';
import { dateKey, numberValue, text } from '../../utils/coerce';

export { dateKey, numberValue, text };
import type {
  FinancingAlerts,
  FinancingAlertDetail,
  FinancingBankBalance,
  FinancingBankExposure,
  FinancingCard,
  FinancingColumn,
  FinancingCreditSummary,
  FinancingEntityDistribution,
  FinancingInterestData,
  FinancingKpis,
  FinancingMaturityDistribution,
  FinancingMaturityPoint,
  FinancingProductLedger,
  FinancingProductsResult,
  FinancingRow,
  FinancingStoreState
} from '../../types/financing';

const DAY_MS = 24 * 60 * 60 * 1000;

/* ---------- 纯函数工具（store / ledger-model 共享，行为与拆前一致） ---------- */

export function clone<T>(value: T): T {
  return value == null ? value : structuredClone(value);
}

export function amountWan(value: unknown, fallback = 0): number {
  if (typeof value === 'number') return Number.isFinite(value) ? value : fallback;
  const valueText = String(value ?? '').trim();
  const result = numberValue(valueText, fallback);
  if (/亿元?/.test(valueText)) return result * 10000;
  if (/万元?/.test(valueText)) return result;
  if (/元/.test(valueText)) return result / 10000;
  return result;
}

export function percent(value: unknown, fallback = 0): number {
  const valueText = String(value ?? '').trim();
  const result = numberValue(valueText, fallback);
  if (!valueText.includes('%') && Math.abs(result) > 0 && Math.abs(result) <= 1) return result * 100;
  return result;
}

export function formatNumber(value: unknown): string {
  return Number(value || 0).toLocaleString('zh-CN');
}

export function formatCell(value: unknown, column?: FinancingColumn): string {
  if (value == null || value === '' || value === '--') return '--';
  if (column?.type !== 'num') return String(value);
  const normalized = numberValue(value, Number.NaN);
  if (!Number.isFinite(normalized)) return String(value);
  return /利率|年化|LPR|率\(%\)/i.test(column.label || '')
    ? normalized.toFixed(2)
    : formatNumber(normalized);
}

export function isLocalCcyValue(value: unknown): boolean {
  const ccy = text(value);
  return ccy === '' || ccy === 'CNY' || ccy === 'RMB' || ccy === '人民币';
}

export function normalizeRows(
  rows: readonly FinancingRow[],
  columns: readonly FinancingColumn[],
  ledger: string
): FinancingRow[] {
  return rows.map((source, index) => {
    const row: FinancingRow = clone(source);
    row.__id = text(source.__id || source.id || source.financingBusinessNo, `${ledger}-${index + 1}`);
    columns.forEach(column => {
      if (!(column.key in row) || column.type !== 'num') return;
      row[column.key] = row[column.key] === '--' || row[column.key] === ''
        ? null
        : numberValue(row[column.key], 0);
    });
    if (ledger === 'credit') {
      if ('creditUsed' in row) row.creditUsed = row.creditUsed === '--' ? null : amountWan(row.creditUsed);
      if ('creditRemain' in row) row.creditRemain = row.creditRemain === '--' ? null : amountWan(row.creditRemain);
    }
    return row;
  });
}

/* ---------- 派生层入口 ---------- */

export interface FinancingDerivationsHelpers {
  /** 判断某行是否属于当前选中的主体范围（由 store 注入，依赖 state.entityFilter）。 */
  entityAllowed: (row: FinancingRow) => boolean;
  /** 当前业务日（0 点，由 store 注入，依赖 options.today）。 */
  getToday: () => Date;
}

export interface FinancingDerivations {
  getKpis(): FinancingKpis;
  getAlerts(): FinancingAlerts;
  getFinanceCards(): FinancingCard[];
  getMaturityDistribution(): FinancingMaturityDistribution;
  getFinancingProducts(): FinancingProductsResult;
  getCreditSummary(): FinancingCreditSummary;
  getInterest(period?: string): FinancingInterestData;
  getBankExposure(): FinancingBankExposure[];
  getBankBalanceDistribution(): FinancingBankBalance[];
  getEntityDistribution(): FinancingEntityDistribution[];
  getCreditDistribution(): FinancingEntityDistribution[];
}

/** 纯函数构建全部派生 getter：只读 state + 注入 helper，无副作用。 */
export function buildFinancingDerivations(
  state: FinancingStoreState,
  helpers: FinancingDerivationsHelpers
): FinancingDerivations {
  const { entityAllowed, getToday } = helpers;

  function findRow(ledger: string, id: unknown): FinancingRow | undefined {
    return state.ledgers[ledger]?.rows.find(row => row.__id === String(id));
  }

  /** 表外业务合并视图：bills（银承/国内证/保函）+ lc（国际证）+ advance（押汇）。 */
  function otherRows(): FinancingRow[] {
    return ['bills', 'lc', 'advance'].flatMap(key => state.ledgers[key]?.rows || []).filter(entityAllowed);
  }

  function withinDays(value: unknown, days: number): boolean {
    const today = getToday();
    const date = new Date(String(value || ''));
    if (Number.isNaN(date.getTime())) return false;
    date.setHours(0, 0, 0, 0);
    return date >= today && date <= new Date(today.getTime() + days * DAY_MS);
  }

  function loanBalance(row: FinancingRow): number {
    return numberValue(row.balance == null ? row.amount : row.balance);
  }

  function getKpis(): FinancingKpis {
    const loans = (state.ledgers.loans?.rows || []).filter(entityAllowed);
    const credits = (state.ledgers.credit?.rows || []).filter(entityAllowed);
    const repayments = (state.ledgers.repayment?.rows || []).filter(entityAllowed);
    const others = otherRows();
    const bonds = (state.ledgers.bonds?.rows || []).filter(entityAllowed);
    // 融资余额 = 本币贷款 + 外币贷款 + 押汇（贷款类全量）
    const loanRows = [
      ...loans,
      ...(state.ledgers.forex?.rows || []).filter(entityAllowed),
      ...(state.ledgers.advance?.rows || []).filter(entityAllowed)
    ];
    const totalOutstanding = loanRows.reduce((sum, row) => sum + loanBalance(row), 0);
    const weightedCostRate = totalOutstanding
      ? loanRows.reduce((sum, row) => sum + loanBalance(row) * percent(row.rate), 0) / totalOutstanding
      : 0;
    const totalCredit = credits.reduce((sum, row) => sum + numberValue(row.creditLimit), 0);
    const today = getToday();
    const monthKey = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}`;
    const currentMonthDue = repayments
      .filter(row => dateKey(row.repaymentDate).startsWith(monthKey))
      .reduce((sum, row) => sum + (
        row.total != null
          ? numberValue(row.total)
          : numberValue(row.principal) + numberValue(row.interest)
      ), 0)
      + others
        .filter(row => dateKey(row.dueDate).startsWith(monthKey))
        .reduce((sum, row) => sum + numberValue(row.amount), 0)
      + bonds
        .filter(row => dateKey(row.dueDate).startsWith(monthKey))
        .reduce((sum, row) => sum + numberValue(row.payableInterest || row.balance || row.amount), 0);
    return { totalOutstanding, weightedCostRate, totalCredit, currentMonthDue };
  }

  function detailRow(row: FinancingRow, kind: 'principal' | 'interest' | 'other' | 'total'): string[] {
    const loan = findRow('loans', row.loanId || row.__id) || {};
    const amount = kind === 'principal'
      ? numberValue(row.principal)
      : kind === 'interest'
        ? numberValue(row.interest)
        : kind === 'other'
          ? numberValue(row.other || row.amount)
          : numberValue(row.total || row.principal || row.interest || row.amount);
    return [
      text(loan.unit || loan.entity, '--'),
      text(loan.bank || row.bank || row.creditor, '--'),
      text(row.type || row.category, '到期事项'),
      formatNumber(amount),
      text(row.repaymentDate || row.date || row.dueDate, '--')
    ];
  }

  function getAlerts(): FinancingAlerts {
    const repayments = (state.ledgers.repayment?.rows || []).filter(entityAllowed);
    const others = otherRows();
    const bonds = (state.ledgers.bonds?.rows || []).filter(entityAllowed);
    const today = getToday();
    const validRepayments = repayments.filter(row => /^\d{4}-\d{2}-\d{2}$/.test(dateKey(row.repaymentDate)));
    const upcoming = validRepayments.filter(row => new Date(String(row.repaymentDate)) >= today);
    const future = [...(upcoming.length ? upcoming : validRepayments)]
      .sort((left, right) => dateKey(left.repaymentDate).localeCompare(dateKey(right.repaymentDate)));
    const next = future[0];
    const principalRows = validRepayments.filter(row => withinDays(row.repaymentDate, 90) && numberValue(row.principal) > 0);
    const interestRows = validRepayments.filter(row => withinDays(row.repaymentDate, 30) && numberValue(row.interest) > 0);
    const otherDueRows: FinancingRow[] = [
      ...others.filter(row => withinDays(row.dueDate, 90)).map(row => ({ ...row, amount: numberValue(row.amount) })),
      ...bonds.filter(row => withinDays(row.dueDate, 90)).map(row => ({
        ...row,
        amount: numberValue(row.payableInterest || row.balance || row.amount),
        type: row.category || '债券兑付'
      }))
    ].sort((left, right) => dateKey(left.dueDate).localeCompare(dateKey(right.dueDate)));
    const principal = principalRows.reduce((sum, row) => sum + numberValue(row.principal), 0);
    const interest = interestRows.reduce((sum, row) => sum + numberValue(row.interest), 0);
    return {
      totals: { principal, interest, other: otherDueRows.length },
      nextDate: {
        title: '下一个到期日 · 明细',
        sub: next ? `${text(next.repaymentDate)} · ${text(next.bank, '--')}` : '暂无可识别到期事项',
        rows: next ? [detailRow(next, 'total')] : []
      },
      principal: {
        title: '到期本金 · 明细',
        sub: `未来 90 天内到期本金合计 ${formatNumber(principal)} 万元`,
        rows: principalRows.slice(0, 20).map(row => detailRow(row, 'principal'))
      },
      interest: {
        title: '到期利息 · 明细',
        sub: `未来 30 天内应付利息合计 ${formatNumber(interest)} 万元`,
        rows: interestRows.slice(0, 20).map(row => detailRow(row, 'interest'))
      },
      other: {
        title: '其他到期 · 明细',
        sub: `票据 / 信用证 / 其他兑付 · 共 ${otherDueRows.length} 笔`,
        rows: otherDueRows.slice(0, 20).map(row => detailRow(row, 'other'))
      }
    };
  }

  /* ---------- F-02 统计卡片（8 卡） ---------- */
  /** 生成相对当前月份偏移 offset 个月的 yyyy-MM 键。 */
  function monthKey(offset: number): string {
    const today = getToday();
    const date = new Date(today.getFullYear(), today.getMonth() + offset, 1);
    const pad = (item: number): string => String(item).padStart(2, '0');
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}`;
  }

  function cardDetail(title: string, sub: string, rows: string[][]): FinancingAlertDetail {
    return { title, sub, rows };
  }

  /** 贷款/债券/票据的融资余额合计（含信用证、国际证、国内证）。 */
  function totalFinancingBalance(): number {
    const loans = (state.ledgers.loans?.rows || []).filter(entityAllowed);
    const bonds = (state.ledgers.bonds?.rows || []).filter(entityAllowed);
    const others = otherRows();
    return loans.reduce((sum, row) => sum + loanBalance(row), 0)
      + bonds.reduce((sum, row) => sum + numberValue(row.balance || row.amount), 0)
      + others.reduce((sum, row) => sum + numberValue(row.amount || row.exposure), 0);
  }

  function getFinanceCards(): FinancingCard[] {
    const loans = (state.ledgers.loans?.rows || []).filter(entityAllowed);
    const others = otherRows();
    const repayments = (state.ledgers.repayment?.rows || []).filter(entityAllowed);
    const credits = (state.ledgers.credit?.rows || []).filter(entityAllowed);
    const thisMonth = monthKey(0);
    const nextMonth = monthKey(1);

    // 融资余额 = 贷款余额 + 债券余额 + 票据/信用证等
    const balance = totalFinancingBalance();
    // 可用余额 = 授信总额 - 融资余额
    const creditTotal = credits.reduce((sum, row) => sum + numberValue(row.creditLimit), 0);
    const available = Math.max(0, creditTotal - balance);

    // 本月 / 下月应付利息（来自还款计划中的利息行）
    const interestRows = (month: string): FinancingRow[] => repayments
      .filter(row => dateKey(row.repaymentDate).startsWith(month))
      .filter(row => numberValue(row.interest) > 0 || /利息|付息/.test(text(row.type)));
    const interestThisRows = interestRows(thisMonth);
    const interestNextRows = interestRows(nextMonth);
    const interestThis = interestThisRows.reduce((sum, row) => sum + numberValue(row.interest), 0);
    const interestNext = interestNextRows.reduce((sum, row) => sum + numberValue(row.interest), 0);

    // 本月 / 下月到期贷款（按下次还本日期，缺省退回实际到期日）
    const loanDueRows = (month: string): FinancingRow[] => loans
      .filter(row => {
        const nextKey = dateKey(row.nextPrincipalDate);
        const dueKey = dateKey(row.dueDate);
        const key = nextKey && nextKey !== '--' ? nextKey : dueKey;
        return key && key.startsWith(month);
      });
    const loanThisRows = loanDueRows(thisMonth);
    const loanNextRows = loanDueRows(nextMonth);
    const loanDueThis = loanThisRows.reduce((sum, row) => sum + loanBalance(row), 0);
    const loanDueNext = loanNextRows.reduce((sum, row) => sum + loanBalance(row), 0);

    // 本月 / 下月应付票据（票据/信用证到期）
    const billDueRows = (month: string): FinancingRow[] => others
      .filter(row => dateKey(row.dueDate).startsWith(month));
    const billThisRows = billDueRows(thisMonth);
    const billNextRows = billDueRows(nextMonth);
    const billDueThis = billThisRows.reduce((sum, row) => sum + numberValue(row.amount), 0);
    const billDueNext = billNextRows.reduce((sum, row) => sum + numberValue(row.amount), 0);

    // 明细行格式：[主体, 银行/机构, 类型, 金额(万), 到期日]
    const detailOf = (rows: FinancingRow[], kind: 'loan' | 'bill' | 'interest'): string[][] =>
      rows.slice(0, 30).map(row => ({
        loan: [
          text(row.unit || row.entity, '--'),
          text(row.bank, '--'),
          text(row.category, '贷款'),
          formatNumber(loanBalance(row)),
          text(row.dueDate, '--')
        ],
        bill: [
          text(row.unit || row.entity, '--'),
          text(row.creditor || row.bank, '--'),
          text(row.category, '票据/信用证'),
          formatNumber(numberValue(row.amount)),
          text(row.dueDate, '--')
        ],
        interest: [
          text(row.unit || row.entity || '--'),
          text(row.bank || row.creditor, '--'),
          text(row.type || '利息', '利息'),
          formatNumber(numberValue(row.interest)),
          text(row.repaymentDate, '--')
        ]
      }[kind]));

    /** 构建透视图分组：按维度聚合 + 分组内明细（下钻）。 */
    const buildPivot = (
      dimension: string,
      rows: FinancingRow[],
      getGroup: (row: FinancingRow) => string,
      getAmount: (row: FinancingRow) => number,
      toRow: (row: FinancingRow) => string[]
    ): FinancingCard['pivot'] => {
      const groups = new Map<string, { name: string; value: number; rows: string[][] }>();
      rows.forEach(row => {
        const name = text(getGroup(row), '--');
        const amount = getAmount(row);
        const group = groups.get(name) || { name, value: 0, rows: [] };
        group.value += amount;
        group.rows.push(toRow(row));
        groups.set(name, group);
      });
      const total = [...groups.values()].reduce((sum, group) => sum + group.value, 0);
      return {
        dimension,
        groups: [...groups.values()]
          .sort((left, right) => right.value - left.value)
          .map(group => ({
            ...group,
            percent: total ? Number(((group.value / total) * 100).toFixed(1)) : 0
          }))
      };
    };

    return [
      {
        key: 'balance',
        title: '融资余额（总欠款金额）',
        value: balance,
        unit: '万元',
        tip: '所有融资的当前余额总和（含未偿付的信用证、国际证、国内证等）',
        detail: cardDetail(
          '融资余额 · 明细',
          `当前融资余额合计 ${formatNumber(balance)} 万元，点击穿透到各子公司/板块明细`,
          detailOf([...loans, ...others], 'loan')
        ),
        pivot: buildPivot(
          '按业务单位',
          [...loans, ...others],
          row => text(row.unit || row.entity, '--'),
          row => loanBalance(row),
          row => ({
            loan: [
              text(row.unit || row.entity, '--'),
              text(row.bank, '--'),
              text(row.category, '贷款'),
              formatNumber(loanBalance(row)),
              text(row.dueDate, '--')
            ],
            bill: [
              text(row.unit || row.entity, '--'),
              text(row.creditor || row.bank, '--'),
              text(row.category, '票据/信用证'),
              formatNumber(numberValue(row.amount)),
              text(row.dueDate, '--')
            ]
          }[/票据|信用证|承兑/.test(text(row.category)) ? 'bill' : 'loan'])
        )
      },
      {
        key: 'interestMonth',
        title: '本月应付利息总额',
        value: interestThis,
        unit: '万元',
        hint: '如已支付请忽略',
        detail: cardDetail('本月应付利息 · 明细', `本月应付利息合计 ${formatNumber(interestThis)} 万元`, detailOf(interestThisRows, 'interest')),
        pivot: buildPivot(
          '按业务单位',
          interestThisRows,
          row => text(row.unit || row.entity, '--'),
          row => numberValue(row.interest),
          row => [
            text(row.unit || row.entity, '--'),
            text(row.bank || row.creditor, '--'),
            text(row.type || '利息', '利息'),
            formatNumber(numberValue(row.interest)),
            text(row.repaymentDate, '--')
          ]
        )
      },
      {
        key: 'loanDueMonth',
        title: '本月到期贷款明细',
        value: loanDueThis,
        unit: '万元',
        hint: '如已兑付请忽略',
        detail: cardDetail('本月到期贷款 · 明细', `本月到期贷款合计 ${formatNumber(loanDueThis)} 万元`, detailOf(loanThisRows, 'loan')),
        pivot: buildPivot(
          '按业务单位',
          loanThisRows,
          row => text(row.unit || row.entity, '--'),
          row => loanBalance(row),
          row => [
            text(row.unit || row.entity, '--'),
            text(row.bank, '--'),
            text(row.category, '贷款'),
            formatNumber(loanBalance(row)),
            text(row.dueDate, '--')
          ]
        )
      },
      {
        key: 'billDueMonth',
        title: '本月应付票证明细',
        value: billDueThis,
        unit: '万元',
        hint: '如已兑付请忽略',
        detail: cardDetail('本月应付票据 · 明细', `本月到期票据合计 ${formatNumber(billDueThis)} 万元`, detailOf(billThisRows, 'bill')),
        pivot: buildPivot(
          '按票据类型',
          billThisRows,
          row => text(row.category, '票据/信用证'),
          row => numberValue(row.amount),
          row => [
            text(row.unit || row.entity, '--'),
            text(row.creditor || row.bank, '--'),
            text(row.category, '票据/信用证'),
            formatNumber(numberValue(row.amount)),
            text(row.dueDate, '--')
          ]
        )
      },
      {
        key: 'available',
        title: '可用余额',
        value: available,
        unit: '万元',
        tip: '授信总额 - 融资余额',
        detail: cardDetail('可用余额 · 明细', `授信总额 ${formatNumber(creditTotal)} 万元 - 融资余额 ${formatNumber(balance)} 万元`, [
          ['授信总额', '--', '--', formatNumber(creditTotal), '--'],
          ['融资余额', '--', '--', formatNumber(balance), '--'],
          ['可用余额', '--', '--', formatNumber(available), '--']
        ])
      },
      {
        key: 'interestNext',
        title: '下个月应付利息总额',
        value: interestNext,
        unit: '万元',
        hint: '如已支付请忽略',
        detail: cardDetail('下月应付利息 · 明细', `下月应付利息合计 ${formatNumber(interestNext)} 万元`, detailOf(interestNextRows, 'interest')),
        pivot: buildPivot(
          '按业务单位',
          interestNextRows,
          row => text(row.unit || row.entity, '--'),
          row => numberValue(row.interest),
          row => [
            text(row.unit || row.entity, '--'),
            text(row.bank || row.creditor, '--'),
            text(row.type || '利息', '利息'),
            formatNumber(numberValue(row.interest)),
            text(row.repaymentDate, '--')
          ]
        )
      },
      {
        key: 'loanDueNext',
        title: '下月到期贷款明细',
        value: loanDueNext,
        unit: '万元',
        hint: '如已兑付请忽略',
        detail: cardDetail('下月到期贷款 · 明细', `下月到期贷款合计 ${formatNumber(loanDueNext)} 万元`, detailOf(loanNextRows, 'loan')),
        pivot: buildPivot(
          '按业务单位',
          loanNextRows,
          row => text(row.unit || row.entity, '--'),
          row => loanBalance(row),
          row => [
            text(row.unit || row.entity, '--'),
            text(row.bank, '--'),
            text(row.category, '贷款'),
            formatNumber(loanBalance(row)),
            text(row.dueDate, '--')
          ]
        )
      },
      {
        key: 'billDueNext',
        title: '下月到期票证明细',
        value: billDueNext,
        unit: '万元',
        hint: '如已兑付请忽略',
        detail: cardDetail('下月到期票据 · 明细', `下月到期票据合计 ${formatNumber(billDueNext)} 万元`, detailOf(billNextRows, 'bill')),
        pivot: buildPivot(
          '按票据类型',
          billNextRows,
          row => text(row.category, '票据/信用证'),
          row => numberValue(row.amount),
          row => [
            text(row.unit || row.entity, '--'),
            text(row.creditor || row.bank, '--'),
            text(row.category, '票据/信用证'),
            formatNumber(numberValue(row.amount)),
            text(row.dueDate, '--')
          ]
        )
      }
    ];
  }

  /* ---------- F-07 未来半年融资到期分布 ---------- */
  /** 产品类型归一化：映射到修改意见的展示口径（本币/外币）。 */
  function normalizeProductType(category: string, ccy: string): string {
    const value = text(category);
    const isLocal = ccy === '人民币' || ccy === 'CNY' || ccy === 'RMB';
    if (/流动|流贷|短贷|经营贷/i.test(value)) return '流动贷款';
    if (/项目|项目贷|基建/i.test(value)) return '项目贷款';
    if (/承兑|银承|商票|承兑汇票/i.test(value)) return '银行承兑汇票';
    if (/国内证|国内信用证/i.test(value)) return '国内证';
    if (/保函|融资性保函|履约保函/i.test(value)) return '融资性保函';
    if (/国际证|国际信用证|远期证/i.test(value)) return '国际证';
    if (/押汇|出口押汇|进口押汇/i.test(value)) return '押汇';
    if (/外币贷款|外汇贷款/i.test(value)) return '外币贷款';
    if (/票据|商承|财司票/i.test(value)) return '银行承兑汇票';
    if (/债券/i.test(value)) return '债券';
    if (/信用证|信用证项下/i.test(value)) return isLocal ? '国内证' : '国际证';
    return isLocal ? '流动贷款' : '外币贷款';
  }

  function isLocalCcy(ccy: unknown): boolean {
    const value = text(ccy);
    return value === '人民币' || value === 'CNY' || value === 'RMB' || value === '';
  }

  function getMaturityDistribution(): FinancingMaturityDistribution {
    const today = getToday();
    const months: FinancingMaturityPoint[] = [];
    for (let offset = 1; offset <= 6; offset += 1) {
      const date = new Date(today.getFullYear(), today.getMonth() + offset, 1);
      const pad = (item: number): string => String(item).padStart(2, '0');
      months.push({
        month: `${date.getFullYear()}-${pad(date.getMonth() + 1)}`,
        label: `${date.getMonth() + 1}月`,
        local: 0,
        foreign: 0,
        localByType: {},
        foreignByType: {}
      });
    }
    const localTypes = new Set<string>();
    const foreignTypes = new Set<string>();

    const addDue = (row: FinancingRow, monthKey: string, amount: number): void => {
      const point = months.find(item => item.month === monthKey);
      if (!point || amount <= 0) return;
      const ccy = text(row.ccy);
      const type = normalizeProductType(text(row.category), ccy);
      if (isLocalCcy(ccy)) {
        point.local += amount;
        point.localByType[type] = (point.localByType[type] || 0) + amount;
        localTypes.add(type);
      } else {
        point.foreign += amount;
        point.foreignByType[type] = (point.foreignByType[type] || 0) + amount;
        foreignTypes.add(type);
      }
    };

    // 贷款类到期口径：优先看「下次还本日期」（近期应还），缺失时退回实际到期日。
    const addLoanLike = (rows: FinancingRow[]): void => {
      rows.filter(entityAllowed).forEach(row => {
        const nextKey = dateKey(row.nextPrincipalDate);
        const dueKey = dateKey(row.dueDate);
        const key = (nextKey && nextKey !== '--' ? nextKey : dueKey);
        if (!key || key === '--') return;
        addDue(row, key.slice(0, 7), loanBalance(row));
      });
    };
    // 本币贷款
    addLoanLike((state.ledgers.loans?.rows || []));
    // 外币贷款（modelRows 已把外币贷款从 loans 拆分到 forex 台账）：与 loans 同一口径纳入外币到期聚合，
    // 否则外币贷款到期分布恒为 0（与 getKpis 遍历 forex 的口径一致）。
    addLoanLike((state.ledgers.forex?.rows || []));
    (state.ledgers.bonds?.rows || []).filter(entityAllowed).forEach(row => {
      const key = dateKey(row.dueDate);
      if (!key || key === '--') return;
      addDue(row, key.slice(0, 7), numberValue(row.balance || row.amount));
    });
    otherRows().forEach(row => {
      const key = dateKey(row.dueDate);
      if (!key || key === '--') return;
      addDue(row, key.slice(0, 7), numberValue(row.amount));
    });

    return {
      points: months,
      localTypes: [...localTypes],
      foreignTypes: [...foreignTypes]
    };
  }

  /* ---------- F-03 产品分类台账（本币/外币上下双区） ---------- */

  /** 行分类兜底：优先行内 category，缺失时从来源快照读取原始分类（financingType/bizType/instrumentType/category），
   *  确保外币贷款/押汇/国际证不会因台账行分类丢失而落入错误分组。 */
  function rowCategory(row: FinancingRow): string {
    const direct = text(row.category);
    if (direct) return direct;
    const source = (row.sourceRecord || {}) as Record<string, unknown>;
    return text(source.financingType || source.bizType || source.instrumentType || source.category || '');
  }

  function buildProductLedger(ccy: 'local' | 'foreign'): FinancingProductLedger {
    const byType = new Map<string, FinancingRow[]>();
    const addRow = (row: FinancingRow): void => {
      const rowCcy = text(row.ccy);
      const local = isLocalCcy(rowCcy);
      if ((ccy === 'local' && !local) || (ccy === 'foreign' && local)) return;
      const type = normalizeProductType(rowCategory(row), rowCcy);
      const list = byType.get(type) || [];
      list.push(row);
      byType.set(type, list);
    };

    (state.ledgers.loans?.rows || []).filter(entityAllowed).forEach(addRow);
    (state.ledgers.forex?.rows || []).filter(entityAllowed).forEach(addRow);
    (state.ledgers.bonds?.rows || []).filter(entityAllowed).forEach(addRow);
    otherRows().forEach(addRow);

    // 按修改意见的产品顺序排列：本币 流动贷款/项目贷款/银承/国内证/保函，外币 外币贷款/押汇/国际证
    const localOrder = ['流动贷款', '项目贷款', '银行承兑汇票', '国内证', '融资性保函'];
    const foreignOrder = ['外币贷款', '押汇', '国际证'];
    const order = ccy === 'local' ? localOrder : foreignOrder;
    const types = order
      .filter(type => byType.has(type))
      .map(type => {
        const rows = byType.get(type) || [];
        const total = rows.reduce((sum, row) => sum + (
          numberValue(row.balance != null ? row.balance : row.amount)
        ), 0);
        return { type, rows, total };
      });

    return {
      ccy,
      label: ccy === 'local' ? '本币明细' : '外币明细',
      visible: types.length > 0,
      types
    };
  }

  function getFinancingProducts(): FinancingProductsResult {
    return {
      local: buildProductLedger('local'),
      foreign: buildProductLedger('foreign')
    };
  }

  function validInstitution(value: unknown): boolean {
    const institution = text(value);
    return Boolean(institution) && !['--', '未识别银行', '未识别机构', '未提供'].includes(institution);
  }

  function hasMeaningfulCreditRow(row: FinancingRow): boolean {
    const hasDate = [row.creditStart, row.creditEnd].some(value => {
      const date = text(value);
      return Boolean(date) && !['--', '未提供'].includes(date);
    });
    const hasAmount = [row.creditLimit, row.creditUsed, row.creditRemain]
      .some(value => numberValue(value) !== 0);
    return validInstitution(row.creditBank) || hasDate || hasAmount;
  }

  function getBankBalanceDistribution(): FinancingBankBalance[] {
    const result = new Map<string, number>();
    (state.ledgers.loans?.rows || []).filter(entityAllowed).forEach(row => {
      const bank = text(row.bank, '--');
      if (bank === '--') return;
      result.set(bank, (result.get(bank) || 0) + loanBalance(row));
    });
    (state.ledgers.forex?.rows || []).filter(entityAllowed).forEach(row => {
      const bank = text(row.bank, '--');
      if (bank === '--') return;
      result.set(bank, (result.get(bank) || 0) + loanBalance(row));
    });
    otherRows().forEach(row => {
      const bank = text(row.creditor || row.bank, '--');
      if (bank === '--') return;
      result.set(bank, (result.get(bank) || 0) + numberValue(row.amount));
    });
    return [...result.entries()]
      .map(([bank, balance]) => ({ bank, balance }))
      .sort((left, right) => right.balance - left.balance);
  }

  function getBankExposure(): FinancingBankExposure[] {
    const credits = (state.ledgers.credit?.rows || [])
      .filter(entityAllowed)
      .filter(row => hasMeaningfulCreditRow(row) && validInstitution(row.creditBank));
    const result = new Map<string, FinancingBankExposure>();
    credits.forEach(row => {
      const bank = text(row.creditBank);
      const used = numberValue(row.creditUsed);
      const limit = numberValue(row.creditLimit);
      const remain = row.creditRemain != null && row.creditRemain !== ''
        ? numberValue(row.creditRemain)
        : Math.max(0, limit - used);
      result.set(bank, { bank, used, remain, limit });
    });
    return [...result.values()].sort((left, right) => (
      right.used + right.remain - left.used - left.remain
    ));
  }

  function getEntityDistribution(): FinancingEntityDistribution[] {
    const result = new Map<string, number>();
    (state.ledgers.loans?.rows || []).filter(entityAllowed).forEach(row => {
      const entity = text(row.unit, '--');
      result.set(entity, (result.get(entity) || 0) + loanBalance(row));
    });
    (state.ledgers.bonds?.rows || []).filter(entityAllowed).forEach(row => {
      const entity = text(row.issuer, '--');
      result.set(entity, (result.get(entity) || 0) + numberValue(row.balance || row.amount));
    });
    return [...result.entries()]
      .map(([entity, amount]) => ({ entity, amount }))
      .sort((left, right) => right.amount - left.amount);
  }

  function getCreditDistribution(): FinancingEntityDistribution[] {
    // 授信分布（8.2 圆环图口径）：按借款主体聚合授信总额；主体缺失/空白时
    // 回退机构名（creditBank），不再显示「集团总部」兜底。
    const result = new Map<string, number>();
    (state.ledgers.credit?.rows || [])
      .filter(entityAllowed)
      .filter(row => hasMeaningfulCreditRow(row) && validInstitution(row.creditBank))
      .forEach(row => {
        const entity = text(row.creditEntity) || text(row.creditBank, '--');
        result.set(entity, (result.get(entity) || 0) + numberValue(row.creditLimit));
      });
    return [...result.entries()]
      .map(([entity, amount]) => ({ entity, amount }))
      .sort((left, right) => right.amount - left.amount);
  }

  /* ---------- 利息成本测算（接入分段计息引擎，与 InterestCalculatorPanel 同口径） ---------- */

  /** 从结息日文本（如「每月21日」「按季付息」）提取每月结息日，缺省 21 日。 */
  function settleDayOf(value: unknown, fallback = 21): number {
    const matched = String(value ?? '').match(/(\d{1,2})\s*日/);
    const day = matched ? Number(matched[1]) : Number.NaN;
    return Number.isInteger(day) && day >= 1 && day <= 31 ? day : fallback;
  }

  /** 自起息日所在月起逐月生成结息日（首个早于起息日的跳过），与 InterestCalculatorPanel 的规则一致。 */
  function interestDatesFor(start: string, dayOfMonth: number, count: number): string[] {
    const parts = String(start).split('-').map(Number);
    if (parts.length < 3 || parts.some(Number.isNaN)) return [];
    const [year, month] = parts;
    const dates: string[] = [];
    for (let offset = 0; offset < count; offset += 1) {
      const target = new Date(year, month - 1 + offset, dayOfMonth);
      if (offset === 0 && target < new Date(year, month - 1, parts[2])) continue;
      dates.push(`${target.getFullYear()}/${target.getMonth() + 1}/${target.getDate()}`);
    }
    return dates;
  }

  /** 把某笔贷款与关联的还款计划装配成分段计息输入；字段缺失时返回 null（该笔不参与测算）。 */
  function buildLoanInterestInput(
    loan: FinancingRow,
    repayments: FinancingRow[],
    settleCount: number
  ): InterestCalculationInput | null {
    const start = dateKey(loan.startDate);
    const rate = percent(loan.rate);
    const balance = loanBalance(loan);
    if (!start || start === '--' || rate <= 0 || balance <= 0) return null;
    const basis = /365/.test(text(loan.accrualBasis)) ? 365 : 360;
    const method = /算头又算尾|含起止两端/.test(text(loan.interestCalc))
      ? 'include-both-ends'
      : 'exclude-end';
    const interestDates = interestDatesFor(start, settleDayOf(loan.settleDay), settleCount);
    if (!interestDates.length) return null;
    // 关联还款计划：按业务单号/合同号/__id 匹配；缺失时退回贷款行下次还本。
    const loanKeys = new Set(
      [loan.__id, loan.contractNo, loan.sourceRecord?.financingBusinessNo, loan.sourceRecord?.contractNo]
        .map(value => text(value))
        .filter(Boolean)
    );
    const principalPayments: InterestPrincipalPayment[] = [];
    repayments.forEach(row => {
      const key = text(row.loanId || row.contractNo || row.sourceRecord?.financingBusinessNo);
      if (!key || !loanKeys.has(key)) return;
      const date = dateKey(row.repaymentDate);
      const principal = numberValue(row.principal);
      if (date && date !== '--' && principal > 0) {
        principalPayments.push({ date: date.replace(/-/g, '/'), amount: principal });
      }
    });
    if (!principalPayments.length) {
      const nextDate = dateKey(loan.nextPrincipalDate);
      const nextPrincipal = numberValue(loan.nextPrincipal);
      if (nextDate && nextDate !== '--' && nextPrincipal > 0) {
        principalPayments.push({ date: nextDate.replace(/-/g, '/'), amount: nextPrincipal });
      }
    }
    principalPayments.sort((left, right) => left.date.localeCompare(right.date));
    return {
      startDate: start.replace(/-/g, '/'),
      amount: balance,
      initialRate: rate / 100,
      rateAdjustments: [],
      interestDates,
      principalPayments,
      basis,
      method
    };
  }

  /** 每笔贷款用分段引擎测算未来各期付息事件，按银行聚合生成利息成本分布（取代旧的余额×利率÷12 估算）。 */
  function getInterest(period = 'month'): FinancingInterestData {
    const periodMonths = ({ month: 1, quarter: 3, half: 6, year: 12 } as Record<string, number>)[period] || 1;
    const count = ({ month: 6, quarter: 4, half: 3, year: 3 } as Record<string, number>)[period] || 6;
    const labels = ({
      month: ['本月', '+1月', '+2月', '+3月', '+4月', '+5月'],
      quarter: ['本季', '+1季', '+2季', '+3季'],
      half: ['上半年', '下半年', '+1年上半年'],
      year: ['本年', '+1年', '+2年']
    } as Record<string, string[]>)[period] || [];
    const today = getToday();
    const baseYear = today.getFullYear();
    const baseMonth = today.getMonth();
    const monthsAhead = count * periodMonths;
    const repayments = (state.ledgers.repayment?.rows || []).filter(entityAllowed);
    const loans = (state.ledgers.loans?.rows || [])
      .filter(entityAllowed)
      .filter(row => validInstitution(row.bank) && loanBalance(row) !== 0);
    // 银行 -> 各期利息合计（期数为 count）
    const bankValues: Record<string, number[]> = {};
    loans.forEach(row => {
      const bank = text(row.bank);
      const input = buildLoanInterestInput(row, repayments, monthsAhead + 2);
      if (!input) return;
      const result = calculateInterest(input);
      // 逐月利息 → 按相对本月的月份偏移聚合成期
      const monthly = Array<number>(monthsAhead).fill(0);
      result.events.forEach(event => {
        if (event.type !== 'interest' || event.interest <= 0) return;
        const matched = String(event.date).match(/^(\d{4})\/(\d{1,2})\//);
        if (!matched) return;
        const year = Number(matched[1]);
        const month = Number(matched[2]) - 1;
        const index = (year - baseYear) * 12 + (month - baseMonth);
        if (index >= 0 && index < monthsAhead) monthly[index] += event.interest;
      });
      const periodValues = Array<number>(count).fill(0);
      monthly.forEach((value, index) => {
        periodValues[Math.floor(index / periodMonths)] += value;
      });
      const target = bankValues[bank] || Array<number>(count).fill(0);
      periodValues.forEach((value, index) => { target[index] += value; });
      bankValues[bank] = target;
    });
    const banks = Object.fromEntries(
      Object.entries(bankValues)
        .sort((left, right) => {
          const leftSum = left[1].reduce((sum, value) => sum + value, 0);
          const rightSum = right[1].reduce((sum, value) => sum + value, 0);
          return rightSum - leftSum;
        })
        .map(([bank, values]) => [bank, values.map(value => Number(value.toFixed(2)))])
    );
    const total = Array<number>(count).fill(0);
    Object.values(banks).forEach(values => {
      values.forEach((value, index) => { total[index] += value; });
    });
    return {
      x: labels.slice(0, count),
      total: total.map(value => Number(value.toFixed(2))),
      banks
    };
  }

  function getCreditSummary(): FinancingCreditSummary {
    const rows = (state.ledgers.credit?.rows || [])
      .filter(entityAllowed)
      .filter(hasMeaningfulCreditRow);
    const total = rows.reduce((sum, row) => sum + numberValue(row.creditLimit), 0);
    const used = rows.reduce((sum, row) => sum + numberValue(row.creditUsed), 0);
    const remain = rows.reduce((sum, row) => sum + (
      row.creditRemain == null
        ? Math.max(0, numberValue(row.creditLimit) - numberValue(row.creditUsed))
        : numberValue(row.creditRemain)
    ), 0);
    return { count: rows.length, total, used, remain, rows };
  }

  return {
    getKpis,
    getAlerts,
    getFinanceCards,
    getMaturityDistribution,
    getFinancingProducts,
    getCreditSummary,
    getInterest,
    getBankExposure,
    getBankBalanceDistribution,
    getEntityDistribution,
    getCreditDistribution
  };
}
