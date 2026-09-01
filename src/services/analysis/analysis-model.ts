// 经营分析适配层：把上传审阅确认的标准表格转换为看板指标模型。
// 原始 tables/records 是唯一业务数据源；缺少字段时返回 null，不用演示数据兜底。

import { agentData, type DataRecord, type StandardDataset } from '../../domain/agent-data';
import type {
  AnalysisChart,
  AnalysisCompleteness,
  AnalysisIndicatorModel,
  AnalysisMetric,
  AnalysisMetricGroup,
  AnalysisModule,
  AnalysisModuleKey,
  AnalysisTrend
} from '../../types/business-analysis';

interface PeriodValues {
  current: number | null;
  previous: number | null;
}

interface MetricOptions {
  formula: string;
  source: string;
  missingData?: string;
  manualInput?: AnalysisMetric['manualInput'];
  anomalyKey?: string;
  reading?: string;
  /** 仅当前期间可计算的派生指标显示为近似，不把缺少更早期间误判为缺数据。 */
  currentOnly?: boolean;
  /** 定制“代入过程”文案；默认 current ÷ previous，缺数据指标手动补录依赖此文案取实际值。 */
  substitution?: string;
}

const MODULE_LABELS: Record<AnalysisModuleKey, string> = {
  finance: '财务指标',
  revenue: '收入分析',
  cost: '成本分析',
  cashflow: '现金流分析'
};

const TABLE_LABELS: Record<string, string> = {
  incomeStatement: '利润表',
  subjectBalance: '科目余额表',
  balanceSheet: '资产负债表',
  cashFlowStatement: '现金流量表',
  budgetTable: '预算表'
};

function records(dataset: StandardDataset, tableId: string): DataRecord[] {
  return agentData.tableRecords(dataset, tableId);
}

function value(record: DataRecord | undefined, key: string): number | null {
  if (!record || record[key] == null || String(record[key]).trim() === '') return null;
  const result = agentData.toWan(record[key]);
  return Number.isFinite(result) ? result : null;
}

function sum(recordsToSum: DataRecord[], key: string): number | null {
  const values = recordsToSum.map(record => value(record, key)).filter((item): item is number => item != null);
  return values.length ? values.reduce((total, item) => total + item, 0) : null;
}

function add(...values: Array<number | null>): number | null {
  const present = values.filter((item): item is number => item != null);
  return present.length === values.length ? present.reduce((total, item) => total + item, 0) : null;
}

function divide(numerator: number | null, denominator: number | null, multiplier = 1): number | null {
  if (numerator == null || denominator == null || denominator === 0) return null;
  return (numerator / denominator) * multiplier;
}

function round(valueToRound: number | null, digits = 1): number | null {
  if (valueToRound == null) return null;
  const factor = 10 ** digits;
  return Math.round(valueToRound * factor) / factor;
}

function growth(current: number | null, previous: number | null): number | null {
  return current == null || previous == null || previous === 0
    ? null
    : ((current - previous) / Math.abs(previous)) * 100;
}

function periodKey(record: DataRecord): string {
  return agentData.periodKey(record.period);
}

function periodRecords(source: DataRecord[], period: string): DataRecord[] {
  return source.filter(record => periodKey(record) === period);
}

function periodValues(
  source: DataRecord[],
  currentPeriod: string,
  previousPeriod: string,
  calculate: (items: DataRecord[]) => number | null
): PeriodValues {
  return {
    current: calculate(periodRecords(source, currentPeriod)),
    previous: calculate(periodRecords(source, previousPeriod))
  };
}

function trendFor(current: number | null, previous: number | null): AnalysisTrend {
  if (current == null || previous == null) return 'none';
  if (current === previous) return 'flat';
  return current > previous ? 'up' : 'down';
}

function changeText(current: number | null, previous: number | null): string {
  const change = growth(current, previous);
  if (change == null) return '无法比较';
  const sign = change > 0 ? '+' : '';
  return `${sign}${round(change, 1)}%`;
}

function metric(
  key: string,
  label: string,
  unit: string,
  values: PeriodValues,
  options: MetricOptions
): AnalysisMetric {
  const completeness: AnalysisCompleteness = values.current == null
    ? 'missing'
    : values.previous == null
      ? (options.currentOnly ? 'approx' : 'missing')
      : 'ok';
  const missingData = values.current == null
    ? options.missingData || `缺少${options.source}中的必要字段`
    : values.previous == null && !options.currentOnly
      ? '缺少对比期间数据'
      : undefined;
  return {
    key,
    label,
    unit,
    current: round(values.current),
    previous: round(values.previous),
    changeText: changeText(values.current, values.previous),
    trend: trendFor(values.current, values.previous),
    reading: options.reading || (values.current == null ? `缺失：${missingData}` : '基于已确认数据计算'),
    formula: options.formula,
    substitution: options.substitution ?? `${values.current == null ? '--' : values.current.toLocaleString('zh-CN')}${unit} ÷ ${values.previous == null ? '--' : values.previous.toLocaleString('zh-CN')}${unit}`,
    dataSource: options.source,
    completeness,
    missingData,
    manualInput: options.manualInput,
    anomalyKey: options.anomalyKey
  };
}

function firstPresent(...values: Array<number | null>): number | null {
  return values.find((item): item is number => item != null) ?? null;
}

