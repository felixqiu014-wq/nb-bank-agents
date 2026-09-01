// 融资报告 composable：统一报告生成、AI 改写草案、人工采纳、导出和生命周期。

import { ref, nextTick, type Ref } from 'vue';
import { buildFinancingAiContext } from '../../services/financing/financing-ai-context';
import { buildFinancingReportText } from '../../services/financing/financing-use-cases';
import type { FinancingStore } from '../../types/financing';

interface FinancingModalState {
  reportModal: boolean;
  [key: string]: boolean;
}

interface FinancingReportOptions {
  store: FinancingStore;
  modalOpen: FinancingModalState;
  toast: (message: string) => void;
  getActiveLedger: () => string;
}

export interface FinancingReportController {
  reportReady: Ref<boolean>;
  reportInstruction: Ref<string>;
  reportPreview: Ref<string>;
  reportRunning: Ref<boolean>;
  reportSub: Ref<HTMLElement | null>;
  reportDoc: Ref<HTMLElement | null>;
  attachReportElements: (sub: HTMLElement | null, doc: HTMLElement | null) => void;
  detachReportElements: (sub: HTMLElement | null, doc: HTMLElement | null) => void;
  getBaseReportText: () => string;
  getReportText: () => string;
  renderReportText: (text: string) => void;
  runReportEdit: (instruction: unknown) => Promise<string>;
  runReportEditFromInput: () => Promise<void>;
  adoptReportEdit: () => void;
  cancelReportEdit: () => void;
  parseReportEditIntent: (text: unknown) => { type: 'edit-report'; instruction: string } | null;
  generateReport: () => void;
  exportWord: () => void;
  exportPdf: () => void;
  refreshAfterDataChange: () => void;
  dispose: () => void;
}

