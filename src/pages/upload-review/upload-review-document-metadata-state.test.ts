import { describe, expect, it } from 'vitest';
import { createDocumentModel } from './upload-review-document-model';
import { createDocumentMetadataStateStore } from './upload-review-document-metadata-state';

function createStore(
  stored: unknown,
  documentId = 'doc-1'
) {
  const document = createDocumentModel({
    documentId,
    fileName: '申请材料.md',
    rawMarkdown: '借款主体：甲公司。'
  });
  const writes: Array<{ key: string; value: unknown }> = [];
  const values = new Map<string, unknown>([['bon_document_metadata_extractions_v1_audit', stored]]);
  const store = createDocumentMetadataStateStore({
    target: 'audit',
    read: key => values.get(key),
    write: (key, value) => {
      writes.push({ key, value });
      values.set(key, value);
    },
    getDocuments: () => [document],
    getSchema: () => ({ fields: [{ key: 'borrower', label: '借款主体' }] })
  });
  return { store, writes, document };
}

describe('upload-review-document-metadata-state', () => {
  it('只恢复与当前文档集合相关的快照，并重新校验证据', () => {
    const { store, document } = createStore({
      target: 'audit',
      documentIds: ['other-document'],
      fields: [{ key: 'borrower', value: '甲公司', evidence: [] }]
    });

    const loaded = store.load({ fields: [{ key: 'borrower', value: '当前文档' }] });

    expect(loaded.restored).toBe(false);
    expect(loaded.value.fields[0]?.value).toBe('当前文档');
    expect(document.documentId).not.toBe('other-document');
  });

  it('恢复同一文档快照时，结果通过统一模型校验并保留合法证据', () => {
    const current = createStore(null);
    const { store } = createStore({
      target: 'audit',
      documentIds: [current.document.documentId],
      fields: [{
        key: 'borrower',
        value: '甲公司',
        evidence: [{ blockId: current.document.blocks[0]?.blockId, quote: '甲公司' }]
      }]
    });

    const loaded = store.load({ fields: [] });

    expect(loaded.restored).toBe(true);
    expect(loaded.value.fields[0]?.status).toBe('auto');
    expect(loaded.value.fields[0]?.evidence[0]?.valid).toBe(true);
  });

  it('持久化时只写入元数据快照，不写入原始文档对象', () => {
    const { store, writes } = createStore(null);

    const snapshot = store.persist({
      fields: [{ key: 'borrower', value: '甲公司', evidence: [] }]
    });

    expect(writes).toHaveLength(1);
    expect(writes[0]?.key).toBe('bon_document_metadata_extractions_v1_audit');
    expect(snapshot.target).toBe('audit');
    expect(snapshot.documentIds).toHaveLength(1);
    expect(snapshot.updatedAt).toBeTruthy();
    expect(snapshot).not.toHaveProperty('rawMarkdown');
  });

  it('生产链路行为契约（bootstrap 依赖）：undefined fallback 按注入 schema 字段清单', () => {
    // bootstrap loadDocumentMetadataState 用 load(undefined) 表达「无快照时注入空字段清单，值待提取」
    const { store } = createStore(null);
    const loaded = store.load(undefined);
    expect(loaded.restored).toBe(false);
    expect(loaded.value.schemaVersion).toBe('document_metadata_v1');
    expect(loaded.value.fields.map(field => field.key)).toEqual(['borrower']);
    expect(loaded.value.fields[0]?.status).toBe('pending');
  });

  it('生产链路行为契约：documentIds 为空的旧快照可恢复（兼容迁移）', () => {
    const { store } = createStore({ target: 'audit', documentIds: [], fields: [] });
    const loaded = store.load(undefined);
    expect(loaded.restored).toBe(true);
  });

  it('生产链路行为契约：normalize 幂等，persist 前再校验不影响结果', () => {
    const { store } = createStore(null);
    const once = store.normalize({ fields: [{ key: 'borrower', value: '甲公司', evidence: [] }] });
    const twice = store.normalize(once);
    expect(twice.fields.map(field => field.key)).toEqual(once.fields.map(field => field.key));
    expect(twice.filledFieldCount).toBe(once.filledFieldCount);
  });
});