function buildMetricGroups(
  income: DataRecord[],
  balance: DataRecord[],
  cash: DataRecord[],
  budget: DataRecord[],
  currentPeriod: string,
  previousPeriod: string
): Record<AnalysisModuleKey, AnalysisMetricGroup[]> {
  const incomeValues = (key: string): PeriodValues => periodValues(income, currentPeriod, previousPeriod, rows => sum(rows, key));
  const balanceValues = (key: string): PeriodValues => periodValues(balance, currentPeriod, previousPeriod, rows => sum(rows, key));
  const cashValues = (key: string): PeriodValues => periodValues(cash, currentPeriod, previousPeriod, rows => sum(rows, key));
  const revenueValues = incomeValues('revenue');
  const costValues = incomeValues('operatingCost');
  const expense = (key: string): PeriodValues => incomeValues(key);
  // 优先消费报表直接提供的合计字段；缺失时再按明细字段回算，保证“标签 → key → 指标”口径一致。
  const currentLiabilities = (rows: DataRecord[]) => firstPresent(
    sum(rows, 'currentLiabilities'),
    add(sum(rows, 'apBalance'), sum(rows, 'shortTermLoan'), sum(rows, 'dueWithinYearDebt'))
  );
  const totalLiabilities = (rows: DataRecord[]) => firstPresent(
    add(sum(rows, 'currentLiabilities'), sum(rows, 'nonCurrentLiabilities')),
    currentLiabilities(rows)
  );
  const liabilities = periodValues(balance, currentPeriod, previousPeriod, currentLiabilities);
  const currentAssets = (rows: DataRecord[]) => firstPresent(
    sum(rows, 'currentAssets'),
    add(sum(rows, 'monetaryFund'), sum(rows, 'arBalance'), sum(rows, 'inventory'))
  );
  const totalAssets = (rows: DataRecord[]) => sum(rows, 'totalAssets');
  const fixedAssets = (rows: DataRecord[]) => sum(rows, 'fixedAsset');
  const currentAssetValues = periodValues(balance, currentPeriod, previousPeriod, currentAssets);
  const totalAssetValues = periodValues(balance, currentPeriod, previousPeriod, totalAssets);
  const totalLiabilityValues = periodValues(balance, currentPeriod, previousPeriod, totalLiabilities);
  const fixedAssetValues = periodValues(balance, currentPeriod, previousPeriod, fixedAssets);
  const netProfit = incomeValues('netProfit');
  const netAssets = balanceValues('netAssets');
  const ar = balanceValues('arBalance');
  const inventory = balanceValues('inventory');
  const ap = balanceValues('apBalance');
  const monetaryFund = balanceValues('monetaryFund');
  const cfo = cashValues('opCashNet');
  const cfi = cashValues('investingCashNet');
  const cff = cashValues('financingCashNet');
  const endingCash = cashValues('endingCash');
  const capex = cashValues('capexCashOut');

  const ratio = (numerator: PeriodValues, denominator: PeriodValues, multiplier = 1): PeriodValues => ({
    current: divide(numerator.current, denominator.current, multiplier),
    previous: divide(numerator.previous, denominator.previous, multiplier)
  });
  const grossProfit: PeriodValues = {
    current: revenueValues.current != null && costValues.current != null ? revenueValues.current - costValues.current : null,
    previous: revenueValues.previous != null && costValues.previous != null ? revenueValues.previous - costValues.previous : null
  };
  const average = (closing: PeriodValues, openingKey: string, source: DataRecord[]): PeriodValues => ({
    current: closing.current != null ? (closing.current + (sum(periodRecords(source, currentPeriod), openingKey) ?? closing.current)) / 2 : null,
    previous: closing.previous != null ? (closing.previous + (sum(periodRecords(source, previousPeriod), openingKey) ?? closing.previous)) / 2 : null
  });
  const arAverage = average(ar, 'arOpening', balance);
  const inventoryAverage = average(inventory, 'inventoryOpening', balance);
  const apAverage = average(ap, 'apOpening', balance);
  const arDays = ratio(arAverage, revenueValues, 365);
  const inventoryDays = ratio(inventoryAverage, costValues, 365);
  const apDays = ratio(apAverage, costValues, 365);
  // 收入预算只取明确“收入”口径的行；费用/成本/资本/支出预算（如“销售费用”预算行）不得当作收入预算，
  // 否则会把费用预算误算成收入预算达成率（例如销售费用 250 万被当成预算，达成率虚高到 10160%）。
  const revenueBudget = budget.filter(record => {
    const combined = `${record.budgetType || ''}${record.budgetItem || ''}${record.budgetSubject || ''}`;
    if (/费用|成本|资本|支出|投入/.test(combined)) return false;
    return /收入/.test(combined);
  });
  const budgetAmount = periodValues(revenueBudget, currentPeriod, previousPeriod, rows => sum(rows, 'budgetAmount'));
  const budgetRate = ratio(revenueValues, budgetAmount, 100);
  const cashBalance = firstPresent(endingCash.current, monetaryFund.current) == null
    ? { current: null, previous: null }
    : { current: firstPresent(endingCash.current, monetaryFund.current), previous: firstPresent(endingCash.previous, monetaryFund.previous) };
  const expenseRate = (key: string): PeriodValues => ratio(expense(key), revenueValues, 100);
  const netMargin = ratio(netProfit, revenueValues, 100);
  const workingCapital: PeriodValues = {
    current: add(ar.current, inventory.current, ap.current == null ? null : -ap.current),
    previous: add(ar.previous, inventory.previous, ap.previous == null ? null : -ap.previous)
  };

  const finance: AnalysisMetricGroup[] = [
    {
      key: 'solvency', label: '偿债与流动性', metrics: [
        metric('currentRatio', '流动比率', '倍', ratio(currentAssetValues, liabilities), { formula: '流动资产 ÷ 流动负债', source: '资产负债表', anomalyKey: 'liquidity-pressure' }),
        metric('quickRatio', '速动比率', '倍', ratio({ current: add(monetaryFund.current, ar.current), previous: add(monetaryFund.previous, ar.previous) }, liabilities), { formula: '(货币资金 + 应收账款) ÷ 流动负债', source: '资产负债表' }),
        metric('cashRatio', '现金比率', '%', ratio(monetaryFund, liabilities, 100), { formula: '货币资金 ÷ 流动负债 × 100%', source: '资产负债表' }),
        metric('debtRatio', '资产负债率', '%', ratio(totalLiabilityValues, totalAssetValues, 100), { formula: '负债 ÷ 资产 × 100%', source: '资产负债表', missingData: '缺少资产总计或负债合计字段' }),
        metric('interestCover', '利息保障倍数', '倍', ratio({ current: add(grossProfit.current, -((expense('adminExpense').current || 0) + (expense('salesExpense').current || 0) + (expense('rdExpense').current || 0))), previous: add(grossProfit.previous, -((expense('adminExpense').previous || 0) + (expense('salesExpense').previous || 0) + (expense('rdExpense').previous || 0))) }, expense('financeExpense')), { formula: '息税前利润 ÷ 财务费用', source: '利润表' })
      ]
    },
    {
      key: 'efficiency', label: '营运与资产效率', metrics: [
        metric('arDays', '应收账款周转天数', '天', arDays, { formula: '平均应收账款 ÷ 营业收入 × 365', source: '资产负债表 + 利润表', anomalyKey: 'working-capital-pressure' }),
        metric('invDays', '存货周转天数', '天', inventoryDays, { formula: '平均存货 ÷ 营业成本 × 365', source: '资产负债表 + 利润表' }),
        metric('taTurnover', '总资产周转率', '次', ratio(revenueValues, totalAssetValues), { formula: '营业收入 ÷ 平均资产', source: '资产负债表', missingData: '缺少资产总计字段' }),
        metric('caTurnover', '流动资产周转率', '次', ratio(revenueValues, currentAssetValues), { formula: '营业收入 ÷ 流动资产', source: '资产负债表 + 利润表' }),
        metric('faTurnover', '固定资产周转率', '次', ratio(revenueValues, fixedAssetValues), { formula: '营业收入 ÷ 固定资产', source: '资产负债表', missingData: '缺少固定资产字段' })
      ]
    },
    {
      key: 'returns', label: '资本回报', metrics: [
        metric('roe', '净资产收益率 ROE', '%', ratio(netProfit, netAssets, 100), { formula: '净利润 ÷ 净资产 × 100%', source: '利润表 + 资产负债表' }),
        metric('roa', '总资产报酬率 ROA', '%', ratio(netProfit, totalAssetValues, 100), { formula: '净利润 ÷ 总资产 × 100%', source: '利润表 + 资产负债表', missingData: '缺少资产总计字段' }),
        metric('netMargin', '销售净利率', '%', netMargin, { formula: '净利润 ÷ 营业收入 × 100%', source: '利润表' })
      ]
    },
    {
      key: 'growth', label: '规模与成长', metrics: [
        metric('assetGrowth', '总资产增长率', '%', growthValues(totalAssetValues), { formula: '(本期资产 − 对比期资产) ÷ 对比期资产 × 100%', source: '资产负债表', currentOnly: true, missingData: '缺少资产总计字段' }),
        metric('equityGrowth', '净资产增长率', '%', growthValues(netAssets), { formula: '(本期净资产 − 对比期净资产) ÷ 对比期净资产 × 100%', source: '资产负债表', currentOnly: true, missingData: '缺少更早期间净资产数据' }),
        metric('workingCapital', '营运资金', '万元', workingCapital, { formula: '应收账款 + 存货 − 应付账款', source: '资产负债表', anomalyKey: 'working-capital-pressure' })
      ]
    }
  ];

  const revenue: AnalysisMetricGroup[] = [
    { key: 'scale', label: '收入规模与结构', metrics: [
      metric('revenue', '营业收入', '万元', revenueValues, { formula: '各主体营业收入合计', source: '利润表', anomalyKey: 'revenue-quality' }),
      metric('revenueGrowth', '收入环比增长率', '%', growthValues(revenueValues), { formula: '(本期收入 − 对比期收入) ÷ 对比期收入 × 100%', source: '利润表', currentOnly: true }),
      metric('budgetRate', '收入预算达成率', '%', budgetRate, {
        formula: '营业收入 ÷ 收入预算 × 100%',
        source: '利润表 + 预算表',
        missingData: '缺少当前期间收入预算',
        manualInput: { label: '补录收入预算（万元）', compute: 'actualOverBudget' },
        // 代入过程展示实际收入、预算缺失显式留“？”：手动补录按“实际收入 ÷ 补录预算 × 100%”从文案取实际值。
        substitution: `${revenueValues.current == null ? '--' : revenueValues.current.toLocaleString('zh-CN')} 万 ÷ ${budgetAmount.current == null ? '？（预算收入缺失）' : `${budgetAmount.current.toLocaleString('zh-CN')} 万`}`
      })
    ] },
    { key: 'customer', label: '客户贡献', metrics: [
      metric('top5Customer', 'Top 5 客户收入占比', '%', missing(), { formula: 'Top 5 客户收入 ÷ 营业收入 × 100%', source: '客户销售明细', missingData: '未上传客户销售明细' }),
      metric('newCustomerRate', '新增客户收入占比', '%', missing(), { formula: '新增客户收入 ÷ 营业收入 × 100%', source: '客户销售明细', missingData: '未上传客户销售明细' }),
      metric('lostCustomerRate', '客户流失率', '%', missing(), { formula: '流失客户收入 ÷ 对比期客户收入 × 100%', source: '客户销售明细', missingData: '未上传客户销售明细' })
    ] },
    { key: 'quality', label: '毛利与收入质量', metrics: [
      metric('grossMargin', '综合毛利率', '%', ratio(grossProfit, revenueValues, 100), { formula: '(营业收入 − 营业成本) ÷ 营业收入 × 100%', source: '利润表', anomalyKey: 'revenue-quality' }),
      metric('collectionRate', '销售回款率', '%', missing(), { formula: '销售回款 ÷ 营业收入 × 100%', source: '销售明细 + 银行流水', missingData: '未上传销售回款明细' }),
      metric('overdueArRate', '逾期应收占比', '%', missing(), { formula: '逾期应收 ÷ 应收账款 × 100%', source: '应收账龄表', missingData: '未上传应收账龄表', anomalyKey: 'working-capital-pressure' })
    ] },
    { key: 'arEfficiency', label: '应收效率', metrics: [
      metric('arDays2', '应收账款周转天数', '天', arDays, { formula: '平均应收账款 ÷ 营业收入 × 365', source: '资产负债表 + 利润表', anomalyKey: 'working-capital-pressure' }),
      metric('over90Rate', '90 天以上应收占比', '%', missing(), { formula: '90 天以上应收 ÷ 应收账款 × 100%', source: '应收账龄表', missingData: '未上传应收账龄表' }),
      metric('cashSaleRate', '销售收现率', '%', missing(), { formula: '销售商品收到的现金 ÷ 营业收入 × 100%', source: '现金流量表', missingData: '现金流量表缺少销售回款明细' })
    ] }
  ];

  const cost: AnalysisMetricGroup[] = [
    { key: 'costMain', label: '营业成本', metrics: [
      metric('cogs', '营业成本', '万元', costValues, { formula: '各主体营业成本合计', source: '利润表', anomalyKey: 'cost-pressure' }),
      metric('cogsRate', '营业成本率', '%', ratio(costValues, revenueValues, 100), { formula: '营业成本 ÷ 营业收入 × 100%', source: '利润表', anomalyKey: 'cost-pressure' }),
      metric('purchasePriceDelta', '采购价格变动率', '%', missing(), { formula: '(本期采购单价 − 对比期采购单价) ÷ 对比期采购单价 × 100%', source: '采购明细', missingData: '未上传采购明细' })
    ] },
    { key: 'expense', label: '期间费用', metrics: [
      metric('salesExpRate', '销售费用率', '%', expenseRate('salesExpense'), { formula: '销售费用 ÷ 营业收入 × 100%', source: '利润表' }),
      metric('adminExpRate', '管理费用率', '%', expenseRate('adminExpense'), { formula: '管理费用 ÷ 营业收入 × 100%', source: '利润表' }),
      metric('rdExpRate', '研发费用率', '%', expenseRate('rdExpense'), { formula: '研发费用 ÷ 营业收入 × 100%', source: '利润表' }),
      metric('finExpRate', '财务费用率', '%', expenseRate('financeExpense'), { formula: '财务费用 ÷ 营业收入 × 100%', source: '利润表' })
    ] },
    { key: 'procurement', label: '采购与存货', metrics: [
      metric('purchaseAmount', '采购金额', '万元', missing(), { formula: '采购明细金额合计', source: '采购明细', missingData: '未上传采购明细' }),
      metric('top10Supplier', 'Top 10 供应商成本占比', '%', missing(), { formula: 'Top 10 供应商采购额 ÷ 采购总额 × 100%', source: '采购明细', missingData: '未上传采购明细' }),
      metric('inventory', '存货余额', '万元', inventory, { formula: '资产负债表存货期末余额', source: '资产负债表' })
    ] }
  ];

  const cashflow: AnalysisMetricGroup[] = [
    { key: 'threeCf', label: '三类现金流与现金头寸', metrics: [
      metric('cfo', '经营活动净现金流', '万元', cfo, { formula: '经营活动现金流入 − 经营活动现金流出', source: '现金流量表', anomalyKey: 'cashflow-pressure' }),
      metric('cfi', '投资活动净现金流', '万元', cfi, { formula: '投资活动现金流入 − 投资活动现金流出', source: '现金流量表' }),
      metric('cff', '筹资活动净现金流', '万元', cff, { formula: '筹资活动现金流入 − 筹资活动现金流出', source: '现金流量表' }),
      metric('cashBalance', '期末现金余额', '万元', cashBalance, { formula: '现金流量表期末现金及现金等价物', source: '现金流量表 + 资产负债表' }),
      metric('fcf', '自由现金流', '万元', { current: cfo.current != null && capex.current != null ? cfo.current - Math.abs(capex.current) : null, previous: cfo.previous != null && capex.previous != null ? cfo.previous - Math.abs(capex.previous) : null }, { formula: '经营活动净现金流 − 资本性支出', source: '现金流量表', anomalyKey: 'cashflow-pressure' })
    ] },
    { key: 'cfQuality', label: '经营现金质量', metrics: [
      metric('profitCashRatio', '利润含金量', '%', ratio(cfo, netProfit, 100), { formula: '经营活动净现金流 ÷ 净利润 × 100%', source: '现金流量表 + 利润表', anomalyKey: 'cashflow-pressure' }),
      metric('cashSaleRate2', '销售收现率', '%', missing(), { formula: '销售商品收到的现金 ÷ 营业收入 × 100%', source: '现金流量表', missingData: '现金流量表缺少销售回款明细' }),
      metric('ccc', '现金转换周期', '天', { current: arDays.current != null && inventoryDays.current != null && apDays.current != null ? arDays.current + inventoryDays.current - apDays.current : null, previous: arDays.previous != null && inventoryDays.previous != null && apDays.previous != null ? arDays.previous + inventoryDays.previous - apDays.previous : null }, { formula: '应收账款周转天数 + 存货周转天数 − 应付账款周转天数', source: '资产负债表 + 利润表' })
    ] },
    { key: 'groupFunds', label: '集团资金关系', metrics: [
      metric('internalNet', '内部资金往来净额', '万元', missing(), { formula: '内部资金流入 − 内部资金流出', source: '银行流水', missingData: '银行流水缺少内部往来标识' }),
      metric('subNetOut', '子公司净流出合计', '万元', missing(), { formula: '各子公司经营现金流净额中负值合计', source: '现金流量表', missingData: '缺少子公司资金拆分口径' })
    ] }
  ];

  return { finance, revenue, cost, cashflow };

  function growthValues(values: PeriodValues): PeriodValues {
    // 当前确认快照只含两个期间时，增长率只有本期可计算；对比值留空避免伪造第三期。
    return { current: growth(values.current, values.previous), previous: null };
  }

  function missing(): PeriodValues {
    return { current: null, previous: null };
  }
}

