// 报销材料 Metadata 持久化：审批工作区生成的材料上下文必须合并回确认数据集，
// 刷新/重进后由 loadReimburseSession 原样恢复——不允许只停留在内存或模块级缓存。
// 语义：按 materialId 匹配更新；dataset 中不存在但已 enrich 的材料（兼容路径临时材料）追加入库，
// 保证「点下一条支付记录再回来 / 刷新页面」都能恢复对象 Metadata。

import { loadReviewDataset, saveReviewDataset } from '../storage/review-dataset-store';
import type { ReimburseMaterialReference } from './reimburse-material-linker';
import type { ReimburseReviewMaterial } from './reimburse-review-workbench';

export type PersistReimburseMaterialsReason = 'no-dataset' | 'no-change' | 'write-failed';

export interface PersistReimburseMaterialsResult {
  /** 是否真正写入了确认数据集。 */
  persisted: boolean;
  /** 更新了既有材料的数量。 */
  updatedCount: number;
  /** 追加了新材料的数量（兼容路径生成的临时材料首次入库）。 */
  appendedCount: number;
  /** 未持久化的原因（供 UI fail-visible 提示，不静默吞掉）。 */
  reason?: PersistReimburseMaterialsReason;
}

function materialHasContext(material: ReimburseReviewMaterial): boolean {
  return Boolean(material.metadata?.length || material.textSections?.length);
}

function materialIdOf(value: unknown): string {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? String((value as { materialId?: unknown }).materialId ?? '').trim()
    : '';
}

/**
 * 把审批工作区 enrich 后的材料合并回确认数据集（按 materialId 匹配）：
 * - dataset 已有该材料 → 用新值覆盖（metadata / textSections / 关联状态）；
 * - dataset 没有（旧快照无材料清单、或 claimInvoiceMaterials 兼容路径生成）→ 追加；
 * - 空材料（无 metadata 也无 sections）不写入，避免把「未解析」固化为已入库。
 * dataset 缺失时不伪造空数据集，返回 no-dataset 交由调用方提示。
 */
export function persistReimburseMaterials(
  materials: ReimburseReviewMaterial[]
): PersistReimburseMaterialsResult {
  const enriched = materials.filter(materialHasContext);
  if (!enriched.length) {
    return { persisted: false, updatedCount: 0, appendedCount: 0, reason: 'no-change' };
  }
  const dataset = loadReviewDataset('reimburse');
  if (!dataset) {
    return { persisted: false, updatedCount: 0, appendedCount: 0, reason: 'no-dataset' };
  }

  const byId = new Map(enriched.map(material => [material.materialId, material]));
  const existingRaw = Array.isArray((dataset as Record<string, unknown>).reimburseMaterials)
    ? (dataset as Record<string, unknown>).reimburseMaterials as unknown[]
    : [];
  const seen = new Set<string>();
  let updatedCount = 0;
  const merged: ReimburseMaterialReference[] = existingRaw.map(existing => {
    const materialId = materialIdOf(existing);
    if (materialId) seen.add(materialId);
    const next = byId.get(materialId);
    if (!next) return existing as ReimburseMaterialReference;
    updatedCount += 1;
    return { ...(existing as object), ...next };
  });
  let appendedCount = 0;
  enriched.forEach(material => {
    if (seen.has(material.materialId)) return;
    merged.push(material);
    appendedCount += 1;
  });

  if (!updatedCount && !appendedCount) {
    return { persisted: false, updatedCount: 0, appendedCount: 0, reason: 'no-change' };
  }
  try {
    // 保留原 confirmedAt：saveReviewDataset 幂等注册任务实例，不产生重复实例记录。
    saveReviewDataset({ ...dataset, reimburseMaterials: merged });
  } catch {
    return { persisted: false, updatedCount: 0, appendedCount: 0, reason: 'write-failed' };
  }
  return { persisted: true, updatedCount, appendedCount };
}

/**
 * 上传页再次确认时的合并语义（防止重建 manifest 覆盖已入库的审批 Metadata）：
 * - 新 manifest 优先（本次重新抽取的 metadata / 关联状态）；
 * - 新值无 metadata 而旧库有 → 保留旧 metadata/sections（审批页沉淀的结果仍有效）；
 * - 旧库有而本批未重新上传 → 追加保留（补充上传场景不丢既有材料上下文）。
 */
export function mergeConfirmedReimburseMaterials(
  nextMaterials: ReimburseMaterialReference[]
): ReimburseMaterialReference[] {
  const dataset = loadReviewDataset('reimburse');
  const previousRaw = dataset && Array.isArray((dataset as Record<string, unknown>).reimburseMaterials)
    ? (dataset as Record<string, unknown>).reimburseMaterials as unknown[]
    : [];
  if (!previousRaw.length) return nextMaterials;
  const previousById = new Map<string, ReimburseMaterialReference>();
  previousRaw.forEach(raw => {
    const id = materialIdOf(raw);
    if (id) previousById.set(id, raw as ReimburseMaterialReference);
  });
  const seen = new Set<string>();
  const merged = nextMaterials.map(material => {
    seen.add(material.materialId);
    const previous = previousById.get(material.materialId);
    if (!previous) return material;
    return material.metadata?.length
      ? material
      : { ...material, metadata: previous.metadata, textSections: material.textSections || previous.textSections };
  });
  previousById.forEach((previous, materialId) => {
    if (!seen.has(materialId)) merged.push(previous);
  });
  return merged;
}
