// 机器人统一入口。

import { getBotConfig, registerBot, listBots } from './registry';
import { BotRuntime } from './runtime';
import type { BotAdapterLike, BotConfig } from '../types/bot';

export { registerBot, listBots, BotRuntime };

export function mountBot(
  botKey: string,
  target: string | HTMLElement,
  adapter: BotAdapterLike = {},
  overrides: Pick<BotConfig, 'suggestedQuestions'> = {}
): BotRuntime {
  const root = resolveRoot(target);
  const config = { ...getBotConfig(botKey), ...overrides };
  return new BotRuntime({ root, config, adapter }).mount();
}

export function mountBotFromDom(
  target: string | HTMLElement,
  adapter: BotAdapterLike = {}
): BotRuntime {
  const root = resolveRoot(target);
  const botKey = root.dataset.botKey;
  if (!botKey) throw new Error('挂载点缺少 data-bot-key');
  return mountBot(botKey, root, adapter);
}

function resolveRoot(target: string | HTMLElement): HTMLElement {
  const root = typeof target === 'string'
    ? document.querySelector<HTMLElement>(target)
    : target;
  if (!root) throw new Error(`未找到机器人挂载点：${String(target)}`);
  return root;
}

export type { BotConfig };