/** 期初/期末平均余额 =（期初 + 期末）÷ 2（PRD 附录二口径）；缺少期初时用期末近似。 */
function averageOf(records: DataRecord[], openingKey: string, closingKey: string): number | null {
  const opening = sum(records, openingKey);
  const closing = sum(records, closingKey);
  if (opening == null && closing == null) return null;
  if (opening == null) return closing;
  if (closing == null) return opening;
  return (opening + closing) / 2;
}

function buildEntities(source: DataRecord[]): Array<{ id: string; name: string }> {
  const entities = new Map<string, string>();
  source.forEach(record => {
    const code = String(record.companyCode || '').trim();
    const name = String(record.companyName || record.entityName || code).trim();
    if (name) entities.set(code || name, name);
  });
  return [...entities.entries()].map(([key, name], index) => ({
    id: key || `entity-${index + 1}`,
    name
  }));
}

interface TurnoverValues {
  ar: number | null;
  inv: number | null;
  ca: number | null;
  ta: number | null;
  fa: number | null;
}

/**
 * 按 PRD 恢复四模块图表结构（财务指标 3 图 / 收入 2 图 / 成本 2 图 / 现金流 3 图）。
 * 图表数据全部从已确认 tables/records 计算：产品线、客户、供应商、账龄等需要额外
 * 明细资料（未确认）的图表不生成，不 import/兜底 indicator-dataset 演示数据。
 */
