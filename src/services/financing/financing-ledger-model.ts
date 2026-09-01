// 融资台账行模型装配：从 financing-store 迁出的 modelRows。
//
// 职责：把领域模型（FinancingDomainModel）装配成各台账（loans/forex/bills/lc/advance/
// credit/repayment/bonds）的展示行，纯函数、无状态、无副作用。
// 与 financing-ledger-template.ts 对齐：template 定义列模版（7-sheet 列与核心字段视图），
// 本模块定义行装配（领域模型 → 行对象），两者共同构成台账的「列 + 行」建模。

import { amountWan, clone, dateKey, isLocalCcyValue, numberValue, percent, text } from './financing-derivations';
import type {
  FinancingDomainModel,
  FinancingInstrumentModelRow,
  FinancingLedgerConfig,
  FinancingLoanModelRow,
  FinancingModelSource,
  FinancingRow
} from '../../types/financing';

/** 领域模型 → 各台账行（含 5 大类台账 + 授信 + 还款计划 + 债券）。 */
export function modelRows(
  model: FinancingDomainModel | null,
  tabs: Record<string, FinancingLedgerConfig>
): Record<string, FinancingRow[]> {
  const result: Record<string, FinancingRow[]> = Object.fromEntries(
    Object.keys(tabs).map(key => [key, []])
  );
  if (!model) return result;

  const ledgerItems = model.ledger || [];
  const instrumentItems = model.instruments || [];

  const typeOf = (source: Record<string, unknown>, fallback = ''): string =>
    text(source.financingType || source.instrumentType || source.category || fallback);
  const isAdvanceItem = (source: Record<string, unknown>): boolean => /押汇/.test(typeOf(source));

  /* ---------- 贷款类：loans 本币贷款 / forex 外币贷款 / advance 押汇 ---------- */
  const toLoanRow = (item: FinancingLoanModelRow, index: number): FinancingRow => {
    const source = item.source || {};
    return {
      __id: text(item.id, `loan-${index + 1}`),
      seq: String(index + 1).padStart(2, '0'),
      entity: text(item.entity || source.finEntity, '--'),
      unit: text(item.entity || source.finEntity, '--'),
      division: text(source.division || source.businessUnit, '--'),
      bank: text(item.bank || source.loanBank, '--'),
      bankNo: text(source.bankNo || source.institutionNo, '--'),
      account: text(source.financingAccount || source.account, '--'),
      repayCcy: text(source.repayCurrency || source.repayCcy, '--'),
      repayAccount: text(source.repayAccount, '--'),
      contractNo: text(source.contractNo || source.financingBusinessNo || item.id, '--'),
      contractName: text(source.contractName, '--'),
      contractAmount: item.originalAmount ?? amountWan(source.contractAmount || source.loanAmount),
      contractSignDate: dateKey(source.contractSignDate) || '--',
      amount: item.originalAmount ?? amountWan(source.loanAmount),
      ccy: item.ccy === 'CNY' ? '人民币' : text(item.ccy || source.currency, '人民币'),
      financingFee: amountWan(source.financingFee || source.fee),
      purpose: text(source.purpose, '--'),
      allInCost: percent(source.allInCost),
      startDate: item.start || dateKey(source.startDate) || '--',
      dueDate: item.maturity || dateKey(source.maturityDate) || '--',
      repaySource: text(source.repaySource, '--'),
      guarantee: text(item.guarantee || source.guaranteeType, '--'),
      floatBenchmark: text(source.floatBenchmark || source.interestRateType, '--'),
      lprDate: dateKey(source.lprDate || source.lprEffectiveDate) || '--',
      lprRate: percent(source.lprRate),
      liborDate: dateKey(source.liborDate) || '--',
      liborRate: percent(source.liborRate),
      floatSpread: numberValue(source.floatSpread),
      floatUnit: text(source.floatUnit, '--'),
      rate: item.rate ?? percent(source.interestRate),
      floatMode: text(source.floatMode, '--'),
      segmentRateStrategy: text(source.segmentRateStrategy, '--'),
      rateAdjustDay: text(source.rateAdjustDay, '--'),
      paidPrincipal: amountWan(source.paidPrincipal),
      paidInterest: amountWan(source.paidInterest),
      balance: item.amount ?? amountWan(source.outstandingBalance || source.loanAmount),
      nextPrincipalDate: item.next || dateKey(source.nextRepayDate || source.maturityDate) || '--',
      nextPrincipal: amountWan(source.nextPrincipalAmount || source.nextPrincipal),
      nextInterestDate: dateKey(source.nextInterestDate) || '--',
      nextInterest: amountWan(source.nextInterestAmount || source.nextInterest),
      overdueDays: numberValue(source.overdueDays),
      overdueRate: percent(source.overdueRate),
      overdueInterest: amountWan(source.overdueInterest),
      repayMode: text(source.repayMode || source.repaymentMethod, '一次性还款'),
      interestMode: text(source.interestMode || source.interestPaymentMethod, '按季付息'),
      settleDay: text(source.settleDay, '每月21日'),
      accrualBasis: text(source.accrualBasis, 'ACT/360'),
      interestCalc: text(source.interestCalc, '算头不算尾'),
      multiDraw: text(source.multiDraw, '--'),
      status: text(item.status || source.financingStatus, ''),
      category: text(source.financingType || source.category, '流动资金贷款'),
      sourceRecord: clone(source)
    };
  };

  result.loans = ledgerItems
    .filter(item => !isAdvanceItem(item.source || {}) && isLocalCcyValue(item.ccy ?? item.source?.currency))
    .map((item, index) => toLoanRow(item, index));
  result.forex = ledgerItems
    .filter(item => !isAdvanceItem(item.source || {}) && !isLocalCcyValue(item.ccy ?? item.source?.currency))
    .map((item, index) => toLoanRow(item, index));

  /* ---------- 表外业务：bills 银承/国内证/保函 / lc 国际证 / advance 押汇 ---------- */
  const toBillRow = (item: FinancingInstrumentModelRow, index: number): FinancingRow => {
    const source = item.source || {};
    const amount = item.amount ?? amountWan(source.businessAmount);
    const margin = amountWan(source.depositBalance || source.marginAmount || source.margin);
    const exposure = amountWan(source.exposureAmount ?? source.exposure);
    // 业务总金额 = 融资金额（敞口）+ 保证金；缺省按两值推算，避免与保证金重复相加
    const total = amountWan(source.businessAmount ?? source.totalAmount)
      || exposure + margin;
    return {
      __id: text(item.id, `bill-${index + 1}`),
      seq: String(index + 1).padStart(2, '0'),
      entity: text(source.finEntity || source.unit, '--'),
      unit: text(source.finEntity || source.unit, '--'),
      bank: text(source.creditor || source.creditorName || source.bank, '--'),
      bankNo: text(source.bankNo, '--'),
      ccy: item.currency === 'CNY' ? '人民币' : text(item.currency || source.currency, '人民币'),
      totalAmount: total,
      financeAmount: exposure || Math.max(0, total - margin),
      margin,
      startDate: dateKey(source.startDate) || '--',
      dueDate: item.date || dateKey(source.maturityDate) || '--',
      fundCcy: text(source.fundCcy, '--'),
      fundAccount: text(source.fundAccount, '--'),
      marginCcy: text(source.marginCcy, '--'),
      marginAccount: text(source.marginAccount, '--'),
      instrumentNo: text(source.instrumentNo || item.id, '--'),
      contractNo: text(source.contractNo || source.businessContractNo, '--'),
      contractSignDate: dateKey(source.contractSignDate) || '--',
      fee: amountWan(source.fee || source.handlingFee),
      allInCost: percent(source.allInCost),
      payee: text(source.payee, '--'),
      payeeAccount: text(source.payeeAccount, '--'),
      bizDate: dateKey(source.bizDate || source.date) || '--',
      accountingSubject: text(source.accountingSubject, '--'),
      penaltyMethod: text(source.penaltyMethod, '--'),
      spread: percent(source.spread),
      dayCountBasis: text(source.dayCountBasis, '--'),
      contractRate: percent(source.contractRate || source.interestRate),
      multiDraw: text(source.multiDraw, '--'),
      category: text(item.type || source.instrumentType, '票据/信用证'),
      amount,
      exposure,
      status: text(source.businessStatus || source.instrumentStatus || source.financingStatus, ''),
      sourceRecord: clone(source)
    };
  };

  /** 押汇行的宽输入接口：兼容贷款行（含 entity/rate/start/maturity）与票证行（含 currency）。 */
  interface AdvanceSourceItem {
    id?: string | number;
    entity?: string | number;
    currency?: string | number;
    rate?: number;
    amount?: number;
    start?: string;
    maturity?: string;
    source?: FinancingModelSource;
  }

  const toAdvanceRow = (item: AdvanceSourceItem, index: number): FinancingRow => {
    const source = item.source || {};
    const amount = item.amount ?? amountWan(source.businessAmount ?? source.advanceAmount ?? source.loanAmount);
    return {
      __id: text(item.id, `advance-${index + 1}`),
      seq: String(index + 1).padStart(2, '0'),
      entity: text(item.entity || source.finEntity || source.unit, '--'),
      unit: text(item.entity || source.finEntity || source.unit, '--'),
      division: text(source.division, '--'),
      advanceNo: text(source.advanceNo || source.instrumentNo || source.contractNo || item.id, '--'),
      bizType: text(source.bizType || source.advanceType || typeOf(source, '进口押汇'), '进口押汇'),
      advanceContractNo: text(source.advanceContractNo || source.contractNo, '--'),
      relatedTradeInfo: text(source.relatedTradeInfo, '--'),
      amount,
      ccy: item.currency === 'CNY' ? '人民币' : text(item.currency || source.currency, 'USD'),
      rateType: text(source.rateType, '--'),
      rate: item.rate ?? percent(source.interestRate ?? source.advanceRate),
      allInCost: amountWan(source.allInCost ?? source.totalCost),
      startDate: item.start || dateKey(source.startDate) || '--',
      dueDate: item.maturity || dateKey(source.maturityDate) || '--',
      tenor: text(source.tenor, '--'),
      counterparty: text(source.counterparty, '--'),
      guarantee: text(source.guaranteeType, '--'),
      margin: amountWan(source.depositBalance ?? source.marginAmount),
      collateralInfo: text(source.collateralInfo, '--'),
      recourse: text(source.recourse, '--'),
      paidPrincipal: amountWan(source.paidPrincipal),
      balance: item.amount ?? amountWan(source.outstandingBalance ?? source.remainingBalance ?? source.loanAmount),
      prepaidInterest: amountWan(source.prepaidInterest),
      payableInterest: amountWan(source.payableInterest),
      paidInterest: amountWan(source.paidInterest),
      actualRepayDate: dateKey(source.actualRepayDate) || '--',
      overdueDays: numberValue(source.overdueDays),
      overdueRate: percent(source.overdueRate),
      overdueInterest: amountWan(source.overdueInterest),
      repayMode: text(source.repayMode || source.repaymentMethod, '--'),
      accrualBasis: text(source.accrualBasis, '--'),
      status: text(source.advanceStatus || source.businessStatus || source.financingStatus, ''),
      remark: text(source.remark, '--'),
      liborDate: dateKey(source.liborDate) || '--',
      liborRate: percent(source.liborRate),
      floatSpread: numberValue(source.floatSpread),
      floatUnit: text(source.floatUnit, '--'),
      category: typeOf(source, '进口押汇'),
      sourceRecord: clone(source)
    };
  };

  result.advance = [
    ...ledgerItems.filter(item => isAdvanceItem(item.source || {})).map((item, index) => toAdvanceRow(item, index)),
    ...instrumentItems.filter(item => isAdvanceItem(item.source || {})).map((item, index) => toAdvanceRow(item, index + ledgerItems.length))
  ];

  const nonAdvanceInstruments = instrumentItems.filter(item => !isAdvanceItem(item.source || {}));
  result.bills = nonAdvanceInstruments
    .filter(item => isLocalCcyValue(item.currency ?? item.source?.currency))
    .map((item, index) => toBillRow(item, index));
  result.lc = nonAdvanceInstruments
    .filter(item => !isLocalCcyValue(item.currency ?? item.source?.currency))
    .map((item, index) => toBillRow(item, index));

  /* ---------- 综合授信额度（18 字段模版） ---------- */
  if (model.credits?.length) {
    result.credit = model.credits.map((item, index) => {
      const source = item.source || {};
      return {
        __id: text(item.id, `credit-${index + 1}`),
        creditMode: text(source.creditMode || source.mode, '集团授信'),
        // 借款主体缺失时置空字符串（授信分布按主体聚合时回退机构名，不用业务主体伪装）。
        creditEntity: text(source.finEntity || source.creditEntity),
        creditBank: text(item.bank || source.creditBank, '--'),
        bankNo: text(source.bankNo, '--'),
        creditStart: item.start || dateKey(source.creditStart) || '--',
        creditEnd: item.end || dateKey(source.creditEnd) || '--',
        revolving: text(source.revolving || source.revolvingFlag, '--'),
        creditLimit: item.limit,
        ccy: item.currency === 'CNY' ? 'CNY' : text(item.currency, 'CNY'),
        creditContract: text(source.creditContract, `授信协议-${String(index + 1).padStart(2, '0')}`),
        guarantee: text(source.guaranteeType || source.guarantee, '信用'),
        scopeNote: text(source.scopeNote || source.creditScope, '--'),
        loanNature: text(source.loanNature, '--'),
        renewable: text(source.renewable, '--'),
        guaranteeMortgage: text(source.guaranteeMortgage, '--'),
        remark: text(source.remark, '--'),
        creditType: text(source.creditType, '--'),
        // 授信状态：透传源数据 creditStatus/status，缺失时不伪造（空字符串 → 展示 --）。
        status: text(source.creditStatus || source.status, ''),
        creditUsed: item.used,
        creditRemain: item.remain,
        sourceRecord: clone(source)
      };
    });
  }

  /* ---------- 还款计划明细（多批次还本，按借据全量列示） ---------- */
  if (model.repayments?.length) {
    result.repayment = model.repayments.map((item, index) => ({
      __id: text(item.id, `repayment-${index + 1}`),
      seq: String(index + 1).padStart(2, '0'),
      // 金融机构名称优先取源记录 loanBank，缺省回退还款资金来源文本（兼容旧上传）。
      bank: text(item.sourceRecord?.loanBank || item.sourceRecord?.bank || item.source, '--'),
      contractNo: text(item.id, '--'),
      repaymentDate: item.date || '--',
      principal: item.principal,
      interest: item.interest,
      total: item.total,
      type: text(item.type, '其他'),
      repaySource: text(item.sourceRecord?.repaySource || item.sourceRecord?.repaymentSource, '--'),
      fundingStatus: text(item.sourceRecord?.fundingStatus, '--'),
      // 关联键：优先取业务单号（与贷款行 contractNo/financingBusinessNo 匹配），
      // 缺失时退回 item.loanId / item.id。
      loanId: text(
        item.sourceRecord?.financingBusinessNo
        ?? item.loanId
        ?? item.sourceRecord?.contractNo
        ?? item.id
      ),
      sourceRecord: clone(item.sourceRecord || {})
    }));
  }

  /* ---------- 债券（7-sheet 之外，保留既有能力） ---------- */
  if (model.bonds?.length) {
    result.bonds = model.bonds.map((item, index) => ({
      __id: text(item.id, `bond-${index + 1}`),
      seq: String(index + 1).padStart(2, '0'),
      issuer: text(item.issuer, '--'),
      category: text(item.category, '债券融资'),
      creditor: text(item.creditor, '--'),
      currentRate: item.currentRate,
      rate: item.rate,
      amount: item.amount,
      ccy: item.currency === 'CNY' ? '人民币' : text(item.currency, 'CNY'),
      amountCny: item.amountBase ?? item.amount,
      balance: item.balance,
      balanceCny: item.balanceBase ?? item.balance,
      paidInterest: item.paidInterest,
      paidPrincipal: item.paidPrincipal,
      payableInterest: item.payableInterest,
      guarantee: text(item.guarantee, '--'),
      startDate: item.start || '--',
      dueDate: item.maturity || '--',
      repayMode: text(item.repaymentMethod, '--'),
      interestMode: text(item.interestPaymentMethod, '--'),
      settleDay: text(item.interestSettlementDay, '--'),
      status: text(item.status, '存续'),
      accrualBasis: text(item.dayCountBasis, '--'),
      interestCalc: text(item.interestCalculationMethod, '--'),
      sourceRecord: clone(item.source || {})
    }));
  }

  return result;
}
