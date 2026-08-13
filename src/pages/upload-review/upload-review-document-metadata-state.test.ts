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
});
