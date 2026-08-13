import { botConfigs } from './bots.config';
import { v2BotConfigs } from './v2-bot-configs';
import type { BotCapability, BotConfig, SavedBotConfig } from '../types/bot';

export interface AbilityMeta {
  label: string;
  desc: string;
}

export interface SavedAIConfig {
  version: 1;
  bots: Record<string, SavedBotConfig>;
}

// 配置页展示默认机器人和业务页面机器人，来源均为显式模块依赖。
export const allBotConfigs: Record<string, BotConfig> = {
  ...botConfigs,
  ...v2BotConfigs
};

export const abilityMeta: Record<string, AbilityMeta> = {
  'fastgpt-chat': { label: 'AI问答', desc: '允许机器人向 FastGPT 发起问答。' },
  'file-upload': { label: '文件上传', desc: '允许在机器人里选择文件并发送。' },
  'quick-actions': { label: '快捷按钮', desc: '展示资金预测、融资管理等快捷入口。' },
  'markdown-render': { label: 'Markdown展示', desc: '让机器人回复支持标题、列表和表格。' },
  'field-annotation': { label: '字段标注', desc: '用于上传审阅页的字段识别和映射。' },
  'local-actions': { label: '页面动作', desc: '可以调用当前页面已有的本地功能。' },
  'task-queue': { label: '任务过程', desc: '展示解析、生成、修改等过程提示。' },
  'scenario-simulation': { label: '沙盘推演', desc: '用于资金预测页的提款、延期等模拟。' },
  'report-edit': { label: '报告修改', desc: '用于融资管理页的报告润色和调整。' }
};

export const botLabels: Record<string, string> = {
  home: '首页助手',
  'upload-review': '字段映射助手',
  forecast: '资金预测助手',
  financing: '融资管理助手',
  analysis: '经营分析助手',
  audit: '审核助手'
};

export const STORAGE_KEY = 'bon_ai_config_page_v1';

export function normalizeBotConfig(bot: BotConfig): SavedBotConfig {
  const ui = bot.ui;
  const defaultGreeting = ui.welcome || '打开助手';
  return {
    id: bot.id,
    avatar: ui.avatar || 'assets/bon-logo.png',
    name: ui.title || '智能助手',
    subtitle: ui.subtitle || '',
    greetings: [defaultGreeting],
    welcome: ui.welcome || '您好，我可以帮您处理当前页面的问题。',
    abilities: Object.fromEntries(bot.capabilities.map(item => [item, true]))
  };
}

export function mergeBotConfig(base: SavedBotConfig, saved: Partial<SavedBotConfig>): SavedBotConfig {
  return {
    ...base,
    ...saved,
    id: asString(saved.id) || base.id,
    avatar: asString(saved.avatar) || base.avatar,
    name: asString(saved.name) || base.name,
    subtitle: typeof saved.subtitle === 'string' ? saved.subtitle : base.subtitle,
    greetings: Array.isArray(saved.greetings) && saved.greetings.length
      ? saved.greetings.filter(isString)
      : base.greetings,
    welcome: asString(saved.welcome) || base.welcome,
    abilities: { ...base.abilities, ...(isAbilityMap(saved.abilities) ? saved.abilities : {}) }
  };
}

export function loadConfig(): SavedAIConfig {
  const bots = Object.fromEntries(
    Object.entries(allBotConfigs).map(([key, bot]) => [key, normalizeBotConfig(bot)])
  );
  const saved = readSavedConfig(localStorage.getItem(STORAGE_KEY));
  Object.entries(saved?.bots || {}).forEach(([key, value]) => {
    if (bots[key]) bots[key] = mergeBotConfig(bots[key], value);
  });
  return { version: 1, bots };
}

function readSavedConfig(raw: string | null): { bots: Record<string, Partial<SavedBotConfig>> } | null {
  if (!raw) return null;
  try {
    const value: unknown = JSON.parse(raw);
    if (!isRecord(value) || !isRecord(value.bots)) return null;
    const bots: Record<string, Partial<SavedBotConfig>> = {};
    Object.entries(value.bots).forEach(([key, bot]) => {
      if (!isRecord(bot)) return;
      bots[key] = {
        id: asString(bot.id) || undefined,
        avatar: asString(bot.avatar) || undefined,
        name: asString(bot.name) || undefined,
        subtitle: typeof bot.subtitle === 'string' ? bot.subtitle : undefined,
        greetings: Array.isArray(bot.greetings) ? bot.greetings.filter(isString) : undefined,
        welcome: asString(bot.welcome) || undefined,
        abilities: isAbilityMap(bot.abilities) ? bot.abilities : undefined
      };
    });
    return { bots };
  } catch {
    return null;
  }
}

function isAbilityMap(value: unknown): value is Record<BotCapability, boolean> {
  return isRecord(value) && Object.values(value).every(item => typeof item === 'boolean');
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isString(value: unknown): value is string {
  return typeof value === 'string';
}

function asString(value: unknown): string {
  return typeof value === 'string' ? value : '';
}