export function useFinancingReport({
  store,
  modalOpen,
  toast,
  getActiveLedger
}: FinancingReportOptions): FinancingReportController {
  const reportReady = ref(false);
  const reportInstruction = ref('');
  const reportPreview = ref('');
  const reportRunning = ref(false);
  const reportSub = ref<HTMLElement | null>(null);
  const reportDoc = ref<HTMLElement | null>(null);
  let reportEditAbortController: AbortController | null = null;
  let reportTimer: ReturnType<typeof setInterval> | null = null;

  function attachReportElements(sub: HTMLElement | null, doc: HTMLElement | null): void {
    reportSub.value = sub;
    reportDoc.value = doc;
  }

  function detachReportElements(sub: HTMLElement | null, doc: HTMLElement | null): void {
    if (reportSub.value === sub) reportSub.value = null;
    if (reportDoc.value === doc) reportDoc.value = null;
  }

  function getBaseReportText(): string {
    return buildFinancingReportText(store);
  }

  function getReportText(): string {
    return store.getReportDraft() || getBaseReportText();
  }

  function renderReportText(value: string): void {
    const doc = reportDoc.value;
    if (!doc) return;
    doc.textContent = value;
    const body = doc.parentElement;
    if (body) body.scrollTop = body.scrollHeight;
  }

  async function runReportEdit(instruction: unknown): Promise<string> {
    const request = String(instruction || '').trim();
    if (!request) return '请先输入报告修改指令';
    const currentReport = getReportText();
    if (!currentReport.trim()) return '当前没有可修改的融资报告';

    reportInstruction.value = request;
    reportPreview.value = '';
    reportRunning.value = true;
    if (reportSub.value) reportSub.value.textContent = 'AI 修改草案生成中…';
    reportEditAbortController?.abort();
    const controller = new AbortController();
    reportEditAbortController = controller;
    let accumulated = '';

    try {
      if (controller.signal.aborted) return '已取消 AI 报告修改，原报告未发生变化。';
      // 报告 AI 只在用户主动发起改写时加载，普通融资看板不承担该服务依赖。
      const { streamFinancingReportEdit } = await import('../../services/financing/financing-report-edit');
      if (controller.signal.aborted) return '已取消 AI 报告修改，原报告未发生变化。';
      const answer = await streamFinancingReportEdit({
        instruction: request,
        report: currentReport,
        context: buildFinancingAiContext(store, getActiveLedger())
      }, (_delta, next) => {
        if (controller.signal.aborted) return;
        accumulated = next;
        reportPreview.value = next;
        renderReportText(next);
      }, controller.signal);
      reportPreview.value = answer || accumulated;
      renderReportText(reportPreview.value || currentReport);
      if (reportSub.value) reportSub.value.textContent = 'AI 已生成修改草案 · 尚未采纳';
      return 'AI 修改草案已生成，请在报告窗口点击「采纳 AI 修改」确认写回。';
    } catch (error) {
      if (controller.signal.aborted) return '已取消 AI 报告修改，原报告未发生变化。';
      reportPreview.value = '';
      renderReportText(currentReport);
      if (reportSub.value) reportSub.value.textContent = '报告草案生成失败 · 原报告未改变';
      return `AI 报告修改失败：${error instanceof Error ? error.message : String(error)}`;
    } finally {
      reportRunning.value = false;
      if (reportEditAbortController === controller) reportEditAbortController = null;
    }
  }

  async function runReportEditFromInput(): Promise<void> {
    const message = await runReportEdit(reportInstruction.value);
    if (message.startsWith('AI 修改草案已生成')) toast(message);
    else if (message !== '请先输入报告修改指令') toast(message);
  }

  function adoptReportEdit(): void {
    const draft = reportPreview.value.trim();
    if (!draft) return;
    store.setReportDraft(draft);
    reportPreview.value = '';
    reportReady.value = true;
    if (reportSub.value) reportSub.value.textContent = 'AI 修改已采纳 · 已保存到当前快照';
    renderReportText(draft);
    toast('AI 报告修改已采纳并保存，刷新页面后仍可恢复');
  }

  function cancelReportEdit(): void {
    reportEditAbortController?.abort();
    reportEditAbortController = null;
    if (reportTimer) {
      clearInterval(reportTimer);
      reportTimer = null;
    }
    reportRunning.value = false;
    reportPreview.value = '';
    reportInstruction.value = '';
    renderReportText(getReportText());
  }

  function parseReportEditIntent(text: unknown): { type: 'edit-report'; instruction: string } | null {
    const value = String(text || '').trim();
    if (!/(报告|报告内容)/.test(value)
      || !/(修改|改写|润色|补充|删除|更保守|更简洁|调整)/.test(value)) return null;
    return { type: 'edit-report', instruction: value };
  }

  async function generateReport(): Promise<void> {
    cancelReportEdit();
    modalOpen.reportModal = true;
    // 模态 v-if 挂载是异步的：reportDoc 需等子组件 onMounted(attachReportElements) 后才可用，
    // 首次点击必须等待挂载完成再读取 DOM，否则流式生成逻辑会被提前 return 跳过。
    if (!reportDoc.value) await nextTick();
    const doc = reportDoc.value;
    if (!doc) return;
    doc.textContent = '';
    doc.classList.add('typing-caret');
    if (reportSub.value) reportSub.value.textContent = '系统默认模版 · 流式生成中…';
    reportReady.value = false;
    const reportText = getBaseReportText();
    let index = 0;
    reportTimer = setInterval(() => {
      index += 6;
      doc.textContent = reportText.slice(0, index);
      const body = doc.parentElement;
      if (body) body.scrollTop = body.scrollHeight;
      if (index >= reportText.length) {
        if (reportTimer) clearInterval(reportTimer);
        reportTimer = null;
        doc.classList.remove('typing-caret');
        store.setReportDraft(reportText);
        if (reportSub.value) reportSub.value.textContent = '系统默认模版 · 已生成并保存';
        reportReady.value = true;
      }
    }, 28);
  }

  function exportWord(): void {
    const reportText = getReportText();
    const html = `<html xmlns:w="urn:schemas-microsoft-com:office:word"><head><meta charset="utf-8"></head><body><pre style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,'Helvetica Neue',Arial,'Noto Sans','PingFang SC','Hiragino Sans GB','Microsoft YaHei',sans-serif;font-size:12pt;line-height:1.8">${escapeHtml(reportText)}</pre></body></html>`;
    const blob = new Blob(['﻿' + html], { type: 'application/msword' });
    const anchor = document.createElement('a');
    anchor.href = URL.createObjectURL(blob);
    anchor.download = '融资管理报告.doc';
    anchor.click();
    URL.revokeObjectURL(anchor.href);
    toast('报告已导出 Word');
  }

  function refreshAfterDataChange(): void {
    if (!modalOpen.reportModal || reportRunning.value || store.getReportDraft()) return;
    reportReady.value = false;
    if (reportSub.value) reportSub.value.textContent = '数据已更新 · 请重新生成报告';
    renderReportText(getBaseReportText());
  }

  function exportPdf(): void {
    const win = window.open('', '_blank');
    if (!win) {
      toast('请允许弹出窗口后重试');
      return;
    }
    win.document.write(`<html><head><meta charset="utf-8"><title>融资管理报告</title>
      <style>body{font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,'Helvetica Neue',Arial,'Noto Sans','PingFang SC','Hiragino Sans GB','Microsoft YaHei',sans-serif;padding:48px;font-size:12pt;line-height:1.9;color:#222735}pre{white-space:pre-wrap;font-family:inherit;margin:0}h1{font-size:16pt;margin:0 0 18px}</style>
      </head><body><pre>${escapeHtml(getReportText())}</pre></body></html>`);
    win.document.close();
    win.focus();
    setTimeout(() => win.print(), 350);
    toast('已打开打印视图，选择「另存为 PDF」即可');
  }

  function dispose(): void {
    cancelReportEdit();
  }

  return {
    reportReady,
    reportInstruction,
    reportPreview,
    reportRunning,
    reportSub,
    reportDoc,
    attachReportElements,
    detachReportElements,
    getBaseReportText,
    getReportText,
    renderReportText,
    runReportEdit,
    runReportEditFromInput,
    adoptReportEdit,
    cancelReportEdit,
    parseReportEditIntent,
    generateReport,
    exportWord,
    exportPdf,
    refreshAfterDataChange,
    dispose
  };
}

function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
