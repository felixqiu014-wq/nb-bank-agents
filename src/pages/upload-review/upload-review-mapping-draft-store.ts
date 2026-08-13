// 表格映射草稿存储边界：只保存列索引、字段 key/label 和表格上下文。
// 草稿不保存原始 File、DOM 节点或完整文档正文。

import {
  normalizeMappingDraft
} from './upload-review-state';
import type {
  MappingDraft,
  MappingDraftItem
} from './upload-review-state';

const STORAGE_KEY_PREFIX = 'bon_mapping_draft_v2_';

export interface MappingDraftStoreDeps {
  target: string;
  read: (key: string) => unknown;
  write: (key: string, value: MappingDraft) => void;
}

export interface MappingDraftStore {
  key(fileName: string, sheetName: string, tableId?: string): string;
  load(fileName: string, sheetName: string, tableId?: string): MappingDraft | null;
  save(
    fileName: string,
    sheetName: string,
    tableId: string,
    mappings: MappingDraftItem[]
  ): MappingDraft | null;
}

export function createMappingDraftStore(deps: MappingDraftStoreDeps): MappingDraftStore {
  function key(fileName: string, sheetName: string, tableId = ''): string {
    return `${STORAGE_KEY_PREFIX}${deps.target}::${tableId || 'unscoped'}::${fileName || ''}::${sheetName || ''}`;
  }

  function load(fileName: string, sheetName: string, tableId = ''): MappingDraft | null {
    return normalizeMappingDraft(deps.read(key(fileName, sheetName, tableId)));
  }

  function save(
    fileName: string,
    sheetName: string,
    tableId: string,
    mappings: MappingDraftItem[]
  ): MappingDraft | null {
    const draft = normalizeMappingDraft({
      tableId,
      sheetName,
      savedAt: Date.now(),
      mappings
    });
    if (!draft) return null;
    deps.write(key(fileName, sheetName, tableId), draft);
    return draft;
  }

  return { key, load, save };
}