function buildCharts(
  income: DataRecord[],
  balance: DataRecord[],
  cash: DataRecord[],
  periods: string[],
  currentPeriod: string,
  previousPeriod: string
): Record<AnalysisModuleKey, AnalysisChart[]> {
  const points = periods.length ? periods : [currentPeriod];
  const amount = (source: DataRecord[], key: string) => points.map(period => sum(periodRecords(source, period), key) ?? 0);
  const incomeRevenue = amount(income, 'revenue');
  const incomeCost = amount(income, 'operatingCost');
  // 综合毛利率 =（收入 − 营业成本）÷ 收入 × 100%
  const grossMargin = incomeRevenue.map((revenue, index) =>
    revenue ? (round(((revenue - incomeCost[index]) / revenue) * 100, 1) ?? 0) : 0);

  /** 单期间营运能力周转率（收入/成本 ÷ 平均余额），全部来自已确认记录。 */
  const turnover = (period: string): TurnoverValues => {
    const revenue = sum(periodRecords(income, period), 'revenue');
    const cost = sum(periodRecords(income, period), 'operatingCost');
    const bal = periodRecords(balance, period);
    const currentAssets = add(sum(bal, 'monetaryFund'), sum(bal, 'arBalance'), sum(bal, 'inventory'));
    const currentLiabilities = add(sum(bal, 'apBalance'), sum(bal, 'shortTermLoan'), sum(bal, 'dueWithinYearDebt'));
    // 无资产合计字段时按恒等式近似：资产 = 净资产 + 已知负债（含流动负债）。
    const totalAssets = add(sum(bal, 'netAssets'), currentLiabilities);
    return {
      ar: divide(revenue, averageOf(bal, 'arOpening', 'arBalance')),
      inv: divide(cost, averageOf(bal, 'inventoryOpening', 'inventory')),
      ca: divide(revenue, currentAssets),
      ta: divide(revenue, totalAssets),
      fa: divide(revenue, averageOf(bal, 'fixedAssetOpening', 'fixedAsset'))
    };
  };
  // 雷达图轴契约固定为五项，避免标准表实时计算路径因字段缺失退化成四角图。
  // 固定资产字段缺失时保留轴并以 0 占位，指标卡/洞察仍应通过缺失态说明数据不足。
  const radarValues = (t: TurnoverValues): number[] =>
    [round(t.ar, 1), round(t.inv, 1), round(t.ca, 2), round(t.ta, 2), round(t.fa, 2)].map(value => value ?? 0);
  const currentT = turnover(currentPeriod);
  const previousT = turnover(previousPeriod);

  const structureValues = (period: string): number[] => {
    const bal = periodRecords(balance, period);
    return [
      add(sum(bal, 'monetaryFund'), sum(bal, 'arBalance'), sum(bal, 'inventory')) ?? 0,
      add(sum(bal, 'apBalance'), sum(bal, 'shortTermLoan'), sum(bal, 'dueWithinYearDebt')) ?? 0,
      sum(bal, 'netAssets') ?? 0
    ];
  };

  const turnoverDays = (key: 'ar' | 'inv'): number[] => points.map(period => {
    const bal = periodRecords(balance, period);
    const average = averageOf(bal, key === 'ar' ? 'arOpening' : 'inventoryOpening', key === 'ar' ? 'arBalance' : 'inventory');
    if (average == null) return 0;
    const base = key === 'ar'
      ? sum(periodRecords(income, period), 'revenue')
      : sum(periodRecords(income, period), 'operatingCost');
    return base ? (round((average / base) * 365, 0) ?? 0) : 0;
  });

  const entityNames = [...new Set(income
    .map(record => String(record.companyName || record.entityName || '').trim())
    .filter(Boolean))];
  const entityRevenue = (period: string): number[] => entityNames.map(name =>
    sum(periodRecords(income, period).filter(record =>
      String(record.companyName || record.entityName || '').trim() === name), 'revenue') ?? 0);

  const periodCost = (period: string) => {
    const rows = periodRecords(income, period);
    return {
      operatingCost: sum(rows, 'operatingCost') ?? 0,
      salesExpense: sum(rows, 'salesExpense') ?? 0,
      adminExpense: sum(rows, 'adminExpense') ?? 0,
      rdExpense: sum(rows, 'rdExpense') ?? 0,
      financeExpense: sum(rows, 'financeExpense') ?? 0
    };
  };
  const costStack = points.map(period => periodCost(period));
  const EXPENSE_RATE_KEYS = ['salesExpense', 'adminExpense', 'rdExpense', 'financeExpense'] as const;
  const expenseRate = (period: string, key: (typeof EXPENSE_RATE_KEYS)[number]): number => {
    const revenue = sum(periodRecords(income, period), 'revenue');
    return revenue ? (round((periodCost(period)[key] / revenue) * 100, 1) ?? 0) : 0;
  };

  const cfo = amount(cash, 'opCashNet');
  const cfi = amount(cash, 'investingCashNet');
  const cff = amount(cash, 'financingCashNet');

  return {
    finance: [
      {
        key: 'finance-radar',
        type: 'radar',
        title: '营运能力雷达图',
        sub: '本期 vs 对比期间（周转率）',
        indicators: ['应收账款周转率', '存货周转率', '流动资产周转率', '总资产周转率', '固定资产周转率'],
        series: [
          { name: `本期（${currentPeriod}）`, values: radarValues(currentT) },
          { name: `对比期（${previousPeriod}）`, values: radarValues(previousT) }
        ],
        insight: '周转率按已确认资产负债表与利润表计算（收入/成本 ÷ 平均余额）。固定资产字段缺失时保留雷达轴并标记为数据不足。',
        anomalyKey: 'working-capital-pressure',
        drilldownSeries: {
          [`本期（${currentPeriod}）`]: 'working-capital-pressure',
          [`对比期（${previousPeriod}）`]: 'working-capital-pressure'
        }
      },
      {
        key: 'finance-structure',
        type: 'bar',
        title: '资产负债结构图',
        sub: '单位：万元',
        categories: ['流动资产', '流动负债', '所有者权益'],
        series: [
          { name: `本期（${currentPeriod}）`, values: structureValues(currentPeriod) },
          { name: `对比期（${previousPeriod}）`, values: structureValues(previousPeriod) }
        ],
        insight: '流动资产 = 货币资金 + 应收账款 + 存货；流动负债 = 应付账款 + 短期借款 + 一年内到期非流动负债。非流动资产负债因资料未含未展示。',
        anomalyKey: 'liquidity-pressure'
      },
      {
        key: 'finance-eff-trend',
        type: 'line',
        title: '营运效率趋势图',
        sub: '应收账款 / 存货周转天数（天）',
        categories: points,
        series: [
          { name: '应收账款周转天数', values: turnoverDays('ar') },
          { name: '存货周转天数', values: turnoverDays('inv') }
        ],
        insight: '周转天数 = 平均余额 ÷ 对应收入（成本）× 365。已确认快照仅含确认期间样本，趋势延续性需补充历史资料。',
        anomalyKey: 'working-capital-pressure',
        drilldownSeries: { '应收账款周转天数': 'working-capital-pressure', '存货周转天数': 'working-capital-pressure' }
      }
    ],
    revenue: [
      {
        key: 'revenue-margin',
        type: 'barLine',
        title: '收入与毛利趋势图',
        sub: '柱：营业收入（万元） · 线：综合毛利率（%）',
        categories: points,
        bar: { name: '营业收入', values: incomeRevenue },
        line: { name: '综合毛利率', values: grossMargin },
        insight: '收入与毛利均按利润表期间汇总，毛利率 =（收入 − 营业成本）÷ 收入 × 100%。',
        anomalyKey: 'revenue-quality',
        drilldownSeries: { '营业收入': 'revenue-quality', '综合毛利率': 'revenue-quality' }
      },
      {
        key: 'revenue-entity-mix',
        type: 'bar',
        title: '主体收入结构图',
        sub: '按子公司拆解营业收入（万元）',
        categories: entityNames,
        series: [
          { name: `本期（${currentPeriod}）`, values: entityRevenue(currentPeriod) },
          { name: `对比期（${previousPeriod}）`, values: entityRevenue(previousPeriod) }
        ],
        insight: '收入按主体拆分（确认数据无产品线/客户明细时以主体结构展示）。',
        anomalyKey: 'revenue-quality'
      }
    ],
    cost: [
      {
        key: 'cost-stack',
        type: 'stackBar',
        title: '成本与费用结构趋势图',
        sub: '单位：万元',
        categories: points,
        series: [
          { name: '营业成本', values: costStack.map(row => row.operatingCost) },
          { name: '销售费用', values: costStack.map(row => row.salesExpense) },
          { name: '管理费用', values: costStack.map(row => row.adminExpense) },
          { name: '研发费用', values: costStack.map(row => row.rdExpense) },
          { name: '财务费用', values: costStack.map(row => row.financeExpense) }
        ],
        insight: '营业成本与期间费用按利润表字段汇总，堆叠结构展示各期间成本费用构成。',
        anomalyKey: 'cost-pressure'
      },
      {
        key: 'cost-expense-rate',
        type: 'bar',
        title: '费用率拆解图',
        sub: '费用占营业收入比例：%',
        categories: ['销售费用率', '管理费用率', '研发费用率', '财务费用率'],
        series: [
          { name: `本期（${currentPeriod}）`, values: EXPENSE_RATE_KEYS.map(key => expenseRate(currentPeriod, key)) },
          { name: `对比期（${previousPeriod}）`, values: EXPENSE_RATE_KEYS.map(key => expenseRate(previousPeriod, key)) }
        ],
        insight: '费用率 = 期间费用 ÷ 营业收入 × 100%；供应商/项目成本贡献需补充采购明细后展示。',
        anomalyKey: 'cost-pressure'
      }
    ],
    cashflow: [
      {
        key: 'cashflow-cfo',
        type: 'line',
        title: '经营现金流折线图',
        sub: '经营活动净现金流（万元）',
        categories: points,
        series: [{ name: '经营活动净现金流', values: cfo }],
        insight: '经营活动净现金流按现金流量表期间与主体汇总，转负时需结合回款与付款明细核验。',
        anomalyKey: 'cashflow-pressure',
        drilldownSeries: { '经营活动净现金流': 'cashflow-pressure' }
      },
      {
        key: 'cashflow-cfi',
        type: 'line',
        title: '投资现金流折线图',
        sub: '投资活动净现金流（万元）',
        categories: points,
        series: [{ name: '投资活动净现金流', values: cfi }],
        insight: '投资活动净现金流按现金流量表汇总，负值表示资本性支出大于处置回收，需与经营现金流联动评估投资节奏。',
        anomalyKey: 'cashflow-pressure'
      },
      {
        key: 'cashflow-cff',
        type: 'line',
        title: '筹资现金流折线图',
        sub: '筹资活动净现金流（万元）',
        categories: points,
        series: [{ name: '筹资活动净现金流', values: cff }],
        insight: '筹资活动净现金流反映借款、偿债与分配等资金进出；正值表示净融入，补充经营缺口的同时带来偿债压力。',
        anomalyKey: 'cashflow-pressure'
      }
    ]
  };
}

