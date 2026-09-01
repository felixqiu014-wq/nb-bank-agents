// 申请辅助审核 · 报告导出：Word/PDF 模板渲染与下载。
// 纯 DOM/模板逻辑，自 AuditView 下沉（代码量审查报告疑点 1），与 View 解耦后可单测。

import type { Ref } from 'vue';
import { SCENARIOS, type AuditSceneKey } from '../services/audit/audit-data';
import type { AuditReviewConfirmation } from '../services/audit/audit-review-session';
import { buildReportHtml, exportAnnotations, reportParas } from '../services/audit/audit-domain';
import { sanitizeDomTemplateHtml, sanitizeTableSectionHtml } from './html';

export interface AuditReportExportOptions {
  reportPreview: Ref<HTMLElement | null>;
  confirmed: Ref<boolean>;
  confirmation: Ref<AuditReviewConfirmation | null>;
  currentScene: Ref<AuditSceneKey>;
  pendingDocText: Ref<string>;
  toast: (message: string) => void;
}

export interface AuditReportExportController {
  renderReportPreview: () => void;
  exportWord: () => void;
  exportPdf: () => void;
}

/** 场景键守卫：合法场景键才允许进入导出模板。 */
export function isAuditSceneKey(value: string): value is AuditSceneKey {
  return value in SCENARIOS;
}

function escapeHtml(s: unknown): string {
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function createAuditReportExport({
  reportPreview,
  confirmed,
  confirmation,
  currentScene,
  pendingDocText,
  toast
}: AuditReportExportOptions): AuditReportExportController {
  /** 将已确认快照渲染到隐藏宿主，供 Word/PDF 导出读取。 */
  function renderReportPreview(): void {
    const snapshot = confirmation.value;
    if (!confirmed.value || !snapshot || !reportPreview.value) {
      toast('请先确认审核结论，再进入导出步骤');
      return;
    }
    const sceneKey = isAuditSceneKey(snapshot.scene) ? snapshot.scene : currentScene.value;
    const sc = SCENARIOS[sceneKey];
    if (!snapshot.reportHtml) {
      const paras = reportParas(pendingDocText.value, []);
      const annotations = exportAnnotations(snapshot.conclusions);
      snapshot.reportHtml = buildReportHtml(sc, paras, annotations, snapshot.overall);
    }
    reportPreview.value.innerHTML = sanitizeDomTemplateHtml(snapshot.reportHtml);
  }

  function buildWordExportHtml(): string {
    if (!reportPreview.value) return '';
    const clone = reportPreview.value.cloneNode(true) as HTMLElement;
    clone.querySelectorAll<HTMLElement>('.anno-para').forEach((para: HTMLElement) => {
      const text = para.querySelector<HTMLElement>('.ap-text')?.innerHTML || '';
      const bubble = para.querySelector<HTMLElement>('.anno-bubble')?.innerHTML || '';
      const table = document.createElement('table');
      table.setAttribute('class', 'anno-table');
      table.innerHTML = sanitizeTableSectionHtml(`<tr><td class="anno-text">${text}</td><td class="anno-bubble">${bubble}</td></tr>`, 'tbody');
      para.replaceWith(table);
    });
    return `<html xmlns:w="urn:schemas-microsoft-com:office:word"><head><meta charset="utf-8">
    <style>
      body { font-family: "Microsoft YaHei", "PingFang SC", sans-serif; font-size: 12pt; line-height: 2; color: #222735; }
      h1 { font-size: 16pt; text-align: center; } h4 { font-size: 12pt; }
      .rp-meta { text-align: center; color: #707684; font-size: 9pt; }
      .rp-opinion { background: #FFF4E5; padding: 8px 12px; }
      .anno-table { width: 100%; border-collapse: collapse; margin: 6px 0; }
      .anno-table td { vertical-align: top; padding: 4px 6px; }
      .anno-text { border-bottom: 1px dashed #CCCCCC; }
      .anno-bubble { width: 30%; background: #FFF7EC; border: 1px solid #FFB60A; font-size: 9pt; line-height: 1.6; }
      .anno-bubble small { color: #FF8503; font-size: 8pt; }
      .anno-mark { color: #FF8503; font-size: 8pt; }
      mark { background: #FFE8C7; }
      .anno-plain { margin: 6px 0; }
    </style></head><body>${clone.innerHTML}</body></html>`;
  }

  function exportWord(): void {
    if (!reportPreview.value?.innerHTML) renderReportPreview();
    const blob = new Blob(['﻿' + buildWordExportHtml()], { type: 'application/msword' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `${SCENARIOS[currentScene.value].name}审批意见报告.doc`;
    a.click();
    URL.revokeObjectURL(a.href);
    toast('报告已导出 Word（批注内嵌原文对应位置）');
  }

  function exportPdf(): void {
    if (!reportPreview.value?.innerHTML) renderReportPreview();
    const win = window.open('', '_blank');
    if (!win) { toast('请允许弹出窗口后重试'); return; }
    win.document.write(`<html><head><meta charset="utf-8"><title>${escapeHtml(SCENARIOS[currentScene.value].name)}审批意见报告</title>
    <style>
      body { font-family: "Microsoft YaHei", "PingFang SC", sans-serif; padding: 40px; font-size: 12pt; line-height: 2; color: #222735; }
      h1 { font-size: 16pt; text-align: center; } .rp-meta { text-align: center; color: #707684; font-size: 9pt; }
      h4 { border-left: 3px solid #FF8503; padding-left: 8px; }
      .rp-opinion { background: #FFF4E5; padding: 8px 12px; }
      .anno-para { display: grid; grid-template-columns: 1fr 180px; gap: 12px; padding: 6px 0; }
      .anno-bubble { background: #FFF7EC; border: 1px solid #FFB60A; padding: 6px 8px; font-size: 9pt; line-height: 1.6; }
      .anno-bubble small { display: block; color: #FF8503; font-size: 8pt; }
      .anno-mark { color: #FF8503; font-size: 8pt; } mark { background: #FFE8C7; }
      .anno-plain { padding: 6px 0; }
    </style></head><body>${sanitizeDomTemplateHtml(reportPreview.value?.innerHTML || '')}</body></html>`);
    win.document.close();
    win.focus();
    setTimeout(() => win.print(), 350);
    toast('已打开打印视图，选择「另存为 PDF」即可');
  }

  return { renderReportPreview, exportWord, exportPdf };
}
