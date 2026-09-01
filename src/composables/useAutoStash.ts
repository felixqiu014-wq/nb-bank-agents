// useAutoStash —— 自动暂存 / 恢复协议（SnapshotCapsule 的暂存配套）
// 语义：页面在任意可编辑内容变更时置 dirty = true；本 composable 按 debounce
// 自动把 source() 序列化写入 localStorage（key 沿用各页既有前缀族，不新增散落 key）；
// 刷新后 stashedVersion 与当前版本不一致时，页面据此显示恢复浮层。

import { onBeforeUnmount, onMounted, ref, watch, type Ref } from 'vue';

export interface AutoStashOptions {
  /** localStorage key：沿用各页既有 STORAGE_KEY 前缀族（如 bon_financing_draft_*） */
  key: string;
  /** 页面当前态序列化；暂存写入与版本对比均基于它 */
  source: () => string;
  /** 自动暂存防抖毫秒数，默认 2000 */
  debounce?: number;
  /** 页面卸载 / beforeunload 时是否同步暂存并提示，默认 true */
  beforeUnload?: boolean;
}

/** 写入 localStorage 的暂存记录 */
export interface StashRecord {
  /** 版本号：source() 内容指纹，刷新后与当前版本对比判断是否需要恢复 */
  v: string;
  /** 暂存时间 ISO 字符串 */
  at: string;
  /** source() 序列化内容 */
  payload: string;
}

export interface AutoStashController {
  /** 是否存在未暂存的编辑；页面置 true，暂存成功后自动复位为 false */
  dirty: Ref<boolean>;
  /** 立即暂存并复位 dirty（保存动作 / 主动落盘时调用） */
  stash: () => void;
  /** 读取最近一次暂存记录（供恢复浮层「恢复」回填页面数据） */
  restore: () => StashRecord | null;
  /** 放弃暂存：清除 dirty 与 localStorage 记录（恢复浮层「放弃」/数据刷新时调用） */
  discard: () => void;
  /** 当前暂存版本号；刷新后仍可读，用于与当前版本对比 */
  stashedVersion: Ref<string | null>;
  /** 当前 source() 的版本指纹；stashedVersion !== currentVersion() 时应提示恢复 */
  currentVersion: () => string;
  /** 是否存在可恢复的暂存记录 */
  hasStash: () => boolean;
}

/** 非加密内容指纹：仅用于版本对比，无需安全哈希。 */
function fingerprint(text: string): string {
  let hash = 5381;
  for (let i = 0; i < text.length; i += 1) {
    hash = ((hash << 5) + hash + text.charCodeAt(i)) >>> 0;
  }
  return hash.toString(16);
}

export function useAutoStash(options: AutoStashOptions): AutoStashController {
  const debounceMs = options.debounce ?? 2000;
  const withBeforeUnload = options.beforeUnload ?? true;

  const dirty = ref(false);
  const stashedVersion = ref<string | null>(null);
  let timer: number | null = null;

  function readStash(): StashRecord | null {
    try {
      const raw = localStorage.getItem(options.key);
      if (!raw) return null;
      const parsed = JSON.parse(raw) as Partial<StashRecord>;
      if (parsed && typeof parsed.v === 'string' && typeof parsed.payload === 'string') {
        return { v: parsed.v, at: parsed.at || '', payload: parsed.payload };
      }
      return null;
    } catch (error) {
      console.error('[useAutoStash] 读取暂存失败', error);
      return null;
    }
  }

  function writeStash(): StashRecord | null {
    try {
      const payload = options.source();
      const record: StashRecord = {
        v: fingerprint(payload),
        at: new Date().toISOString(),
        payload
      };
      localStorage.setItem(options.key, JSON.stringify(record));
      stashedVersion.value = record.v;
      return record;
    } catch (error) {
      console.error('[useAutoStash] 暂存写入失败', error);
      return null;
    }
  }

  function clearTimer(): void {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
  }

  function stash(): void {
    clearTimer();
    if (writeStash()) dirty.value = false;
  }

  function restore(): StashRecord | null {
    return readStash();
  }

  function discard(): void {
    clearTimer();
    dirty.value = false;
    stashedVersion.value = null;
    try {
      localStorage.removeItem(options.key);
    } catch (error) {
      console.error('[useAutoStash] 清除暂存失败', error);
    }
  }

  function hasStash(): boolean {
    return Boolean(readStash());
  }

  function currentVersion(): string {
    return fingerprint(options.source());
  }

  // 编辑置 dirty 后按 debounce 自动暂存；暂存成功即复位 dirty（页面据此切 saved 态）。
  watch(dirty, value => {
    if (!value) return;
    clearTimer();
    timer = window.setTimeout(() => {
      timer = null;
      if (dirty.value) stash();
    }, debounceMs);
  });

  function handleBeforeUnload(event: BeforeUnloadEvent): void {
    if (!dirty.value) return;
    writeStash();
    event.preventDefault();
    event.returnValue = '';
  }

  // 初始读取：刷新后恢复浮层判断依赖它。
  stashedVersion.value = readStash()?.v ?? null;

  onMounted(() => {
    if (withBeforeUnload) window.addEventListener('beforeunload', handleBeforeUnload);
  });

  onBeforeUnmount(() => {
    clearTimer();
    if (withBeforeUnload) window.removeEventListener('beforeunload', handleBeforeUnload);
    // 卸载时若仍有未暂存编辑，同步落盘以保留恢复能力。
    if (dirty.value) writeStash();
  });

  return { dirty, stash, restore, discard, stashedVersion, currentVersion, hasStash };
}
