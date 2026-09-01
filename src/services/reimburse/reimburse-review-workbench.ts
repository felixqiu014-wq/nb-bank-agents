// 报销审查工作区逻辑：材料元数据、候选排序、Section 拼接和 AI 审查调用。
// UI 只负责展示与选择；本模块不依赖 Vue，也不修改既有 Prompt / Workflow 协议。

import { streamAuditReview } from '../audit/audit-review';
import type { ReimburseClaim } from './reimburse-types';
import type {
  ReimburseMaterialMetadata,
  ReimburseMaterialReference,
  ReimburseMaterialTextSection
} from './reimburse-material-linker';

export type ReimburseReviewMaterial = ReimburseMaterialReference & {
  metadata?: ReimburseMaterialMetadata[];
};

export interface ReimburseMaterialCandidate {
  material: ReimburseReviewMaterial;
  score: number;
  reasons: string[];
  matchedKeywords: string[];
  selected: boolean;
}

/** 兼容旧确认快照：没有材料清单时，将报销实体里的发票转换为候选材料。 */
export function claimInvoiceMaterials(claim: ReimburseClaim): ReimburseReviewMaterial[] {
  return claim.invoices.map((invoice, index) => ({
    materialId: `claim-invoice:${claim.claimId || claim.__id}:${index + 1}`,
    claimId: claim.claimId,
    linkStatus: 'linked',
    kind: 'invoice',
    fileIndex: -1,
    fileName: invoice.no ? `发票-${invoice.no}` : `发票-${index + 1}`,
    uploadId: '',
    sourceKey: '',
    previewUrl: invoice.imageUrl || '',
    documentId: '',
    imageId: '',
    imageUrl: invoice.imageUrl || '',
    sectionId: '',
    sheetName: '',
    rowIndex: null,
    cellRef: '',
    source: 'file',
    metadata: invoice.no || invoice.total ? [{
      tag: '发票信息',
      key: 'invoice',
      label: '发票信息',
      value: [invoice.no, invoice.date, invoice.seller, invoice.total].filter(Boolean).join('；'),
      normalizedValue: invoice.no,
      evidence: invoice.imageUrl ? [{ url: invoice.imageUrl, fileName: invoice.no }] : [],
      confidence: null,
      status: 'auto'
    }] : []
  }));
}

function text(value: unknown): string {
  return String(value ?? '').trim();
}

function numberFrom(value: unknown): number | null {
  const match = text(value).replace(/,/g, '').match(/-?\d+(?:\.\d+)?/);
  if (!match) return null;
  const parsed = Number(match[0]);
  return Number.isFinite(parsed) ? parsed : null;
}

