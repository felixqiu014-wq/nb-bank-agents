// 通用机器人 Runtime：只负责 UI、消息、上传、动作分发和 FastGPT 调用。

import { renderBotTemplate } from './template';
import { renderBotMessage } from './markdown';
import { runBotAction } from './actions';
import { executeService } from '../registry/service-registry';
import {
  FASTGPT_CHAT_SERVICE,
  buildFastGPTContent
} from '../services/fastgpt/chat.service';
import { resolveFastGPTConfig } from '../services/fastgpt/config-loader';
import { formatFileSize } from '../utils/file';
import { ensureBotStyles } from './styles';
import type {
  BotAdapterLike,
  BotConfig,
  BotConfirmationOptions,
  BotQuickAction,
  BotRuntimeLike
} from '../types/bot';
import type { FastGPTChatResult, FastGPTConfig, FastGPTContent } from '../types/fastgpt';

interface BotRuntimeOptions {
  root: HTMLElement;
  config: BotConfig;
  adapter?: BotAdapterLike;
}

interface SendOptions {
  files?: File[];
}

interface QuickActionOptions {
  limit?: number;
}

/**
 * 机器人 DOM Runtime。
 *
 * 所有事件、延迟任务和请求都由实例持有，页面卸载时统一调用 destroy，
 * 避免 SPA 反复挂载后累积监听器或继续写入已经销毁的 DOM。
 */
export class BotRuntime implements BotRuntimeLike {
  readonly root: HTMLElement;
  readonly config: BotConfig;
  readonly adapter: BotAdapterLike;
  readonly fastgptConfig: FastGPTConfig;
  readonly chatServiceKey: string;

  pendingFiles: File[] = [];
  quickActionCursor = 0;
  shell: HTMLElement | null = null;
  messages: HTMLElement | null = null;
  form: HTMLFormElement | null = null;
  input: HTMLInputElement | null = null;
  fileInput: HTMLInputElement | null = null;

  private readonly suggestionTimers = new Set<number>();
  private readonly requests = new Set<AbortController>();
  private mounted = false;
  private destroyed = false;

  constructor({ root, config, adapter = {} }: BotRuntimeOptions) {
    this.root = root;
    this.config = config;
    this.adapter = adapter;
    this.fastgptConfig = resolveFastGPTConfig(config.transport?.configKey || 'FASTGPT_CONFIG', {
      stream: config.transport?.stream,
      detail: config.transport?.detail
    });
    this.chatServiceKey = config.transport?.serviceKey || FASTGPT_CHAT_SERVICE;
  }

  mount(): this {
    if (this.mounted) return this;
    this.destroyed = false;
    ensureBotStyles();
    this.root.innerHTML = renderBotTemplate(this.config);
    this.collectElements();
    this.bindEvents();
    this.mounted = true;
    this.appendSuggestedQuestions({ limit: this.config.ui.suggestionLimit || 3 });
    return this;
  }

  destroy(): void {
    if (this.mounted) {
      this.root.removeEventListener('click', this.handleRootClick);
      this.form?.removeEventListener('submit', this.handleSubmit);
      this.fileInput?.removeEventListener('change', this.handleFileChange);
    }
    this.suggestionTimers.forEach(timer => window.clearTimeout(timer));
    this.suggestionTimers.clear();
    this.requests.forEach(controller => controller.abort());
    this.requests.clear();
    this.pendingFiles = [];
    this.root.replaceChildren();
    this.shell = null;
    this.messages = null;
    this.form = null;
    this.input = null;
    this.fileInput = null;
    this.mounted = false;
    this.destroyed = true;
  }

  private collectElements(): void {
    this.shell = this.root.querySelector<HTMLElement>('.bot-shell');
    this.messages = this.root.querySelector<HTMLElement>('[data-bot-role="messages"]');
    this.form = this.root.querySelector<HTMLFormElement>('[data-bot-role="form"]');
    this.input = this.root.querySelector<HTMLInputElement>('[data-bot-role="input"]');
    this.fileInput = this.root.querySelector<HTMLInputElement>('[data-bot-role="fileInput"]');
  }

  private bindEvents(): void {
    this.root.addEventListener('click', this.handleRootClick);
    this.form?.addEventListener('submit', this.handleSubmit);
    this.fileInput?.addEventListener('change', this.handleFileChange);
  }

