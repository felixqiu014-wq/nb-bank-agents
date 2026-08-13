// 上传审阅页机器人动作：Markdown 渲染、AI 字段对齐、问答和上下文。

import { sanitizeRichHtml } from '../../utils/html';
import type { BotRuntimeLike } from '../../types/bot';
import type { UnmappedField } from './upload-review-annotation-actions';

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
    getBotContext
  };
}
