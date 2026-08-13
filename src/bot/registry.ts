// 机器人注册中心：统一 register/get，避免每个页面各自管理机器人。

import { botConfigs } from './bots.config';
import type { BotCapability, BotConfig } from '../types/bot';

interface SavedAIBotConfig {
  avatar?: string;
  name?: string;
  subtitle?: string;
  greetings?: string[];
  welcome?: string;
  abilities?: Record<string, boolean>;
  [key: string]: unknown;
}

interface SavedAIConfig {
  version?: number;
  bots?: Record<string, SavedAIBotConfig>;
}

const registry = new Map<string, BotConfig>();

export function registerBot(botKey: string, config: BotConfig): void {
  if (!botKey) throw new Error('缺少 botKey');
  // 注册时统一合并 AI 配置页保存的名称 / 头像 / 招呼语 / 能力开关，
  // 保证默认机器人和各业务线后注册的机器人行为一致。
  const merged = mergeAIConfig({ ...config, id: config.id || botKey }, loadAIConfig(), botKey);
  registry.set(botKey, merged);
}

export function registerDefaultBots(): void {
  Object.entries(botConfigs).forEach(([key, config]) => registerBot(key, config));
}

export function getBotConfig(botKey: string): BotConfig {
  const config = registry.get(botKey);
  if (!config) throw new Error(`未找到机器人配置：${botKey}`);
  return config;
}

export function listBots(): Array<{ key: string; config: BotConfig }> {
  return [...registry.entries()].map(([key, config]) => ({ key, config }));
}

function loadAIConfig(): SavedAIConfig | null {
  try {
    const raw = localStorage.getItem('bon_ai_config_page_v1');
    if (!raw) return null;
    return normalizeAIConfig(JSON.parse(raw));
  } catch {
    return null;
  }
}

function normalizeAIConfig(value: unknown): SavedAIConfig | null {
  if (!isRecord(value)) return null;
  const bots: Record<string, SavedAIBotConfig> = {};
  if (isRecord(value.bots)) {
    Object.entries(value.bots).forEach(([key, bot]) => {
      if (isRecord(bot)) bots[key] = bot as SavedAIBotConfig;
    });
  }
  return {
    version: typeof value.version === 'number' ? value.version : 1,
    bots
  };
}

function mergeAIConfig(
  baseConfig: BotConfig,
  aiConfig: SavedAIConfig | null,
  botKey: string
): BotConfig {
  if (!aiConfig?.bots?.[botKey]) return baseConfig;
  const saved = aiConfig.bots[botKey];
  const ui = baseConfig.ui || {};
  return {
    ...baseConfig,
    ui: {
      ...ui,
      avatar: saved.avatar || ui.avatar,
      title: saved.name || ui.title,
      subtitle: saved.subtitle || ui.subtitle,
      welcome: saved.welcome || ui.welcome
    },
    capabilities: filterCapabilities(baseConfig.capabilities || [], saved.abilities || {})
  };
}

function filterCapabilities(
  baseCapabilities: BotCapability[],
  savedAbilities: Record<string, boolean>
): BotCapability[] {
  const abilityMap = Object.fromEntries(
    baseCapabilities.map(cap => [cap, savedAbilities[cap] !== false])
  );
  return baseCapabilities.filter(cap => abilityMap[cap]);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

registerDefaultBots();