function buildAnomalies(
  modules: Record<AnalysisModuleKey, AnalysisMetricGroup[]>
): AnalysisIndicatorModel['anomalies'] {
  const find = (module: AnalysisModuleKey, key: string): AnalysisMetric | undefined =>
    modules[module].flatMap(group => group.metrics).find(item => item.key === key);
  const anomaly = (key: string, module: AnalysisModuleKey, title: string, metricKey: string, action: string) => {
    const item = find(module, metricKey);
    if (!item || item.current == null) return null;
    return {
      key,
      module,
      title,
      layers: {
        fact: `${item.label}本期为 ${item.current.toLocaleString('zh-CN')}${item.unit}，${item.previous == null ? '暂无可比期间' : `对比期为 ${item.previous.toLocaleString('zh-CN')}${item.unit}`}`,
        cause: ['需结合主体、科目和明细数据进一步核验'],
        evidence: [`来源：${item.dataSource}`, `口径：${item.formula}`],
        pending: item.completeness === 'missing' ? [item.missingData || '补充对比期间数据'] : [],
        action: [action]
      },
      contributions: [['集团合计', `${item.current.toLocaleString('zh-CN')}${item.unit}`, item.dataSource]]
    };
  };
  return [
    anomaly('liquidity-pressure', 'finance', '流动性指标异动', 'currentRatio', '持续跟踪流动负债与回款节奏') ,
    anomaly('working-capital-pressure', 'finance', '营运资金占用变化', 'arDays', '优先核对应收账龄和存货周转'),
    anomaly('revenue-quality', 'revenue', '收入质量变化', 'grossMargin', '结合客户与产品明细核验毛利变化'),
    anomaly('cost-pressure', 'cost', '成本率变化', 'cogsRate', '核对采购价格和费用明细'),
    anomaly('cashflow-pressure', 'cashflow', '经营现金流变化', 'cfo', '建立经营现金流与回款联动跟踪')
  ].filter((item): item is NonNullable<typeof item> => Boolean(item));
}