  private readonly handleRootClick = async (event: MouseEvent): Promise<void> => {
    const target = event.target;
    if (!(target instanceof Element)) return;

    const actionNode = target.closest<HTMLElement>('[data-bot-action]');
    if (actionNode && this.root.contains(actionNode)) {
      const action = actionNode.dataset.botAction;
      if (action === 'toggle') this.toggle();
      if (action === 'close') this.close();
      if (action === 'upload') this.fileInput?.click();
    }

    const quickNode = target.closest<HTMLElement>('[data-bot-quick]');
    if (quickNode && this.root.contains(quickNode)) {
      const index = Number(quickNode.dataset.botQuick);
      await this.runConfiguredAction(this.config.quickActions?.[index]);
    }

    const suggestionNode = target.closest<HTMLElement>('[data-bot-suggestion]');
    if (suggestionNode && this.root.contains(suggestionNode)) {
      const index = Number(suggestionNode.dataset.botSuggestion);
      const question = this.config.suggestedQuestions?.[index]?.trim();
      if (question) await this.sendSuggestedQuestion(question);
    }

    const toolbarNode = target.closest<HTMLElement>('[data-bot-toolbar]');
    if (toolbarNode && this.root.contains(toolbarNode)) {
      const index = Number(toolbarNode.dataset.botToolbar);
      await this.runConfiguredAction(this.config.ui.toolbar?.[index]);
    }
  };

  private readonly handleSubmit = (event: SubmitEvent): void => {
    event.preventDefault();
    void this.sendCurrentInput();
  };

  private readonly handleFileChange = (): void => {
    if (!this.fileInput) return;
    this.addFiles(Array.from(this.fileInput.files || []));
    this.fileInput.value = '';
  };

  open(): void {
    this.shell?.classList.add('open');
  }

  toggle(): void {
    this.shell?.classList.toggle('open');
  }

  close(): void {
    this.shell?.classList.remove('open');
  }

  appendMessage(text: string, type: 'bot' | 'user' = 'bot'): HTMLDivElement {
    const node = document.createElement('div');
    node.className = `msg ${type}`;
    if (type === 'bot') {
      node.innerHTML = renderBotMessage(text, { markdown: this.config.ui.markdown });
    } else {
      node.textContent = String(text || '');
    }
    this.messages?.appendChild(node);
    this.scrollMessages();
    return node;
  }

  requestConfirmation({
    description,
    confirmLabel = '确认执行',
    cancelLabel = '取消',
    onConfirm,
    onCancel
  }: BotConfirmationOptions): HTMLDivElement | null {
    if (!this.messages) return null;
    const card = document.createElement('div');
    card.className = 'msg bot bot-intent-card';
    const content = document.createElement('div');
    content.className = 'bot-intent-description';
    content.innerHTML = sanitizeIntentHtml(description || '确认执行该操作？');
    const actions = document.createElement('div');
    actions.className = 'bot-intent-actions';
    const confirm = createIntentButton(confirmLabel, 'ok');
    const cancel = createIntentButton(cancelLabel, 'cancel');
    actions.append(confirm, cancel);
    card.append(content, actions);
    this.messages.appendChild(card);
    this.scrollMessages();

    confirm.addEventListener('click', () => {
      card.remove();
      void Promise.resolve(onConfirm()).catch(error => {
        this.appendMessage(`操作执行失败：${errorMessage(error)}`, 'bot');
      });
    }, { once: true });
    cancel.addEventListener('click', () => {
      card.remove();
      onCancel?.();
      this.appendMessage('已取消该操作，数据未发生变化。', 'bot');
    }, { once: true });
    return card;
  }

  appendQuickActions({ limit = 3 }: QuickActionOptions = {}): HTMLDivElement | null {
    const actions = this.config.quickActions || [];
    if (!actions.length || !this.messages) return null;

    const visible: Array<BotQuickAction & { index: number }> = [];
    for (let offset = 0; offset < Math.min(limit, actions.length); offset += 1) {
      const index = (this.quickActionCursor + offset) % actions.length;
      visible.push({ ...actions[index], index });
    }
    this.quickActionCursor = (this.quickActionCursor + visible.length) % actions.length;

    const wrap = document.createElement('div');
    wrap.className = 'bot-suggestions bot-quick-actions';
    // 只保留最新一组建议：长对话中旧建议组不再累积（避免消息流噪音）
    this.messages.querySelectorAll('.bot-suggestions').forEach(node => node.remove());
    const title = document.createElement('span');
    title.className = 'bot-suggestions-title';
    title.textContent = '猜你想问';
    wrap.appendChild(title);
    this.messages.appendChild(wrap);

    visible.forEach((item, order) => {
      const timer = window.setTimeout(() => {
        this.suggestionTimers.delete(timer);
        if (this.destroyed || !wrap.isConnected) return;
        const button = document.createElement('button');
        button.type = 'button';
        button.dataset.botQuick = String(item.index);
        button.textContent = item.label;
        button.className = 'bot-suggestion-btn';
        wrap.appendChild(button);
        this.scrollMessages();
      }, order * 140);
      this.suggestionTimers.add(timer);
    });
    this.scrollMessages();
    return wrap;
  }

