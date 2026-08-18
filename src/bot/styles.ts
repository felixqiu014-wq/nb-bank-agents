// 机器人基础样式：暖橙主题，全量引用设计 token（system.css），不再自带硬编码色板。
// 视觉规范：暖白卡 + 暖色发丝线 + 亮橙主行动；floatingText 引导语已随模板一并移除。

const STYLE_ID = 'bot-runtime-base-style';

export function ensureBotStyles() {
  if (document.getElementById(STYLE_ID)) return;
  const style = document.createElement('style');
  style.id = STYLE_ID;
  style.textContent = `
    .bot-shell {
      position: fixed;
      right: 28px;
      bottom: 28px;
      z-index: var(--z-bot, 1100);
      pointer-events: none;
      font-family: var(--sans, -apple-system, "PingFang SC", sans-serif);
    }
    .bot-shell.bot-canvas-right { right: 26px; bottom: 26px; }

    /* ---------- 面板：暖白卡 + 暖线 + 暖基大阴影 ---------- */
    .bot-shell .bot-panel,
    .bot-shell .chat-panel {
      position: absolute;
      right: 0;
      bottom: 92px;
      width: min(392px, calc(100vw - 34px));
      height: min(620px, calc(100dvh - 128px));
      min-height: 360px;
      display: flex;
      flex-direction: column;
      overflow: hidden;
      border: 1px solid var(--line, rgba(42,36,28,.14));
      border-radius: var(--r-card, 8px);
      background: var(--glass-bg-strong, rgba(255,253,248,.94));
      backdrop-filter: var(--glass-blur, blur(14px));
      -webkit-backdrop-filter: var(--glass-blur, blur(14px));
      box-shadow: var(--elev-3, 0 32px 80px -24px rgba(42,36,28,.3));
      opacity: 0;
      visibility: hidden;
      transform: translateY(12px) scale(.98);
      transform-origin: right bottom;
      pointer-events: auto;
      transition: opacity .22s var(--expo, ease), transform .32s var(--spring, ease), visibility .22s ease;
    }
    .bot-shell.open .bot-panel,
    .bot-shell.open .chat-panel {
      opacity: 1;
      visibility: visible;
      transform: translateY(0) scale(1);
    }

    /* ---------- 头部 ---------- */
    .bot-shell .bot-head,
    .bot-shell .panel-head {
      min-height: 68px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 14px;
      padding: 14px 16px;
      border-bottom: 1px solid var(--line, rgba(42,36,28,.14));
      background: var(--paper-1, #fffdf9);
    }
    .bot-shell .bot-agent,
    .bot-shell .agent { display: flex; align-items: center; gap: 12px; min-width: 0; }
    .bot-shell .bot-avatar,
    .bot-shell .panel-logo,
    .bot-shell .bot-fab-avatar,
    .bot-shell .floating-logo {
      display: grid;
      place-items: center;
      flex: 0 0 auto;
      border-radius: 50%;
      background: var(--paper-1, #fffdf9);
      border: 1px solid var(--line-gold, rgba(255,133,3,.45));
      overflow: hidden;
      box-shadow: 0 6px 14px -6px rgba(255, 133, 3, .3);
    }
    .bot-shell .bot-avatar,
    .bot-shell .panel-logo { width: 44px; height: 44px; padding: 4px; }
    .bot-shell .bot-fab-avatar,
    .bot-shell .floating-logo { width: 56px; height: 56px; padding: 4px; }
    .bot-shell .bot-fab-avatar {
      position: absolute;
      right: 9px;
      top: 50%;
      transform: translateY(-50%);
      transition: transform .3s var(--expo, ease), box-shadow .3s var(--expo, ease);
    }
    .bot-shell img { width: 100%; height: 100%; object-fit: cover; border-radius: 50%; display: block; }
    .bot-shell h2 {
      margin: 0;
      color: var(--ink, #2a241c);
      font-family: var(--sans, sans-serif);
      font-size: 15px;
      line-height: 1.2;
      letter-spacing: .02em;
    }
    .bot-shell p { margin: 4px 0 0; color: var(--ink-mute, #8f8674); font-size: 12px; line-height: 1.4; }
    .bot-shell .close-btn {
      width: 32px;
      height: 32px;
      border: 1px solid var(--line, rgba(42,36,28,.14));
      border-radius: 50%;
      color: var(--ink-soft, #57503f);
      background: var(--paper, #faf6ef);
      cursor: pointer;
      font-size: 20px;
      line-height: 1;
      transition: color .2s var(--expo, ease), background .2s var(--expo, ease),
                  border-color .2s var(--expo, ease), transform .2s var(--expo, ease);
    }
    .bot-shell .close-btn:hover {
      color: var(--brand, #ff8503);
      border-color: var(--line-gold, rgba(255,133,3,.45));
      background: var(--brand-faint, rgba(255,133,3,.08));
      transform: rotate(90deg);
    }
    .bot-shell .close-btn:active { transform: rotate(90deg) scale(.92); }

    /* ---------- 消息区：暖纸底衬，AI 暖白气泡，用户浅橙气泡 ---------- */
    .bot-shell .bot-messages,
    .bot-shell .messages {
      flex: 1;
      min-height: 0;
      overflow: auto;
      display: flex;
      flex-direction: column;
      gap: 10px;
      padding: 16px;
      background: var(--paper, #faf6ef);
    }
    .bot-shell .msg {
      max-width: 88%;
      padding: 10px 12px;
      border-radius: 12px;
      font-size: 13px;
      line-height: 1.6;
      word-break: break-word;
      animation: botMsgIn .28s var(--expo, ease) both;
    }
    @keyframes botMsgIn { from { opacity: 0; transform: translateY(8px); } }
    .bot-shell .msg.bot {
      align-self: flex-start;
      color: var(--ink-2, #3d3529);
      background: var(--paper-1, #fffdf9);
      border: 1px solid var(--line, rgba(42,36,28,.14));
      border-top-left-radius: 3px;
    }
    .bot-shell .msg.user {
      align-self: flex-end;
      color: var(--ink, #2a241c);
      background: var(--brand-faint, rgba(255,133,3,.08));
      border: 1px solid var(--line-gold, rgba(255,133,3,.32));
      border-top-right-radius: 3px;
    }
    .bot-shell .typing i {
      display: inline-block;
      width: 5px;
      height: 5px;
      margin: 0 2px;
      border-radius: 50%;
      background: var(--brand, #ff8503);
      animation: botDot 1s infinite ease-in-out;
    }
    .bot-shell .typing i:nth-child(2) { animation-delay: .15s; }
    .bot-shell .typing i:nth-child(3) { animation-delay: .3s; }

    /* ---------- 快捷入口（消息内建议 + composer 上方 chips 共用） ---------- */
    .bot-shell .bot-quick-actions,
    .bot-shell .quick-actions,
    .bot-shell .bot-configured-suggestions {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
      margin-top: 2px;
    }
    .bot-shell .bot-suggestions { align-self: flex-start; max-width: 100%; margin: -2px 0 8px; padding-left: 4px; }
    .bot-shell .bot-suggestions-title {
      flex: 0 0 100%;
      color: var(--brand-deep, #b25e00);
      font-size: 11px;
      letter-spacing: .08em;
      margin-bottom: 1px;
    }
    .bot-shell .bot-suggestion-btn {
      opacity: 0;
      transform: translateY(4px);
      animation: botSuggestionIn .22s var(--expo, ease) forwards;
    }
    .bot-shell .bot-quick-actions button,
    .bot-shell .quick-actions button,
    .bot-shell .bot-configured-suggestions button {
      max-width: 100%;
      min-height: 32px;
      padding: 0 11px;
      border: 1px solid var(--line, rgba(42,36,28,.14));
      border-radius: var(--r-pill, 999px);
      color: var(--ink-soft, #57503f);
      background: var(--paper-1, #fffdf9);
      cursor: pointer;
      font-size: 12px;
      font-weight: 500;
      text-align: left;
      transition: color .18s var(--expo, ease), background .18s var(--expo, ease),
                  border-color .18s var(--expo, ease), transform .18s var(--expo, ease);
    }
    .bot-shell .bot-quick-actions button:hover,
    .bot-shell .quick-actions button:hover,
    .bot-shell .bot-configured-suggestions button:hover {
      border-color: var(--line-gold, rgba(255,133,3,.5));
      color: var(--brand, #ff8503);
      background: var(--brand-faint, rgba(255,133,3,.08));
      transform: translateY(-1px);
    }
    .bot-shell .bot-quick-actions button:active,
    .bot-shell .quick-actions button:active,
    .bot-shell .bot-configured-suggestions button:active { transform: translateY(0) scale(.97); }

    /* ---------- 工具栏 ---------- */
    .bot-shell .bot-toolbar {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
      padding: 10px 14px;
      border-bottom: 1px solid var(--line, rgba(42,36,28,.14));
      background: var(--paper-1, #fffdf9);
    }
    .bot-shell .bot-toolbar button {
      min-height: 30px;
      padding: 0 10px;
      border: 1px solid var(--line, rgba(42,36,28,.14));
      border-radius: var(--r-ctrl, 3px);
      color: var(--ink-soft, #57503f);
      background: var(--paper-1, #fffdf9);
      cursor: pointer;
      font-size: 12px;
      font-weight: 500;
      transition: color .18s var(--expo, ease), background .18s var(--expo, ease),
                  border-color .18s var(--expo, ease), transform .18s var(--expo, ease);
    }
    .bot-shell .bot-toolbar button:hover {
      border-color: var(--line-gold, rgba(255,133,3,.5));
      color: var(--brand, #ff8503);
      background: var(--brand-faint, rgba(255,133,3,.08));
      transform: translateY(-1px);
    }
    .bot-shell .bot-toolbar button:active { transform: translateY(0) scale(.97); }

    /* ---------- 输入区 ---------- */
    .bot-shell .bot-composer,
    .bot-shell .composer {
      display: flex;
      flex-wrap: wrap; /* 固化事件 chip 多时自动换行，输入框随之下移 */
      align-items: center;
      gap: 8px 10px;
      padding: 12px 10px;
      border-top: 1px solid var(--line, rgba(42,36,28,.14));
      background: var(--paper-1, #fffdf9);
    }
    .bot-shell .bot-composer input[type="text"],
    .bot-shell .composer input[type="text"] {
      flex: 1;
      min-width: 0;
      height: 42px;
      border: 1px solid var(--line, rgba(42,36,28,.14));
      border-radius: var(--r-ctrl, 3px);
      padding: 0 14px;
      outline: none;
      background: var(--paper-1, #fffdf9);
      color: var(--ink, #2a241c);
      font-size: 13px;
      transition: border-color .25s var(--expo, ease), box-shadow .25s var(--expo, ease);
    }
    .bot-shell .bot-composer input[type="text"]:focus,
    .bot-shell .composer input[type="text"]:focus {
      border-color: var(--brand, #ff8503);
      box-shadow: 0 0 0 3px rgba(255, 133, 3, .12);
    }
    .bot-shell .bot-composer input[type="text"]::placeholder,
    .bot-shell .composer input[type="text"]::placeholder { color: var(--ink-placeholder, #b8b0a0); }
    .bot-shell .send-btn {
      width: 46px;
      height: 42px;
      flex: 0 0 auto;
      border: 0;
      border-radius: var(--r-ctrl, 3px);
      background: linear-gradient(135deg, var(--brand-soft, #ffb60a), var(--brand, #ff8503));
      color: #fff;
      font-size: 15px;
      cursor: pointer;
      transition: transform .25s var(--expo, ease), filter .25s var(--expo, ease);
    }
    .bot-shell .send-btn:hover { transform: translateY(-1px); filter: brightness(1.06); }
    .bot-shell .send-btn:active { transform: translateY(0) scale(.96); }
    .bot-shell .upload-btn {
      width: 42px;
      height: 42px;
      flex: 0 0 auto;
      border: 1px solid var(--line, rgba(42,36,28,.14));
      border-radius: var(--r-ctrl, 3px);
      background: var(--paper-1, #fffdf9);
      color: var(--ink-mute, #8f8674);
      cursor: pointer;
      font-size: 17px;
      transition: border-color .18s var(--expo, ease), color .18s var(--expo, ease), transform .18s var(--expo, ease);
    }
    .bot-shell .upload-btn:hover {
      border-color: var(--brand, #ff8503);
      color: var(--brand, #ff8503);
      transform: translateY(-1px);
    }
    .bot-shell .upload-btn:active { transform: translateY(0) scale(.96); }

    /* ---------- FAB 与展开滑块 ---------- */
    .bot-shell .bot-slider {
      position: relative;
      z-index: 2;
      width: 76px;
      height: 76px;
      pointer-events: auto;
      transition: width .34s var(--expo, ease), background .24s ease, box-shadow .24s ease, border-radius .24s ease;
    }
    .bot-shell.open .bot-slider {
      width: 166px;
      height: 72px;
      border-radius: var(--r-pill, 999px);
      overflow: hidden;
      background: linear-gradient(180deg, rgba(255, 246, 236, .98), rgba(255, 235, 214, .98));
      box-shadow: 0 20px 48px rgba(255, 133, 3, .22), 0 0 0 1px rgba(255, 133, 3, .3) inset;
    }
    .bot-shell.open .bot-slider::before {
      content: '';
      position: absolute;
      inset: 6px;
      border-radius: inherit;
      border: 1px solid rgba(255, 255, 255, .74);
      pointer-events: none;
    }
    .bot-shell.assistant .bot-fab,
    .bot-shell.assistant .fab,
    .bot-shell .bot-fab,
    .bot-shell .fab {
      position: absolute;
      right: 0;
      top: 0;
      z-index: 3;
      width: 76px;
      height: 76px;
      padding: 0;
      border: 0;
      border-radius: 50%;
      overflow: visible;
      background: transparent;
      box-shadow: none;
      cursor: pointer;
      pointer-events: auto;
      display: block;
      transform: none;
      transition: transform .34s var(--expo, ease);
    }
    .bot-shell.assistant.open .bot-fab,
    .bot-shell.assistant.open .fab,
    .bot-shell.open .bot-fab,
    .bot-shell.open .fab { transform: translateX(-90px); }
    /* FAB 呼吸光圈 */
    .bot-shell .bot-fab::after,
    .bot-shell .fab::after {
      content: "";
      position: absolute;
      inset: 5px;
      border-radius: 50%;
      border: 1px solid rgba(255, 133, 3, .4);
      pointer-events: none;
      animation: fabPulse 2.8s ease-in-out infinite;
    }
    @keyframes fabPulse {
      0%, 100% { opacity: .9; transform: scale(1); }
      50% { opacity: .25; transform: scale(1.09); }
    }
    .bot-shell .bot-fab:hover .bot-fab-avatar { transform: translateY(-50%) scale(1.05); }
    .bot-shell .bot-slider-close {
      position: absolute;
      right: 7px;
      top: 7px;
      z-index: 2;
      width: 58px;
      height: 58px;
      border: 1px solid var(--line-gold, rgba(255,133,3,.45));
      border-radius: 50%;
      color: var(--ink-soft, #57503f);
      background: var(--paper-1, #fffdf9);
      box-shadow: var(--elev-2, 0 12px 32px -12px rgba(42,36,28,.16));
      cursor: pointer;
      font-size: 30px;
      line-height: 1;
      font-weight: 500;
      opacity: 0;
      transform: scale(.72);
      pointer-events: none;
      transition: opacity .2s ease .12s, transform .24s ease .1s, color .2s ease, background .2s ease;
    }
    .bot-shell.open .bot-slider-close {
      opacity: 1;
      transform: scale(1);
      pointer-events: auto;
    }
    .bot-shell .bot-slider-close:hover { color: var(--brand, #ff8503); background: var(--brand-faint, rgba(255,133,3,.08)); }

    @keyframes botDot { 0%, 70%, 100% { transform: translateY(0); opacity: .45; } 35% { transform: translateY(-3px); opacity: 1; } }
    @keyframes botSuggestionIn { to { opacity: 1; transform: translateY(0); } }

    /* ---------- Markdown 消息元件 ---------- */
    .bot-shell .msg.bot p,
    .bot-shell .msg.bot ul,
    .bot-shell .msg.bot ol { margin: 0 0 8px; }
    .bot-shell .msg.bot p:last-child,
    .bot-shell .msg.bot ul:last-child,
    .bot-shell .msg.bot ol:last-child { margin-bottom: 0; }
    .bot-shell .msg.bot table {
      width: 100%;
      border-collapse: collapse;
      margin: 8px 0;
      font-size: 12px;
    }
    .bot-shell .msg.bot th,
    .bot-shell .msg.bot td {
      padding: 6px;
      border: 1px solid var(--line, rgba(42,36,28,.14));
      text-align: left;
    }

    /* ---------- 意图确认卡：浅橙底 + 橙边 ---------- */
    .bot-shell .bot-intent-card {
      background: var(--brand-faint, rgba(255,133,3,.08));
      border: 1px solid var(--line-gold, rgba(255,133,3,.4));
    }
    .bot-shell .bot-intent-actions { display: flex; gap: 8px; margin-top: 10px; }
    .bot-shell .bot-intent-actions button {
      height: 30px;
      padding: 0 12px;
      border-radius: var(--r-ctrl, 3px);
      font-size: 12px;
      cursor: pointer;
      border: 1px solid var(--line, rgba(42,36,28,.14));
      background: var(--paper-1, #fffdf9);
      color: var(--ink-soft, #57503f);
      transition: color .18s var(--expo, ease), border-color .18s var(--expo, ease), transform .18s var(--expo, ease);
    }
    .bot-shell .bot-intent-actions button:hover {
      border-color: var(--brand, #ff8503);
      color: var(--brand, #ff8503);
      transform: translateY(-1px);
    }
    .bot-shell .bot-intent-actions button:active { transform: translateY(0) scale(.96); }
    .bot-shell .bot-intent-actions button[data-intent="ok"] {
      border-color: var(--brand, #ff8503);
      background: var(--brand, #ff8503);
      color: #fff;
    }
    .bot-shell .bot-intent-actions button[data-intent="ok"]:hover { filter: brightness(1.08); color: #fff; }

  `;
  document.head.appendChild(style);
}
