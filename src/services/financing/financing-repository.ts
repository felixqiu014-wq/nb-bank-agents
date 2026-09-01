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
  /** 读取最后一次保存的历史快照版本（bon_financing_snapshot_v3，兼容/展示用）；不**是**当前 BI 底表。
   * 融资底表唯一来源为 review-dataset-store.loadReviewDataset('financing')。 */
  loadCurrentSnapshot(): FinancingSnapshot | null;
  /** 保存一次快照版本（仅写快照 key，历史/兼容用途；不再双写统一确认数据 key）。 */
  saveSnapshot(data: Record<string, unknown>): FinancingSnapshot;
  /** 读取当前快照对应的最新人工修订。 */
  loadRevision(snapshotId: string): FinancingRevision | null;
  /** 保存一次人工修订；同一快照只保留最新可恢复状态。 */
  saveRevision(revision: FinancingRevision): FinancingRevision;
  /** 清理指定快照的人工修订。 */
  clearRevision(snapshotId: string): void;
}