function normalized(value: unknown): string {
  return text(value).toLowerCase().replace(/[\s，。；、:：/\\|()[\]{}“”‘’'"·_-]+/g, '');
}

/** 中文使用相邻二字片段，英文/数字按连续词处理，避免依赖客户文件名。 */
function keywords(value: unknown): string[] {
  const raw = normalized(value);
  if (!raw) return [];
  const result = new Set<string>();
  raw.split(/[^a-z0-9\u4e00-\u9fff]+/i).filter(Boolean).forEach(part => {
    if (/^[a-z0-9]+$/i.test(part)) result.add(part);
    for (let index = 0; index < part.length - 1; index += 1) {
      result.add(part.slice(index, index + 2));
    }
  });
  return [...result];
}

function materialText(material: ReimburseReviewMaterial): string {
  return [
    material.fileName,
    material.kind,
    material.claimId,
    material.sheetName,
    material.cellRef,
    ...(material.metadata || []).flatMap(field => [field.tag, field.key, field.label, field.value, field.normalizedValue])
  ].join(' ');
}

function isInvoice(material: ReimburseReviewMaterial): boolean {
  return material.kind === 'invoice' || /发票|invoice/i.test(materialText(material));
}

function claimText(claim: ReimburseClaim): string {
  return [
    claim.claimId,
    claim.person,
    claim.dept,
    claim.item,
    claim.category,
    claim.amount,
    claim.payment?.no,
    claim.payment?.date,
    claim.payment?.payee,
    claim.payment?.amount
  ].join(' ');
}

function metadataNumbers(material: ReimburseReviewMaterial): number[] {
  return (material.metadata || [])
    .flatMap(field => [field.value, field.normalizedValue])
    .map(numberFrom)
    .filter((value): value is number => value != null);
}

function metadataDates(material: ReimburseReviewMaterial): string[] {
  return (material.metadata || [])
    .flatMap(field => [field.value, field.normalizedValue])
    .map(value => text(value).match(/\d{4}[-年/]\d{1,2}[-月/]\d{1,2}/)?.[0] || '')
    .filter(Boolean);
}

/** 动态排序候选发票，不以文件名、图片顺序或客户单号写死关系。 */
export function rankReimburseInvoiceCandidates(
  claim: ReimburseClaim,
  materials: ReimburseReviewMaterial[]
): ReimburseMaterialCandidate[] {
  const claimKeywords = new Set(keywords(claimText(claim)));
  const claimAmount = Number(claim.amount) || 0;
  const claimDate = normalized(claim.payment?.date).slice(0, 10);
  const candidates = materials.filter(isInvoice).map(material => {
    let score = 0;
    const reasons: string[] = [];
    const materialKeywords = new Set(keywords(materialText(material)));
    const matchedKeywords = [...claimKeywords].filter(keyword => materialKeywords.has(keyword));

    if (material.claimId && material.claimId === claim.claimId) {
      score += 10000;
      reasons.push('报销单号明确匹配');
    }
    if (material.linkStatus === 'linked' && material.claimId === claim.claimId) {
      score += 5000;
      reasons.push('来源行已关联该报销单');
    }
    const amounts = metadataNumbers(material);
    if (claimAmount > 0 && amounts.some(amount => Math.abs(amount - claimAmount) <= 0.01)) {
      score += 180;
      reasons.push('金额匹配');
    } else if (claimAmount > 0 && amounts.some(amount => Math.abs(amount - claimAmount) <= Math.max(1, claimAmount * 0.02))) {
      score += 60;
      reasons.push('金额接近');
    }
    const dates = metadataDates(material).map(normalized);
    if (claimDate && dates.some(date => date.includes(claimDate) || claimDate.includes(date))) {
      score += 90;
      reasons.push('日期匹配');
    }
    if (matchedKeywords.length) {
      score += Math.min(80, matchedKeywords.length * 10);
      reasons.push(`关键词匹配 ${matchedKeywords.length} 项`);
    }
    // 没有任何可解释依据的材料仍保留在候选列表末尾，便于人工发现遗漏。
    if (!reasons.length) reasons.push('暂无明确匹配依据');
    return { material, score, reasons, matchedKeywords, selected: false };
  });
  return candidates.sort((left, right) => (
    right.score - left.score
    || left.material.fileName.localeCompare(right.material.fileName, 'zh-CN')
    || left.material.materialId.localeCompare(right.material.materialId)
  ));
}

function materialSectionText(material: ReimburseReviewMaterial): string {
  return JSON.stringify({
    materialId: material.materialId,
    kind: material.kind,
    linkStatus: material.linkStatus,
    fileName: material.fileName,
    uploadId: material.uploadId,
    documentId: material.documentId,
    imageId: material.imageId,
    imageUrl: material.imageUrl,
    sectionId: material.sectionId,
    sheetName: material.sheetName,
    rowIndex: material.rowIndex,
    cellRef: material.cellRef,
    metadata: material.metadata || []
  }, null, 2);
}

/** 将用户选择的材料拼成单笔报销 Section，保留元数据键和值及证据来源。 */
export function buildReimburseAuditSection(
  claim: ReimburseClaim,
  selectedMaterials: ReimburseReviewMaterial[]
): { sectionId: string; text: string } {
  const review = {
    claimId: claim.claimId,
    person: claim.person,
    dept: claim.dept,
    item: claim.item,
    category: claim.category,
    amount: claim.amount,
    invoiceCount: claim.invoices.length,
    payment: claim.payment,
    rulePrecheck: {
      status: '由本地确定性规则先行计算',
      note: 'AI 仅输出辅助解释，正式结论由规则引擎和人工确认控制'
    }
  };
  const materials = selectedMaterials.length
    ? selectedMaterials.map(materialSectionText).join('\n\n')
    : '（用户尚未选择材料）';
  return {
    sectionId: `reimburse:${claim.claimId || claim.__id}`,
    text: [
      `# 报销单 ${claim.claimId || claim.__id}`,
      '## 报销单事实',
      JSON.stringify(review, null, 2),
      '## 用户选择的可能材料包',
      materials,
      '## 审核要求',
      '请基于上述事实和材料，逐项审核一致性核对、金额上限、日期、缺失/异常材料、审批链、重复报销和个性化规则。每项给出事实、判定、原因和证据。不要把无法定位的材料当作已提供。'
    ].join('\n\n')
  };
}

/** 将已解析的原文 Section 展开为审核输入，保留文件、材料和原始 Section 来源。 */
export function buildReimburseAuditSections(
  claim: ReimburseClaim,
  selectedMaterials: ReimburseReviewMaterial[]
): Array<{ sectionId: string; text: string }> {
  const sections: Array<{ sectionId: string; text: string }> = [
    buildReimburseAuditSection(claim, selectedMaterials)
  ];
  const seen = new Set<string>();
  selectedMaterials.forEach(material => {
    const sourceSections: ReimburseMaterialTextSection[] = Array.isArray(material.textSections)
      ? material.textSections
      : [];
    sourceSections.forEach(sourceSection => {
      const sourceId = `${material.materialId}:${sourceSection.sectionId}`;
      if (seen.has(sourceId) || !sourceSection.text.trim()) return;
      seen.add(sourceId);
      sections.push({
        sectionId: `material:${sourceId}`,
        text: [
          `来源材料：${material.fileName || material.materialId}`,
          `原始 Section：${sourceSection.sectionId}`,
          sourceSection.title ? `标题：${sourceSection.title}` : '',
          '原文：',
          sourceSection.text
        ].filter(Boolean).join('\n')
      });
    });
  });
  return sections;
}

/** 复用现有方案预审 Workflow 的 payload 协议，不改变请求格式。 */
export async function streamReimburseAuditReview(
  claim: ReimburseClaim,
  selectedMaterials: ReimburseReviewMaterial[],
  onDelta?: (delta: string, accumulated: string) => void,
  signal?: AbortSignal
): Promise<string> {
  const sections = buildReimburseAuditSections(claim, selectedMaterials);
  return streamAuditReview({
    documentId: `reimburse:${claim.claimId || claim.__id}`,
    filename: `${claim.claimId || claim.__id}-报销审核.md`,
    target: 'reimburse',
    sections
  }, onDelta, signal);
}
