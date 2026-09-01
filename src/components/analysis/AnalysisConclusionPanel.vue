<template>
  <section class="panel analysis-conclusion" aria-label="分析结论">
    <div class="section-head">
      <div>
        <h2>分析结论</h2>
        <p class="conclusion-note">基于当前确认数据与规则计算 · 可复制 / 导出</p>
      </div>
      <div class="chart-toolbar">
        <button class="ghost-btn" type="button" @click="copyAll">复制全文</button>
        <button class="primary-btn" type="button" @click="exportWord">一键导出 Word 报告</button>
      </div>
    </div>

    <!-- 结论/建议/风险统一由 AiResultCard 承载，避免同一结论重复渲染。
         内容走统一 content 单对象：业务模型 → AiResultContent 的映射由本面板 adapter 完成。 -->
    <div class="conclusion-body">
      <AiResultCard
        :component-key="COMPONENT_KEY"
        :result-id="RESULT_ID"
        variant="card"
        :stage="stage"
        :provenance="provenance"
        :content="cardContent"
      />
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import AiResultCard from '../ai/AiResultCard.vue';
import type { AiResultCardContent, AiResultItem, AiResultStage, Provenance } from '../../types/ai-result';
import type { AnalysisModule, AnalysisStore } from '../../types/business-analysis';

const props = defineProps<{ store: AnalysisStore; tick?: number }>();
const emit = defineEmits<{ toast: [message: string] }>();

const model = computed(() => {
  void props.tick;
  return props.store.getState().model;
});
const conclusions = computed(() => model.value?.conclusions);

/* ---------- AiResultCard 接入：消费当前确认数据的规则计算结果 ---------- */

const COMPONENT_KEY = 'ai.analysisInsight';
const RESULT_ID = 'analysis-conclusion-v1';

/** 结论由当前确认数据经规则计算产生，不伪装成外部 AI 结果。 */
const provenance: Provenance = {
  origin: 'rule',
  label: '规则分析',
  // 契约 §2.1：rule/mock 必须显式说明「非 AI 生成」；同时保留来源口径描述
  detail: '非 AI 生成 · 基于当前确认数据和经营分析规则计算',
  engine: 'analysis-derivations',
  streamed: false
};

/**
 * 结果先以待确认状态展示，确认/拒绝交互由 AiConfirmationGate 承载；本面板不写回底表快照。
 */
const stage: AiResultStage = { kind: 'done', gate: 'pending' };

/** 综合结论合并为 card 变体 summary（段落间以换行保留语义，内容完整）。 */
const summaryText = computed(() => (conclusions.value?.overall || []).join('\n'));

/** 风险等级 → AiResultItem.level（card 变体徽标：error=问题 / warn=风险 / info=提示）。 */
function riskLevelToItem(level: string): AiResultItem['level'] {
  if (level === '高') return 'error';
  if (level === '中') return 'warn';
  return 'info';
}

/**
 * 建议 + 风险 → 结构化 items（契约 §3.2 AiResultItem）。
 * 优化建议：level=info，title=「优化建议 N」；风险：level 按等级映射，
 * title 保留原文等级（【高】【中】【待确认】），text=触发事实，action=建议关注动作。
 * 一次渲染、无重复区块。
 */
const cardItems = computed<AiResultItem[]>(() => {
  const c = conclusions.value;
  if (!c) return [];
  const items: AiResultItem[] = [];
  c.suggestions.forEach((item, index) => {
    items.push({
      id: `suggestion-${item.priority}-${index}`,
      level: 'info',
      title: `优化建议 ${item.priority}`,
      text: item.text
    });
  });
  c.risks.forEach((risk, index) => {
    items.push({
      id: `risk-${index}-${risk.title}`,
      level: riskLevelToItem(risk.level),
      title: `【${risk.level}】${risk.title}`,
      text: risk.fact,
      action: risk.action
    });
  });
  return items;
});

/**
 * 业务模型 → content mapper（契约 §3.7.4：宿主 adapter 职责，组件不感知业务模型）。
 * AnalysisConclusions → AiResultCardContent(card)：
 * summary=综合结论（段落换行保留语义）、items=优化建议 + 风险（level 映射）、
 * title 由 content 统一承载。输入为只读结论数据，不改变业务数据回流（本面板不写 Store）。
 */
const cardContent = computed<AiResultCardContent>(() => ({
  variant: 'card',
  title: '结论概览',
  summary: summaryText.value,
  items: cardItems.value
}));