function buildConclusions(
  modules: Record<AnalysisModuleKey, AnalysisMetricGroup[]>,
  completeness: { level: string; notes: string[] }
): AnalysisIndicatorModel['conclusions'] {
  const get = (module: AnalysisModuleKey, key: string) => modules[module].flatMap(group => group.metrics).find(item => item.key === key);
  const revenue = get('revenue', 'revenue');
  const cfo = get('cashflow', 'cfo');
  return {
    overall: [
      `本期已确认数据覆盖${modules.finance.length ? '财务指标' : ''}、${modules.revenue.length ? '收入' : ''}、${modules.cost.length ? '成本' : ''}和${modules.cashflow.length ? '现金流' : ''}模块。${revenue?.current == null ? '收入数据仍需补充。' : `营业收入为 ${revenue.current.toLocaleString('zh-CN')} 万元。`}`,
      `${cfo?.current == null ? '经营现金流数据仍需补充后判断现金质量。' : `经营活动净现金流为 ${cfo.current.toLocaleString('zh-CN')} 万元，需结合回款和付款明细持续跟踪。`} 数据完整度：${completeness.level}。`
    ],
    suggestions: [
      { priority: 1, text: '对缺失指标对应的原始表和字段进行补充确认，保留本期与对比期同口径数据。' },
      { priority: 2, text: '对已识别异动回到主体、科目和明细层核验，避免只根据汇总指标判断原因。' }
    ],
    risks: [
      { level: completeness.level === '完整' ? '低' : '中', title: '数据口径完整度', fact: completeness.notes.join('；') || '当前确认数据可用于分析', action: '补齐缺失资料并重新确认' }
    ]
  };
}

