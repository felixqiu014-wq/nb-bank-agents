<template>
  <section class="panel analysis-conclusion" aria-label="分析结论">
    <div class="section-head">
      <div>
        <h2>分析结论</h2>
        <p>由 AI 基于已确认数据和当前口径生成 · 可复制 / 导出</p>
      </div>
      <div class="chart-toolbar">
        <button class="ghost-btn" type="button" @click="copyAll">复制全文</button>
        <button class="primary-btn" type="button" @click="exportWord">一键导出 Word 报告</button>
      </div>
    </div>

    <div class="conclusion-body">
      <section class="conclusion-block">
        <h3>综合结论</h3>
        <p v-for="paragraph in conclusions?.overall || []" :key="paragraph">{{ paragraph }}</p>
      </section>

      <section class="conclusion-block">
        <h3>优化建议</h3>
        <ol class="conclusion-suggestions">
          <li v-for="item in conclusions?.suggestions || []" :key="item.priority">{{ item.text }}</li>
        </ol>
      </section>

    <section class="conclusion-block">
      <h3>潜在风险预警</h3>
      <div class="conclusion-risk-table-wrap">
        <table class="ledger-table conclusion-risk-table">
          <thead><tr><th>风险等级</th><th>风险事项</th><th>触发事实</th><th>建议关注动作</th></tr></thead>
          <tbody>
            <tr v-for="risk in conclusions?.risks || []" :key="risk.title">
              <td class="cell-center"><span class="risk-level" :class="riskLevelClass(risk.level)">{{ risk.level }}</span></td>
              <td class="cell-center">{{ risk.title }}</td>
              <td>{{ risk.fact }}</td>
              <td>{{ risk.action }}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import type { AnalysisModule, AnalysisStore } from '../../types/business-analysis';

const props = defineProps<{ store: AnalysisStore; tick?: number }>();
const emit = defineEmits<{ toast: [message: string] }>();

const model = computed(() => {
  void props.tick;
  return props.store.getState().model;
});
const conclusions = computed(() => model.value?.conclusions);

function riskLevelClass(level: string): string {
  if (level === '高') return 'is-high';
  if (level === '中') return 'is-mid';
  return 'is-pending';
}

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
    `生成时间： ${new Date().toLocaleString('zh-CN')}`,
    '说明： 本报告基于已上传财务报表、总账/明细账、银行流水、销售及采购明细等资料生成。集团内部资金池归集及内部往来已单独标识，不计入对外经营现金流判断。',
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
  parts.push('报告生成说明： 本报告仅覆盖用户选定的集团/子公司口径、本期及对比期间。每项指标、图表和异动结论均可在系统中回溯至对应的公式、数据来源、子公司、项目、客户/供应商及原始资料。');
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