function metricLine(module: AnalysisModule): string[] {
  const lines: string[] = [];
  module.groups.forEach(group => {
    group.metrics.forEach(metric => {
      const current = metric.current == null ? '--' : `${metric.current.toLocaleString('zh-CN')}${metric.unit}`;
      const previous = metric.previous == null ? '--' : `${metric.previous.toLocaleString('zh-CN')}${metric.unit}`;
      lines.push(`  ${metric.label}：本期 ${current}｜对比期 ${previous}｜变化 ${metric.changeText}｜${metric.reading}`);
    });
  });
  return lines;
}

/** 按 PRD 附录三结构生成 Word 报告全文。 */
function buildReportText(): string {
  const value = model.value;
  if (!value) return '';
  const { periods } = value;
  const parts: string[] = [
    'XX 集团经营分析报告',
    '',
    `分析口径： ${value.entities.find(item => item.id === props.store.getState().scope)?.name || '集团合并口径'}`,
    `分析期间： ${periods.current.label}`,
    `对比期间： ${periods.previous.label}（${periods.relation}）`,
    `数据完整度： ${value.completeness.level}`,
    '数据来源：当前确认数据 + 经营分析规则',
    `生成时间： ${new Date().toLocaleString('zh-CN')}`,
    '说明：本报告基于当前确认数据生成，集团内部资金池归集及内部往来已单独标识，不计入对外经营现金流判断。',
    ''
  ];
  const moduleNames: Record<string, string> = { finance: '一、财务指标分析', revenue: '二、收入分析', cost: '三、成本分析', cashflow: '四、现金流分析' };
  value.modules.forEach((module, moduleIndex) => {
    parts.push(moduleNames[module.key] || module.label);
    parts.push('');
    parts.push(`${moduleIndex + 1}.1 核心指标概览`);
    parts.push(...metricLine(module));
    parts.push('');
    parts.push(`${moduleIndex + 1}.2 图表分析`);
    (value.charts[module.key] || []).forEach((chart, chartIndex) => {
      parts.push(`  图 ${chartIndex + 1}：${chart.title}`);
      parts.push(`  ${chart.insight}`);
      parts.push('');
    });
    const anomaly = value.anomalies.find(item => item.module === module.key);
    if (anomaly) {
      parts.push(`${moduleIndex + 1}.3 重点异动穿透：${anomaly.title}`);
      parts.push(`  ${anomaly.layers.fact}`);
      parts.push(`  ${anomaly.layers.evidence.join('；')}。`);
      parts.push(`  建议：${anomaly.layers.action.join('；')}。`);
      parts.push('');
    }
  });
  parts.push('五、综合结论');
  value.conclusions.overall.forEach(paragraph => parts.push(paragraph));
  parts.push('');
  parts.push('六、优化建议');
  value.conclusions.suggestions.forEach(item => parts.push(`${item.priority}、${item.text}`));
  parts.push('');
  parts.push('七、潜在风险预警');
  value.conclusions.risks.forEach(risk => parts.push(`【${risk.level}】${risk.title}：${risk.fact}。建议：${risk.action}。`));
  parts.push('');
  parts.push('报告生成说明：本报告覆盖用户选定的集团/子公司口径、本期及对比期间，数据来源为当前确认数据与经营分析规则。');
  return parts.join('\n');
}

function escapeHtml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

async function copyAll(): Promise<void> {
  try {
    await navigator.clipboard.writeText(buildReportText());
    emit('toast', '分析结论已复制到剪贴板');
  } catch {
    emit('toast', '复制失败，请检查浏览器剪贴板权限');
  }
}

function exportWord(): void {
  const html = `<html xmlns:w="urn:schemas-microsoft-com:office:word"><head><meta charset="utf-8"></head><body><pre style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,'Helvetica Neue',Arial,'PingFang SC','Microsoft YaHei',sans-serif;font-size:12pt;line-height:1.8">${escapeHtml(buildReportText())}</pre></body></html>`;
  const blob = new Blob(['﻿' + html], { type: 'application/msword' });
  const anchor = document.createElement('a');
  anchor.href = URL.createObjectURL(blob);
  anchor.download = '经营分析报告.doc';
  anchor.click();
  URL.revokeObjectURL(anchor.href);
  emit('toast', '经营分析报告已导出 Word');
}
</script>