function buildDataCenter(dataset: StandardDataset, currentPeriod: string, previousPeriod: string, notes: string[]): AnalysisIndicatorModel['dataCenter'] {
  const files = Array.isArray(dataset.files) ? dataset.files : [];
  const fromFiles = files.flatMap(file => {
    const item = file as Record<string, unknown>;
    const tableId = String(item.tableId || item.businessTableId || '');
    const explicitPeriod = String(item.period || '').trim();
    const table = dataset.tables.find(candidate => (candidate.tableId || candidate.businessTableId) === tableId);
    const periods = explicitPeriod
      ? [explicitPeriod]
      : [...new Set((table?.records || []).map(periodKey).filter(Boolean))];
    return (periods.length ? periods : [currentPeriod]).map(period => ({
      name: String(item.fileName || item.name || `${TABLE_LABELS[tableId] || tableId || '已确认资料'}.xlsx`),
      category: TABLE_LABELS[tableId] ? '三大报表与账务' : '已确认业务资料',
      period,
      status: '已确认',
      completeness: notes.length ? '部分可用' : '完整'
    }));
  });
  const fromTables = dataset.tables
    .filter(table => table.records.length)
    .flatMap(table => {
      const tableId = table.tableId || table.businessTableId || '';
      const periods = [...new Set(table.records.map(periodKey).filter(Boolean))];
      return (periods.length ? periods : [currentPeriod]).map(period => ({
        name: `${TABLE_LABELS[tableId] || tableId || '业务表'}`,
        category: '已确认业务资料',
        period,
        status: '已确认',
        completeness: '完整'
      }));
    });
  const all = fromFiles.length ? fromFiles : fromTables;
  return {
    current: all.filter(item => item.period === currentPeriod),
    previous: all.filter(item => item.period === previousPeriod),
    history: all.filter(item => item.period !== currentPeriod && item.period !== previousPeriod).map(item => ({ ...item, status: '已缓存' }))
  };
}

