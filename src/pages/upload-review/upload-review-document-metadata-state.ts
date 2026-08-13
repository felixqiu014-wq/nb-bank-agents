// 文档元数据状态存储边界：localStorage 只保存可恢复的字段快照，不保存原始 File 或正文。
// 读取时必须重新绑定当前文档集合，并通过 document-model 的归一化校验证据。

import {
  normalizeMetadataExtractions
} from './upload-review-document-model';
import type {
  MetadataExtractionResult,
  MetadataSchema,
  UploadReviewDocumentModel
} from '../../types/upload-review';

const STORAGE_KEY_PREFIX = 'bon_document_metadata_extractions_v1_';

export interface DocumentMetadataSnapshot extends MetadataExtractionResult {
  target: string;
  documentIds: string[];
  updatedAt: string;
}

export interface DocumentMetadataStateStoreDeps {
  target: string;
  read: (key: string) => unknown;
  write: (key: string, value: DocumentMetadataSnapshot) => void;
  getDocuments: () => UploadReviewDocumentModel[];
  getSchema: () => MetadataSchema;
}

export interface DocumentMetadataLoadResult {
  value: MetadataExtractionResult;
  restored: boolean;
}

export interface DocumentMetadataStateStore {
  key(): string;
  normalize(value: unknown): MetadataExtractionResult;
  load(fallback: unknown): DocumentMetadataLoadResult;
  persist(value: unknown): DocumentMetadataSnapshot;
}

export function createDocumentMetadataStateStore(
  deps: DocumentMetadataStateStoreDeps
): DocumentMetadataStateStore {
  const storageKey = `${STORAGE_KEY_PREFIX}${deps.target}`;

  function documents(): UploadReviewDocumentModel[] {
    return deps.getDocuments();
  }

  function normalize(value: unknown): MetadataExtractionResult {
    return normalizeMetadataExtractions(value, documents(), deps.getSchema());
  }

  function load(fallback: unknown): DocumentMetadataLoadResult {
    const fallbackValue = normalize(fallback);
    const stored = deps.read(storageKey);
    if (!isRestorableSnapshot(stored, documents())) {
      return { value: fallbackValue, restored: false };
    }
    return { value: normalize(stored), restored: true };
  }

  function persist(value: unknown): DocumentMetadataSnapshot {
    const snapshot: DocumentMetadataSnapshot = {
      ...normalize(value),
      target: deps.target,
      documentIds: documents().map(document => document.documentId),
      updatedAt: new Date().toISOString()
    };
    deps.write(storageKey, snapshot);
    return snapshot;
  }

  return {
    key: () => storageKey,
    normalize,
    load,
    persist
  };
}

function isRestorableSnapshot(
  value: unknown,
  documents: UploadReviewDocumentModel[]
): value is DocumentMetadataSnapshot {
  if (!isRecord(value)) return false;
  const storedIds = stringArray(value.documentIds);
  if (!storedIds.length) return true;
  const currentIds = new Set(documents.map(document => document.documentId));
  return storedIds.some(documentId => currentIds.has(documentId));
}

function stringArray(value: unknown): string[] {
  return Array.isArray(value)
    ? value.map(item => String(item ?? '').trim()).filter(Boolean)
    : [];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
