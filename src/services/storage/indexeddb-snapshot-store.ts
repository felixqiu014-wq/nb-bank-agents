// IndexedDBSnapshotStore：统一快照存储层的本地持久实现。
// DB: bon-snapshot-store v1
//   ObjectStore snapshots(keyPath snapshotId, 索引 target / confirmedAt)
//   ObjectStore revisions(keyPath revisionId, 索引 snapshotId)
// onupgradeneeded 建表；版本升级用 version+1 + onupgradeneeded 增量迁移（设计文档 6.3）。

import type { RevisionRecord, SnapshotRecord, SnapshotStore } from './snapshot-store';

export const SNAPSHOT_DB_NAME = 'bon-snapshot-store';
export const SNAPSHOT_DB_VERSION = 1;
export const SNAPSHOT_OBJECT_STORE = 'snapshots';
export const REVISION_OBJECT_STORE = 'revisions';

export interface IndexedDBSnapshotStoreOptions {
  dbName?: string;
  version?: number;
}

/** 创建 IndexedDB 快照存储实现（异步）。IDB 不可用时 open 会 reject，由调用方降级回退。 */
export function createIndexedDBSnapshotStore(
  options: IndexedDBSnapshotStoreOptions = {}
): SnapshotStore {
  const dbName = options.dbName || SNAPSHOT_DB_NAME;
  const version = options.version || SNAPSHOT_DB_VERSION;
  let dbPromise: Promise<IDBDatabase> | null = null;

  function openDatabase(): Promise<IDBDatabase> {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
      const idb = typeof indexedDB === 'undefined' ? null : indexedDB;
      if (!idb) {
        reject(new Error('IndexedDB 不可用（当前环境未提供 indexedDB）'));
        return;
      }
      try {
        const request = idb.open(dbName, version);
        request.onupgradeneeded = () => {
          const db = request.result;
          // snapshots：keyPath snapshotId，索引 target / confirmedAt
          if (!db.objectStoreNames.contains(SNAPSHOT_OBJECT_STORE)) {
            const snapshots = db.createObjectStore(SNAPSHOT_OBJECT_STORE, { keyPath: 'snapshotId' });
            snapshots.createIndex('target', 'target', { unique: false });
            snapshots.createIndex('confirmedAt', 'confirmedAt', { unique: false });
          }
          // revisions：keyPath revisionId，索引 snapshotId
          if (!db.objectStoreNames.contains(REVISION_OBJECT_STORE)) {
            const revisions = db.createObjectStore(REVISION_OBJECT_STORE, { keyPath: 'revisionId' });
            revisions.createIndex('snapshotId', 'snapshotId', { unique: false });
          }
        };
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error || new Error('IndexedDB 打开失败'));
        request.onblocked = () => reject(new Error('IndexedDB 打开被阻塞（请关闭占用旧版本的页面）'));
      } catch (error) {
        reject(error instanceof Error ? error : new Error('IndexedDB 打开异常'));
      }
    });
    return dbPromise;
  }

  function requestToPromise<T>(request: IDBRequest<T>): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error || new Error('IndexedDB 请求失败'));
    });
  }

  /** 执行单 store 事务并返回请求结果。 */
  function transact<T>(
    db: IDBDatabase,
    storeName: string,
    mode: IDBTransactionMode,
    run: (store: IDBObjectStore) => IDBRequest<T>
  ): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      const tx = db.transaction(storeName, mode);
      tx.onerror = () => reject(tx.error || new Error('IndexedDB 事务失败'));
      tx.onabort = () => reject(tx.error || new Error('IndexedDB 事务中止'));
      let settled = false;
      requestToPromise(run(tx.objectStore(storeName))).then(
        value => {
          if (settled) return;
          settled = true;
          // 等待事务提交完成（abort 会走 tx.onerror）。
          tx.oncomplete = () => resolve(value);
        },
        error => {
          if (settled) return;
          settled = true;
          reject(error);
        }
      );
    });
  }

  /** 按 target 索引查询快照，confirmedAt 降序（最新在前）。 */
  async function querySnapshots(target?: string): Promise<SnapshotRecord[]> {
    const db = await openDatabase();
    if (target) {
      const records = await transact(
        db,
        SNAPSHOT_OBJECT_STORE,
        'readonly',
        store => store.index('target').getAll(target)
      );
      return records.sort((a, b) => (a.confirmedAt < b.confirmedAt ? 1 : -1));
    }
    const records = await transact(db, SNAPSHOT_OBJECT_STORE, 'readonly', store => store.getAll());
    return records.sort((a, b) => (a.confirmedAt < b.confirmedAt ? 1 : -1));
  }

  return {
    async ready(): Promise<void> {
      await openDatabase();
    },

    async saveSnapshot(record: SnapshotRecord): Promise<void> {
      const db = await openDatabase();
      await transact(db, SNAPSHOT_OBJECT_STORE, 'readwrite', store => store.put(record));
    },

    async loadSnapshot(target: string): Promise<SnapshotRecord | null> {
      const records = await querySnapshots(target);
      return records[0] ?? null;
    },

    async listSnapshots(target?: string): Promise<SnapshotRecord[]> {
      return querySnapshots(target);
    },

    async removeSnapshot(target: string): Promise<void> {
      const db = await openDatabase();
      const keys = await transact(
        db,
        SNAPSHOT_OBJECT_STORE,
        'readonly',
        store => store.index('target').getAllKeys(target)
      );
      if (!keys.length) return;
      await transact(db, SNAPSHOT_OBJECT_STORE, 'readwrite', store => {
        keys.forEach(key => store.delete(key));
        // 返回一个已完成的请求作为 Promise 锚点。
        return store.count();
      });
    },

    async saveRevision(record: RevisionRecord): Promise<void> {
      const db = await openDatabase();
      await transact(db, REVISION_OBJECT_STORE, 'readwrite', store => store.put(record));
    },

    async listRevisions(snapshotId: string): Promise<RevisionRecord[]> {
      const db = await openDatabase();
      const records = await transact(
        db,
        REVISION_OBJECT_STORE,
        'readonly',
        store => store.index('snapshotId').getAll(snapshotId)
      );
      return records.sort((a, b) => (a.changedAt < b.changedAt ? 1 : -1));
    }
  };
}
