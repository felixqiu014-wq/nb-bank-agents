// 融资预警分析 composable：根据 Store 指标更新期限、健康度和分散度提示。

import type { Ref } from 'vue';
import type { FinancingStore } from '../../types/financing';

interface FinancingInsightsOptions {
  store: FinancingStore;
  termGrade: Ref<HTMLElement | null>;
  termText: Ref<HTMLElement | null>;
  healthGrade: Ref<HTMLElement | null>;
  healthText: Ref<HTMLElement | null>;
  diversificationGrade: Ref<HTMLElement | null>;
  diversificationText: Ref<HTMLElement | null>;
  riskAnalysisText: Ref<HTMLElement | null>;
}

export interface FinancingInsightsController {
  render: () => void;
}

export function useFinancingInsights({
  store,
  termGrade,
  termText,
  healthGrade,
  healthText,
  diversificationGrade,
  diversificationText,
  riskAnalysisText
}: FinancingInsightsOptions): FinancingInsightsController {
  function fmt(value: unknown): string {
    return Number(value || 0).toLocaleString('zh-CN');
  }

  function render(): void {
    const kpis = store.getKpis();
    const alerts = store.getAlerts();
    const exposure = store.getBankExposure();
    const principalRatio = kpis.totalOutstanding > 0
      ? alerts.totals.principal / kpis.totalOutstanding
      : null;
    const topExposure = exposure[0];
    const totalExposure = exposure.reduce((sum, row) => sum + row.used + row.remain, 0);
    const concentration = totalExposure > 0 && topExposure
      ? (topExposure.used + topExposure.remain) / totalExposure
      : null;
    const lpr = store.getLpr().current;
    const weightedRate = kpis.weightedCostRate;
    const hasRate = weightedRate > 0;
    const hasLpr = Boolean(lpr.y1 || lpr.y5);
    const termAttention = principalRatio != null && principalRatio >= 0.5;
    const concentrationAttention = concentration != null && concentration >= 0.3;

    if (termGrade.value) {
      termGrade.value.textContent = principalRatio == null ? '数据不足' : termAttention ? '关注 · 中' : '正常';
      termGrade.value.className = `ic-grade ${principalRatio == null ? '' : termAttention ? 'is-mid' : 'is-good'}`;
    }
    if (termText.value) {
      termText.value.textContent = principalRatio == null
        ? '缺少可识别的还款计划或存量余额，暂不计算期限集中度。'
        : `未来 90 天到期本金 ${fmt(alerts.totals.principal)} 万元，占存量融资 ${(principalRatio * 100).toFixed(1)}%；${termAttention ? '高于 50% 关注线，建议提前安排续贷或备付。' : '暂未超过 50% 关注线。'}`;
    }
    if (healthGrade.value) {
      healthGrade.value.textContent = hasRate ? '可跟踪' : '数据不足';
      healthGrade.value.className = `ic-grade ${hasRate ? 'is-good' : ''}`;
    }
    if (healthText.value) {
      healthText.value.textContent = hasRate
        ? `加权平均成本率 ${weightedRate.toFixed(2)}%；${hasLpr ? `当前 LPR 已加载（${lpr.date || '未注明生效日'}），可继续复核利差。` : '尚未上传 LPR 辅助资料，暂不计算利差。'}`
        : '缺少利率或余额字段，暂不计算加权成本率和利息覆盖能力。';
    }
    if (diversificationGrade.value) {
      diversificationGrade.value.textContent = concentration == null ? '数据不足' : concentrationAttention ? '关注 · 中' : '正常';
      diversificationGrade.value.className = `ic-grade ${concentration == null ? '' : concentrationAttention ? 'is-mid' : 'is-good'}`;
    }
    if (diversificationText.value) {
      diversificationText.value.textContent = concentration == null
        ? '暂无按机构归集的授信或融资敞口数据。'
        : `最大机构 ${topExposure.bank} 占机构敞口 ${(concentration * 100).toFixed(1)}%；${concentrationAttention ? '集中度偏高，建议关注机构分散。' : '机构敞口暂未超过 30% 集中度关注线。'}`;
    }
    if (riskAnalysisText.value) {
      const risks = [
        ...(termAttention ? [`未来 90 天到期本金占比 ${(principalRatio * 100).toFixed(1)}%`] : []),
        ...(concentrationAttention ? [`最大机构敞口占比 ${(concentration * 100).toFixed(1)}%`] : []),
        ...(!hasLpr ? ['LPR 辅助资料未加载'] : [])
      ];
      riskAnalysisText.value.textContent = risks.length
        ? `综合分析：当前存量融资 ${fmt(kpis.totalOutstanding)} 万元，主要关注项为${risks.join('、')}。请结合最新底表安排续贷、备付和机构额度复核。`
        : `综合分析：当前存量融资 ${fmt(kpis.totalOutstanding)} 万元，已加载数据暂未触发期限或机构集中度关注项。建议持续更新还款计划和 LPR 资料。`;
    }
  }

  return { render };
}