export function buildAnalysisIndicatorModel(input: unknown): AnalysisIndicatorModel | null {
  const dataset = agentData.normalizeDataset(input, 'analysis');
  if (!dataset || !agentData.hasRecords(dataset)) return null;
  const income = records(dataset, 'incomeStatement');
  const subjects = records(dataset, 'subjectBalance');
  const balance = records(dataset, 'balanceSheet');
  const cash = records(dataset, 'cashFlowStatement');
  const budget = records(dataset, 'budgetTable');
  const allPeriods = [...new Set([...income, ...subjects, ...balance, ...cash].map(periodKey).filter(Boolean))].sort();
  if (!allPeriods.length) return null;
  const currentPeriod = allPeriods.at(-1) || '';
  const previousPeriod = allPeriods.at(-2) || currentPeriod;
  const periods = { current: { key: currentPeriod, label: `${currentPeriod.slice(0, 4)} 年 ${Number(currentPeriod.slice(5))} 月` }, previous: { key: previousPeriod, label: `${previousPeriod.slice(0, 4)} 年 ${Number(previousPeriod.slice(5))} 月` }, relation: '环比', history: allPeriods };
  const modules = buildMetricGroups(income, balance, cash, budget, currentPeriod, previousPeriod);
  const flatMetrics = Object.values(modules).flatMap(groups => groups.flatMap(group => group.metrics));
  const missingCount = flatMetrics.filter(item => item.completeness === 'missing').length;
  const notes = missingCount ? [`${missingCount} 项指标因缺少必要明细或字段未计算，页面保留缺失状态。`] : [];
  const model: AnalysisIndicatorModel = {
    periods,
    entities: [{ id: 'group', name: '集团合并口径' }, ...buildEntities([...income, ...balance, ...cash])],
    completeness: { level: missingCount ? '部分可用' : '完整', notes },
    modules: (Object.keys(modules) as AnalysisModuleKey[]).map(key => ({ key, label: MODULE_LABELS[key], groups: modules[key] })) as AnalysisModule[],
    charts: buildCharts(income, balance, cash, allPeriods, currentPeriod, previousPeriod),
    anomalies: buildAnomalies(modules),
    conclusions: buildConclusions(modules, { level: missingCount ? '部分可用' : '完整', notes }),
    dataCenter: buildDataCenter(dataset, currentPeriod, previousPeriod, notes)
  };
  return model;
}
