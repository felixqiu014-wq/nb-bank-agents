// 机器人 Markdown 渲染。优先用 marked，没有则降级为安全文本。

import { sanitizeRichHtml } from '../utils/html';
import { escapeHtml } from '../utils/text';

export function renderBotMessage(text = '', { markdown = false }: { markdown?: boolean } = {}): string {
  if (markdown && window.marked) {
    return sanitizeRichHtml(window.marked.parse(String(text || '')));
  }
  return escapeHtml(text).replace(/\n/g, '<br>');
}
