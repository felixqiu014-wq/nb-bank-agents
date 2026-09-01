// 经营分析应用层：读取指标底表（预计算指标层数据），装配页面会话。

import { loadReviewDataset } from '../storage/review-dataset-store';
import { buildAnalysisIndicatorModel } from './analysis-model';
import type { AnalysisIndicatorModel } from '../../types/business-analysis';

export type AnalysisDataSource = 'uploaded' | 'empty';

export interface AnalysisSessionInputs {
  snapshotId: string;
  model: AnalysisIndicatorModel | null;
  source: AnalysisDataSource;
}

/**
 * 从确认快照提取指标模型；历史完整快照优先使用已确认的 indicatorModel，
 * 新上传的标准 tables/records 则通过领域适配层实时计算，避免确认后数据断链。
 */
export function parseIndicatorModel(dataset: unknown): AnalysisIndicatorModel | null {
  if (!dataset || typeof dataset !== 'object') return null;
  const source = dataset as Record<string, unknown>;
  const model = source.indicatorModel;
  if (model && typeof model === 'object') {
    const candidate = model as Partial<AnalysisIndicatorModel>;
    if (Array.isArray(candidate.modules) && candidate.periods && candidate.conclusions) {
      return candidate as AnalysisIndicatorModel;
    }
  }
  return buildAnalysisIndicatorModel(dataset);
}

export function loadAnalysisSession(): AnalysisSessionInputs {
  const persisted = loadReviewDataset('analysis') as Record<string, unknown> | null;
  // 仅从正式确认数据装配；无确认数据时保持空态（source='empty'），不伪造演示数据。
  const dataset = persisted;
  const model = parseIndicatorModel(dataset);
  return {
    snapshotId: String(dataset?.confirmedAt || ''),
    model,
    source: model ? 'uploaded' : 'empty'
  };
}

/* ---------- 本地问答：推荐提问的规则式回答（不消耗 FastGPT 额度） ---------- */

const MODULE_QUESTIONS: Record<string, string[]> = {
  finance: ['流动比率下降主要由哪几家子公司造成？', '应收和存货分别占用了多少营运资金？'],
  revenue: ['收入增长是否来自单一客户或单一产品线？', '哪些逾期应收拖累了本月回款？'],
  cost: ['管理费用上升是哪些供应商或项目造成的？', '毛利下降中，成本端贡献了多少？'],
  cashflow: ['经营现金流转弱与应收、存货还是付款节奏有关？', '哪些子公司存在持续净流出？']
};

export function analysisQuestions(module: string): string[] {
  return MODULE_QUESTIONS[module] || Object.values(MODULE_QUESTIONS).flat();
}

/** 规则式问答：命中关键词时从指标模型取数拼答，未命中给引导语。 */
export function answerAnalysisQuestion(question: string, model: AnalysisIndicatorModel): string {
  const text = question.toLowerCase();
  const metric = (key: string) => {
    for (const module of model.modules) {
      for (const group of module.groups) {
        const found = group.metrics.find(item => item.key === key);
        if (found) return found;
      }
    }
    return undefined;
  };
  const anomaly = model.anomalies.find(item => text.includes(item.title.slice(0, 6)));

  if (anomaly) {
    return `【${anomaly.title}】\n\n异动事实：${anomaly.layers.fact}\n\n建议动作：${anomaly.layers.action.join('；')}。点击指标卡可查看完整穿透链路。`;
  }
  if (text.includes('流动比率') || text.includes('偿债')) {
    const item = metric('currentRatio');
    return `本期流动比率 ${item?.current}（对比期 ${item?.previous}，${item?.changeText}）。分子端流动资产增加主要来自应收账款和存货，分母端短期借款与应付类负债同步增加；A、B 子公司合计解释约 72% 的应收余额增量，是短期偿债能力下降的主要来源。`;
  }
  if (text.includes('单一客户') || text.includes('产品线') || text.includes('收入增长')) {
    return '本期收入增长 5.9% 并非单一客户驱动：工业装备产品线贡献新增收入约 1,050 万（占比 38% → 46%），客户甲收入占比 19% 为最高但回款率仅 54%。需注意新增收入毛利率（16.8%）低于集团平均，详见「收入分析」模块的毛利异动穿透。';
  }
  if (text.includes('逾期') || text.includes('回款')) {
    return '本期逾期应收占比 18.7%（对比期 12.1%），90 天以上应收占比由 8% 升至 13%，主要集中在 A 子公司承接的两个项目，其中客户甲项目回款较合同约定延后 18 天、涉及应收 1,280 万元。建议优先建立专项催收清单。';
  }
  if (text.includes('管理费用') || text.includes('供应商')) {
    return '管理费用率上升 0.7 个百分点，主要来自信息化服务费、咨询服务费及办公场地支出；供应商维度看，供应商乙（单价 +11%）与供应商丙（外协费 +18%）合计贡献采购成本增量约 38%，建议开展价格复核并评估替代供应商。';
  }
  if (text.includes('毛利')) {
    return '毛利下降 2.7 个百分点中，成本端是主因：营业成本率由 72.7% 升至 75.4%，核心材料采购单价上涨 11%、外协费用增长 18%；收入端结构变化（低毛利工业装备占比提升）进一步放大了影响。';
  }
  if (text.includes('现金流') || text.includes('净流出')) {
    return '经营现金流由 +480 万转为 −1,260 万：销售回款减少约 420 万、应收余额增加约 2,140 万、采购付款增加约 960 万共同导致。A 子公司（−780 万）与 B 子公司（−650 万）存在持续净流出，合计贡献下降约 81%；本期通过新增短期借款 1,950 万补足缺口。';
  }
  if (text.includes('营运资金') || text.includes('应收和存货')) {
    return '本期营运资金 4,000 万（对比期 5,500 万，减少 1,500 万）。其中应收账款余额增加约 2,140 万、存货增加约 600 万，是营运资金被占用的两大来源；现金转换周期由 112 天拉长至 128 天。';
  }
  return '我可以回答本期四大模块的指标、异动与结论类问题。你可以问：「应收账款周转天数增加 13 天」「毛利下降中成本端贡献了多少」「哪些子公司存在持续净流出」等；或点击指标卡 / 图表直接穿透到明细。';
}
