// 上传审阅页机器人动作：Markdown 渲染、AI 字段对齐、问答和上下文。

import { sanitizeRichHtml } from '../../utils/html';
import type { BotRuntimeLike } from '../../types/bot';
import type { UnmappedField } from './upload-review-annotation-actions';
import type { DecodedDocumentResult, DecodedFieldResult } from './upload-review-state';

interface BotSheetInfo {
  file?: { fileName?: string };
  sheet?: { sheetName?: string };
}

interface BotActionsDeps {
  runAutoAlignForActiveTable: (options: {
    source: string;
    runtime?: BotRuntimeLike;
  }) => Promise<unknown> | unknown;
  answerLocalGuideQuestion: (text: string) => string;
  createStreamingGuideMessage: (
    runtime?: BotRuntimeLike
  ) => (chunk: string) => void;
  callGuideQuestionStream: (
    text: string,
    onText: (chunk: string) => void
  ) => Promise<unknown>;
  listUnmappedFields: () => UnmappedField[];
  getActiveSheetInfo: () => BotSheetInfo;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error || '未知错误');
}

/**
 * 字段归一完成摘要：基于已验证 field schema 解码结果（与页面状态同源）。
 * 统计口径：回填 = 已匹配 + 忽略；待确认 = 未匹配 / 低置信 / reviewFields；忽略单独列出。
 */
export function summarizeFieldAlignment(decoded: DecodedFieldResult | null | undefined): string {
  if (!decoded) return '已完成当前表格字段归一。';
  const { applied, review, ignore } = decoded.counts;
  const parts = [`AI 回填 ${applied} 列`];
  if (review) parts.push(`待确认 ${review} 列`);
  if (ignore) parts.push(`忽略 ${ignore} 列`);
  return `已完成当前表格字段归一：${parts.join('，')}。`;
}

/**
 * 文档要素提取完成摘要：按 Section 渐进汇报（保留 sectionId 定位，禁止全局汇总）。
 * 每个 Section 独立统计识别/待确认；未归属 Section 的字段单独提示人工核对。
 */
export function summarizeDocumentSections(decoded: DecodedDocumentResult | null | undefined): string {
  if (!decoded) return '已完成当前文档的 Section 要素提取。';
  const sections = decoded.sections.filter(section => section.fields.length);
  if (!sections.length && !decoded.unscoped.length) {
    return '已完成当前文档的 Section 要素提取：未识别到文档要素。';
  }
  const parts = ['已完成当前文档的 Section 要素提取：'];
  sections.forEach(section => {
    parts.push(`· 「${section.title}」：识别 ${section.filledCount} 条${section.reviewCount ? `，待确认 ${section.reviewCount} 条` : ''}`);
  });
  if (decoded.unscoped.length) {
    parts.push(`· 另有 ${decoded.unscoped.length} 条未归属 Section，请人工核对。`);
  }
  return parts.join('\n');
}

export function createUploadReviewBotActions(deps: BotActionsDeps) {
  if (!deps) throw new Error('缺少上传审阅机器人依赖对象');

  function escapeHtml(text = ''): string {
    return String(text)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function renderGuideMarkdown(text = ''): string {
    if (window.marked) return sanitizeRichHtml(window.marked.parse(String(text || '')));
    const lines = String(text).replace(/\r\n/g, '\n').split('\n');
    return lines.map(raw => {
      const line = escapeHtml(raw.trimEnd())
        .replace(/`([^`]+)`/g, '<code>$1</code>')
        .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
      if (!line.trim()) return '<br>';
      const heading = line.match(/^#{1,4}\s+(.+)$/);
      if (heading) return `<span class="md-heading">${heading[1]}</span>`;
      const bullet = line.match(/^[-*]\s+(.+)$/);
      if (bullet) return `<span class="md-list">• ${bullet[1]}</span>`;
      return `${line}<br>`;
    }).join('');
  }

  function appendGuideMessage(text: string, role = ''): void {
    const runtime = window.uploadReviewBotRuntime;
    if (!runtime) return;
    const type = role === 'user' ? 'user' : 'bot';
    const msg = runtime.appendMessage(text, type);
    if (type === 'bot') msg.innerHTML = renderGuideMarkdown(text);
  }

  async function runBotAutoAlign(runtime = window.uploadReviewBotRuntime): Promise<unknown> {
    return deps.runAutoAlignForActiveTable({ source: 'manual', runtime });
  }

  async function sendUploadReviewBotQuestion(
    text: string,
    { runtime = window.uploadReviewBotRuntime }: { runtime?: BotRuntimeLike } = {}
  ): Promise<{ answer: string } | null> {
    const localAnswer = deps.answerLocalGuideQuestion(text);
    if (localAnswer) {
      runtime?.appendMessage(localAnswer, 'bot');
      return { answer: localAnswer };
    }
    const appendStream = deps.createStreamingGuideMessage(runtime);
    try {
      await deps.callGuideQuestionStream(text, appendStream);
    } catch (error) {
      appendStream(`助手暂时无法回答：${errorMessage(error)}`);
    }
    return null;
  }

  function listUnmappedFieldsAnswer(): string {
    const fields = deps.listUnmappedFields();
    if (!fields.length) return '当前表格没有发现未标注或待确认字段。';
    return `当前表格有 ${fields.length} 个字段未标注或需确认：\n${fields.map(item => (
      `${item.index + 1}. ${item.header}（${item.unmapped ? '未标注' : '需确认'}${item.key ? `，当前：${item.key}` : ''}）`
    )).join('\n')}`;
  }

  function getBotContext(): Record<string, unknown> {
    const { file, sheet } = deps.getActiveSheetInfo();
    return {
      page: 'upload-review',
      activeFileName: file?.fileName || '',
      activeSheetName: sheet?.sheetName || '',
      unmappedFields: deps.listUnmappedFields()
    };
  }

  return {
    renderGuideMarkdown,
    appendGuideMessage,
    runBotAutoAlign,
    sendUploadReviewBotQuestion,
    listUnmappedFieldsAnswer,
    getBotContext,
    // 基于已验证解码结果的摘要消息（供宿主在解码完成后生成同一来源的机器人消息）。
    summarizeFieldAlignment,
    summarizeDocumentSections
  };
}
