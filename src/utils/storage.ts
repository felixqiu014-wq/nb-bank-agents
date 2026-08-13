// localStorage 类型边界：读出的 JSON 先视为未知值，再由业务层归一化。

import type { JsonStorage } from '../types/storage';

const browserStorage: JsonStorage = window.localStorage;

export function readJson<T>(key: string, fallback: T, storage: JsonStorage = browserStorage): T {
  const raw = storage.getItem(key);
  if (raw == null) return fallback;
  try {
    // JSON.parse 的结果必须先经过调用方的业务归一化。
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function writeJson<T>(key: string, value: T, storage: JsonStorage = browserStorage): T {
  storage.setItem(key, JSON.stringify(value));
  return value;
}

export function removeItem(key: string, storage: JsonStorage = browserStorage): void {
  storage.removeItem(key);
}

export function readString(key: string, fallback = '', storage: JsonStorage = browserStorage): string {
  return storage.getItem(key) ?? fallback;
}

export function writeString<T>(key: string, value: T, storage: JsonStorage = browserStorage): T {
  storage.setItem(key, String(value ?? ''));
  return value;
}
