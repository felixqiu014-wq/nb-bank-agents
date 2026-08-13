// 融资存储端口：页面和应用层只依赖业务语义，不直接依赖 localStorage 或 HTTP。

export interface FinancingSnapshot {
  snapshotId: string;
  target: 'financing';
  revision: number;
  confirmedAt: string;
  createdAt: string;
  data: Record<string, unknown>;
}

export interface FinancingRevisionState {
  ledgers: Record<string, unknown>;
  lpr: unknown;
  reportDraft?: string;
}

export interface FinancingRevision {
  revisionId: string;
  snapshotId: string;
  baseRevision: number;
  sourceConfirmedAt: string;
  changedAt: string;
  changedBy: string;
  reason: string;
  state: FinancingRevisionState;
}

export interface FinancingRepository {
  /** 读取当前融资上传快照；没有业务数据时返回 null。 */
  loadCurrentSnapshot(): FinancingSnapshot | null;
  /** 保存一次确认快照，并生成不可变 snapshotId。 */
  saveSnapshot(data: Record<string, unknown>): FinancingSnapshot;
  /** 读取当前快照对应的最新人工修订。 */
  loadRevision(snapshotId: string): FinancingRevision | null;
  /** 保存一次人工修订；同一快照只保留最新可恢复状态。 */
  saveRevision(revision: FinancingRevision): FinancingRevision;
  /** 清理指定快照的人工修订。 */
  clearRevision(snapshotId: string): void;
}
