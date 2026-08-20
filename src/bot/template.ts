// 通用机器人视图模板：头像、标题、工具栏、快捷按钮均来自配置。
// 右下角漂浮引导语（floatingText）已废弃，不再渲染。

import { escapeHtml } from '../utils/text';
import type { BotConfig, BotQuickAction } from '../types/bot';
import { getPlatformAppearance } from '../domain/platform-appearance';

export function renderBotTemplate(config: BotConfig): string {
  const ui = config.ui;
  const robotLogo = getPlatformAppearance().robotLogo;
  const mode = token(ui.mode || 'popover');
  const placement = token(ui.placement || 'bottom-right');
  return `
    <aside class="assistant bot-shell bot-${mode} bot-${placement}" data-bot-id="${escapeHtml(config.id)}">
      <section class="chat-panel bot-panel">
        <div class="panel-head bot-head">
          <div class="agent bot-agent">
            <span class="panel-logo bot-avatar"><img src="${escapeHtml(robotLogo)}" alt="" /></span>
            <div><h2>${escapeHtml(ui.title || '智能助手')}</h2><p>${escapeHtml(ui.subtitle || '')}</p></div>
          </div>
        </div>
        ${renderToolbar(ui.toolbar || [])}
        <div class="messages bot-messages" data-bot-role="messages">
          <div class="msg bot" data-bot-role="welcome">${escapeHtml(ui.welcome || '您好，请问有什么可以帮您？')}</div>
        </div>
        <form class="composer bot-composer" data-bot-role="form">
          ${ui.upload ? '<input class="sr-only" type="file" multiple data-bot-role="fileInput" /><button class="upload-btn" type="button" data-bot-action="upload">＋</button>' : ''}
          <input data-bot-role="input" type="text" autocomplete="off" placeholder="${escapeHtml(ui.placeholder || '请输入问题')}" />
          <button class="send-btn" type="submit">➤</button>
        </form>
      </section>
      <div class="bot-slider">
        <button class="fab bot-fab" type="button" data-bot-action="toggle" aria-label="打开或收起助手">
          <span class="floating-logo bot-fab-avatar"><img src="${escapeHtml(robotLogo)}" alt="" /></span>
        </button>
        <button class="bot-slider-close" type="button" data-bot-action="close" aria-label="关闭助手">×</button>
      </div>
    </aside>
  `;
}

function renderToolbar(items: BotQuickAction[]): string {
  if (!items.length) return '';
  return `<div class="bot-toolbar">${items
    .map((item, index) => `<button type="button" data-bot-toolbar="${index}">${escapeHtml(item.label)}</button>`)
    .join('')}</div>`;
}

function token(value: string): string {
  return value.replace(/[^a-zA-Z0-9_-]/g, '') || 'default';
}
