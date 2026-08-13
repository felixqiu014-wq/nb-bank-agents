// 机器人动作分发器：按钮只描述意图，具体业务由页面 adapter 或 service registry 执行。

import { executeService } from '../registry/service-registry';
import { resolvePromptTemplate } from '../registry/prompt-template-registry';
import type { BotQuickAction, BotRuntimeLike } from '../types/bot';

export async function runBotAction(
  action: BotQuickAction | null | undefined,
  runtime: BotRuntimeLike
): Promise<unknown> {
  if (!action) return null;

  if (action.type === 'navigate') {
    if (action.reply) runtime.appendMessage(action.reply, 'bot');
    // 导航只响应用户点选的明确动作，不再延时或按缓存状态改写目标地址。
    if (action.url) window.location.href = action.url;
    return null;
  }

  if (action.type === 'prompt') {
    const fallbackPrompt = action.prompt || action.label || '';
    const promptText = action.promptTemplateId
      ? resolvePromptTemplate(action.promptTemplateId, fallbackPrompt)
      : fallbackPrompt;
    if (action.serviceKey) {
      const result = await executeService<{ answer?: string }>(action.serviceKey, {
        configKey: runtime.config?.transport?.configKey || 'FASTGPT_CONFIG',
        text: promptText,
        variables: runtime.buildVariables?.([]) || {},
        stream: runtime.config?.transport?.stream,
        detail: runtime.config?.transport?.detail
      }, { runtime, action });
      if (result?.answer) runtime.appendMessage(result.answer, 'bot');
      return result;
    }
    return runtime.send?.(promptText);
  }

  // 直接回复固定话术（用于功能入口、引导说明等不需要 API 的按钮）。
  if (action.type === 'reply') {
    const text = action.reply || '好的，请继续描述您的需求。';
    runtime.appendMessage(text, 'bot');
    return { answer: text };
  }

  if (action.serviceKey && action.type !== 'local') {
    return executeService(action.serviceKey, action.params || {}, { runtime, action });
  }

  if (action.type === 'local') {
    const params = { ...(action.params || {}) };
    if (action.promptTemplateId && !params.prompt) {
      params.prompt = action.promptTemplateId
        ? resolvePromptTemplate(action.promptTemplateId, action.prompt || action.label || '')
        : (action.prompt || action.label || '');
    }
    if (action.serviceKey) return executeService(action.serviceKey, params, { runtime, action });

    const actionName = action.action;
    const handler = actionName ? runtime.adapter?.actions?.[actionName] : undefined;
    if (!handler) throw new Error(`未注册本地动作：${action.action}`);
    const result = await handler(params, runtime);
    if (typeof result === 'string') runtime.appendMessage(result, 'bot');
    return result;
  }

  throw new Error(`未知动作类型：${action.type}`);
}
