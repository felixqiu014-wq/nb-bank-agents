// FastGPT 配置加载器：内置配置为主，允许宿主在运行时显式覆盖。

import { defaultFastGPTConfigs, type FastGPTConfigKey } from '../../config/fastgpt';
import type { FastGPTConfig } from '../../types/fastgpt';

const DEFAULT_FASTGPT_PATH = '/api/v1/chat/completions';
const runtimeOverrides = new Map<string, Partial<FastGPTConfig>>();

export function resolveFastGPTConfig(
  configKey = 'FASTGPT_CONFIG',
  overrides: Partial<FastGPTConfig> = {}
): FastGPTConfig {
  const base = loadFastGPTConfig(configKey);
  return {
    ...base,
    ...overrides,
    baseUrl: normalizeUrl(overrides.baseUrl || base.baseUrl),
    apiKey: overrides.apiKey || base.apiKey,
    appId: overrides.appId || base.appId,
    path: overrides.path || base.path || DEFAULT_FASTGPT_PATH,
    stream: overrides.stream ?? base.stream,
    detail: overrides.detail ?? base.detail
  };
}

export function setFastGPTConfig(configKey: string, config: Partial<FastGPTConfig>): void {
  runtimeOverrides.set(configKey, config);
}

export function loadFastGPTConfig(configKey = 'FASTGPT_CONFIG'): FastGPTConfig {
  return normalizeFastGPTConfig({
    ...readDefaultConfig(configKey),
    ...runtimeOverrides.get(configKey)
  });
}

export function readFastGPTConfig(configKey: string): Partial<FastGPTConfig> | null {
  const source = {
    ...readDefaultConfig(configKey),
    ...runtimeOverrides.get(configKey)
  };
  return Object.keys(source).length ? source : null;
}

export function normalizeFastGPTConfig(source: unknown = {}): FastGPTConfig {
  const value = isRecord(source) ? source : {};
  return {
    baseUrl: normalizeUrl(value.baseUrl),
    apiKey: normalizeString(value.apiKey),
    appId: normalizeString(value.appId),
    path: normalizeString(value.path) || DEFAULT_FASTGPT_PATH,
    chatId: normalizeString(value.chatId),
    stream: Boolean(value.stream),
    detail: Boolean(value.detail)
  };
}

export function assertFastGPTConfig(config: FastGPTConfig): FastGPTConfig {
  if (!config.baseUrl) throw new Error('FastGPT baseUrl 未配置');
  if (!config.apiKey) throw new Error('FastGPT apiKey 未配置');
  return config;
}

function readDefaultConfig(configKey: string): Partial<FastGPTConfig> {
  return defaultFastGPTConfigs[configKey as FastGPTConfigKey] || {};
}

function normalizeUrl(value: unknown): string {
  return normalizeString(value).replace(/\/$/, '');
}

function normalizeString(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
