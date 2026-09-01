// 预测页断言卡派生（FC-02/03）：把 computeRiskMetrics 的一段拼接文本拆成 3 张「结论+依据+置信度」断言卡。
// 纯函数（无响应式、无 window 依赖），供 ForecastView 与单测复用；
// 数据源复用 forecast-calc 已有派生（lowestText/gapDayText/lowDaysCount/eventCount）与 model.counts，不新增重复口径。
// 荧光笔高亮标记：hl 段映射 --brand-faint（历史册 .highlight 变体，评审 88）。

import { dstr, fmtWan, type ForecastRiskMetrics } from '../../services/forecast/forecast-calc';
import type { ForecastModel } from '../../services/forecast/forecast-types';

/** 结论分段：hl 标记的段以荧光笔高亮（关键数字）。 */
export interface AssertionSegment {
  t: string;
  hl?: boolean;
}

/** 置信度等级：confirmed=资料全部确认（--up 圆点） / partial=部分确认（--brand 圆点，评审 37 色点思路）。 */
export type AssertionConfidence = 'confirmed' | 'partial';

/** 断言卡结构（.assert-card 形态：结论行加粗 + 荧光笔数字 + 可展开依据 + 置信度圆点）。 */
export interface AssertionCard {
  key: 'water' | 'gap' | 'liquidity';
  no: number;
  title: string;
  conclusion: AssertionSegment[];
  /** 可展开依据行（.expand-btn +/− 折叠）。 */
  evidence: string[];
  confidence: { level: AssertionConfidence; label: string };
}

export interface AssertionInput {
  /** computeRiskMetrics 结果（renderMain 已算，直接复用）。 */
  risk: ForecastRiskMetrics;
  /** 资金安全线（元）。 */
  safeLine: number;
  model: ForecastModel | null;
  /** 银行余额占可用头寸比文本（renderSourceKpis 已算，如 '68.2%'）。 */
  bankShareText: string;
  /** 可用授信占可用头寸比文本。 */
  creditShareText: string;
}

/** 数据完整度：counts 六项（账户/应收/应付/票据/授信/事项）已确认项数。 */
export function dataCompleteCount(model: ForecastModel | null): number {
  const counts = model?.counts;
  if (!counts) return 0;
  return [counts.bankAccounts, counts.receivables, counts.payables, counts.bills, counts.credits, counts.events]
    .filter(value => value > 0).length;
}

/** 构建 3 张断言卡（综合水位 / 缺口风险 / 备付建议）。 */
export function buildAssertionCards(input: AssertionInput): AssertionCard[] {
  const { risk, safeLine, model } = input;
  const complete = dataCompleteCount(model);
  const confidenceLevel: AssertionConfidence = complete >= 6 ? 'confirmed' : 'partial';
  const confidenceLabel = model
    ? `数据完整度 ${complete}/6（账户/应收/应付/票据/授信/事项）`
    : '演示数据（未确认完整度）';

  // ① 综合水位：最低水位 + 出现日 + 安全线
  const waterCard: AssertionCard = {
    key: 'water',
    no: 1,
    title: '综合水位',
    conclusion: [
      { t: '预测期最低水位 ' },
      { t: risk.lowestText, hl: true },
      { t: `（${risk.gapDayText}），安全线 ` },
      { t: `${fmtWan(safeLine)} 万`, hl: true }
    ],
    evidence: [
      `最低水位出现日 ${risk.gapDayText}，当日底表依据可在「底表穿透」视图查看`,
      `安全线 = ${fmtWan(safeLine)} 万元（模型设定）`,
      `预测期共识别 ${risk.eventCount} 个现金流事项`
    ],
    confidence: { level: confidenceLevel, label: confidenceLabel }
  };

  // ② 缺口风险：低位持续期数 + 头寸结构
  const gapCard: AssertionCard = {
    key: 'gap',
    no: 2,
    title: '缺口风险',
    conclusion: [
      { t: '低水位（安全线六成以下）持续 ' },
      { t: risk.lowDaysText, hl: true },
      { t: '，银行余额占可用头寸 ' },
      { t: input.bankShareText, hl: true }
    ],
    evidence: [
      `低位持续口径：期末水位 < 安全线 × 60%（共 ${risk.lowDaysCount} 期）`,
      `可用授信占可用头寸 ${input.creditShareText}，授信缓冲越薄越依赖银行余额`
    ],
    confidence: { level: confidenceLevel, label: confidenceLabel }
  };

  // ③ 备付建议：可动用头寸 + 提用授信/贴现票据
  const liquidityCard: AssertionCard = {
    key: 'liquidity',
    no: 3,
    title: '备付建议',
    conclusion: [
      { t: '缺口日前可动用头寸约 ' },
      { t: `${fmtWan(model?.totalLiquidity ?? 0)} 万`, hl: true },
      { t: '，建议「提用授信 + 贴现票据」补足' }
    ],
    evidence: [
      `可动用头寸 = 银行余额 ${fmtWan(model?.bankBalance ?? 0)} 万 + 已批未提授信 ${fmtWan(model?.availableCredit ?? 0)} 万 + 票据存量 ${fmtWan(model?.billAssets ?? 0)} 万`,
      `最低水位日 ${risk.gapDayText} 前安排资金到位（${dstr(risk.lowestDate)}）`
    ],
    confidence: { level: confidenceLevel, label: confidenceLabel }
  };

  return [waterCard, gapCard, liquidityCard];
}