  appendSuggestedQuestions({ limit = 3 }: QuickActionOptions = {}): HTMLDivElement | null {
    const questions = (this.config.suggestedQuestions || [])
      .map(question => question.trim())
      .filter(Boolean)
      .slice(0, limit);
    if (!questions.length || !this.messages) return null;

    const wrap = document.createElement('div');
    wrap.className = 'bot-suggestions bot-configured-suggestions';
    wrap.dataset.botSuggestions = 'configured';
    const title = document.createElement('span');
    title.className = 'bot-suggestions-title';
    title.textContent = '猜你想问';
    wrap.appendChild(title);
    this.messages.appendChild(wrap);

    questions.forEach((question, order) => {
      const timer = window.setTimeout(() => {
        this.suggestionTimers.delete(timer);
        if (this.destroyed || !wrap.isConnected) return;
        const button = document.createElement('button');
        button.type = 'button';
        button.dataset.botSuggestion = String(order);
        button.textContent = question;
        button.className = 'bot-suggestion-btn';
        wrap.appendChild(button);
        this.scrollMessages();
      }, order * 140);
      this.suggestionTimers.add(timer);
    });
    this.scrollMessages();
    return wrap;
  }

  appendFollowupSuggestions(text: string): HTMLDivElement | null {
    if (!String(text || '').trim()) return null;
    return this.appendQuickActions({ limit: this.config.ui.suggestionLimit || 3 });
  }

  showTyping(): HTMLDivElement {
    const node = document.createElement('div');
    node.className = 'msg bot typing';
    node.innerHTML = '<i></i><i></i><i></i>';
    this.messages?.appendChild(node);
    this.scrollMessages();
    return node;
  }

  addFiles(files: File[]): void {
    const maxFileSize = this.config.ui.maxFileSize || 10 * 1024 * 1024;
    files.forEach(file => {
      if (file.size > maxFileSize) {
        this.appendMessage(`文件「${file.name}」超过大小限制，请压缩后重试。`, 'bot');
        return;
      }
      this.pendingFiles.push(file);
      this.appendMessage(`已选择文件：${file.name}（${formatFileSize(file.size)}）`, 'bot');
    });
  }

  async sendCurrentInput(): Promise<void> {
    if (!this.input) return;
    const text = this.input.value.trim();
    const files = this.pendingFiles.splice(0);
    if (!text && !files.length) return;
    this.appendMessage(text || `发送 ${files.length} 个文件`, 'user');
    this.input.value = '';
    await this.send(text, { files });
  }

  async send(text: string, { files = [] }: SendOptions = {}): Promise<unknown> {
    if (this.adapter.send) {
      try {
        const result = await this.adapter.send(text, { files, runtime: this });
        if (!this.destroyed) this.appendFollowupSuggestions(text);
        return result;
      } catch (error) {
        if (!this.destroyed) this.appendMessage(`机器人调用失败：${errorMessage(error)}`, 'bot');
        return null;
      }
    }

    if (this.tryIntents(text)) return null;

    const canChat = this.config.capabilities.includes('fastgpt-chat');
    if (!canChat) {
      this.appendMessage('当前机器人未配置对话服务，请通过页面上的业务操作完成该任务。', 'bot');
      return null;
    }

    const typing = this.showTyping();
    let streamingMessage: HTMLDivElement | null = null;
    const controller = new AbortController();
    this.requests.add(controller);
    const onText = (_delta: string, answer: string): void => {
      if (this.destroyed) return;
      if (!streamingMessage) {
        typing.remove();
        streamingMessage = this.appendMessage('', 'bot');
      }
      const message = streamingMessage;
      if (!message) return;
      message.innerHTML = renderBotMessage(answer, { markdown: this.config.ui.markdown });
      this.scrollMessages();
    };
    try {
      const content = await this.buildContent(text, files);
      const variables = this.buildVariables(files);
      const result = await executeService<FastGPTChatResult>(this.chatServiceKey, {
        configKey: this.config.transport.configKey || 'FASTGPT_CONFIG',
        content,
        variables,
        stream: this.config.transport.stream,
        detail: this.config.transport.detail,
        signal: controller.signal,
        onText
      }, { runtime: this });
      if (this.destroyed) return result;
      typing.remove();
      const finalMessage = streamingMessage as HTMLDivElement | null;
      if (finalMessage) {
        // 以服务最终答案校正流式拼接结果，避免服务端对增量事件做过截断时页面显示不完整。
        finalMessage.innerHTML = renderBotMessage(result.answer || '未返回内容', {
          markdown: this.config.ui.markdown
        });
      } else {
        this.appendMessage(result.answer || '未返回内容', 'bot');
      }
      this.appendFollowupSuggestions(text);
      return result;
    } catch (error) {
      typing.remove();
      if (controller.signal.aborted || this.destroyed) return null;
      this.appendMessage(`机器人调用失败：${errorMessage(error)}`, 'bot');
      this.appendFollowupSuggestions(text);
      return null;
    } finally {
      this.requests.delete(controller);
    }
  }

  tryIntents(text: string): boolean {
    const intents = this.config.intents;
    if (!intents?.length || !this.messages) return false;

    for (const intent of intents) {
      let matched: unknown = null;
      try {
        matched = intent.test?.(text);
      } catch {
        matched = null;
      }
      if (!matched) continue;

      const card = document.createElement('div');
      card.className = 'msg bot bot-intent-card';
      const description = document.createElement('div');
      description.className = 'bot-intent-description';
      description.innerHTML = sanitizeIntentHtml(
        intent.describe?.(text, matched) || '确认执行该操作？'
      );
      const actions = document.createElement('div');
      actions.className = 'bot-intent-actions';
      const ok = createIntentButton('确认执行', 'ok');
      const cancel = createIntentButton('取消', 'cancel');
      actions.append(ok, cancel);
      card.append(description, actions);
      this.messages.appendChild(card);
      this.scrollMessages();

      ok.addEventListener('click', async () => {
        card.remove();
        await intent.onConfirm?.(text, matched, {
          reply: replyText => this.appendMessage(replyText, 'bot'),
          runtime: this
        });
      }, { once: true });
      cancel.addEventListener('click', () => {
        card.remove();
        this.appendMessage('已取消该操作，数据未发生变化。', 'bot');
      }, { once: true });
      return true;
    }
    return false;
  }

  async buildContent(text: string, files: File[]): Promise<FastGPTContent> {
    if (!files.length) return text;
    return buildFastGPTContent(this.fastgptConfig, text, files);
  }

  buildVariables(files: File[]): Record<string, unknown> {
    const base = typeof this.config.variables === 'function'
      ? this.config.variables(this.adapter.getContext?.() || {})
      : this.config.variables || {};
    return {
      ...base,
      botKey: this.config.id,
      fileCount: files.length,
      fileNames: files.map(file => file.name).join('、')
    };
  }

  async runConfiguredAction(action: BotQuickAction | undefined): Promise<unknown> {
    try {
      if (action?.label) this.appendMessage(action.label, 'user');
      return await runBotAction(action, this);
    } catch (error) {
      this.appendMessage(errorMessage(error), 'bot');
      return null;
    }
  }

  private async sendSuggestedQuestion(question: string): Promise<void> {
    this.appendMessage(question, 'user');
    await this.send(question);
  }

  private scrollMessages(): void {
    if (this.messages) this.messages.scrollTop = this.messages.scrollHeight;
  }
}

function createIntentButton(label: string, action: 'ok' | 'cancel'): HTMLButtonElement {
  const button = document.createElement('button');
  button.type = 'button';
  button.dataset.intent = action;
  button.textContent = label;
  return button;
}

/** 仅允许意图描述所需的 b/br 标签，其他节点降级为纯文本。 */
function sanitizeIntentHtml(value: string): string {
  const template = document.createElement('template');
  template.innerHTML = value;
  template.content.querySelectorAll<HTMLElement>('*').forEach(node => {
    if (node.tagName !== 'B' && node.tagName !== 'BR') {
      node.replaceWith(document.createTextNode(node.textContent || ''));
      return;
    }
    Array.from(node.attributes).forEach(attribute => node.removeAttribute(attribute.name));
  });
  return template.innerHTML;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error || '未知错误');
}
