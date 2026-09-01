// 发票报销中间态：优先复用上传审阅页 Metadata；缺失时按需补齐文件解析和 Metadata 提取。

import { resolveDocumentParseConfig, parseUploadedDocuments } from '../fastgpt/document-parse.service';
import { extractDocumentMetadata } from '../fastgpt/document-metadata.service';
import { uploadChatFile } from '../fastgpt/file-upload';
import {
  createDocumentModel,
  extractWorkflowDocumentPayloads,
  serializeDocumentBlocks
} from '../../pages/upload-review/upload-review-document-model';
import type { DocumentParseSection, UploadedFileRef } from '../../types/document';
import type {
  ReimburseMaterialMetadata,
  ReimburseMaterialTextSection
} from './reimburse-material-linker';
import type { ReimburseReviewMaterial } from './reimburse-review-workbench';

export type ReimburseMaterialContextStage = 'uploading' | 'parsing' | 'extracting' | 'ready';
export interface ReimburseMaterialContextProgress {
  stage: ReimburseMaterialContextStage;
  completed: number;
  total: number;
  fileName?: string;
}

interface CachedMaterialContext {
  textSections: ReimburseMaterialTextSection[];
  metadata: ReimburseMaterialMetadata[];
}

const materialContextCache = new Map<string, CachedMaterialContext>();

function text(value: unknown): string {
  return String(value ?? '').trim();
}

function materialUrl(material: ReimburseReviewMaterial): string {
  return text(material.previewUrl || material.imageUrl);
}

function cacheKey(material: ReimburseReviewMaterial): string {
  return `${material.materialId}\u0000${materialUrl(material)}`;
}

function comparableFileName(value: string): string {
  const decoded = (() => {
    try { return decodeURIComponent(value); } catch { return value; }
  })();
  return decoded.split(/[?#]/)[0].split('/').pop()?.replace(/\.[^.]+$/, '').replace(/[\s_-]+/g, '').toLowerCase() || '';
}

/** 直通审核的唯一条件是存在有值的 Metadata；只有原文 Section 仍需补做 Metadata 提取。 */
export function materialHasAuditContext(material: ReimburseReviewMaterial): boolean {
  return (material.metadata || []).some(field => text(field.value || field.normalizedValue) !== '');
}

function hasTextSections(material: ReimburseReviewMaterial): boolean {
  return (material.textSections || []).some(section => text(section.text) !== '');
}

function findUploadedFile(
  fileName: string,
  previewUrl: string,
  index: number,
  uploadedFiles: UploadedFileRef[]
): UploadedFileRef | undefined {
  const normalizedName = comparableFileName(fileName);
  return uploadedFiles.find(file => file.url === previewUrl)
    || uploadedFiles.find(file => normalizedName && comparableFileName(file.name) === normalizedName)
    || uploadedFiles[index];
}

function collectParsedSections(event: unknown, uploadedFiles: UploadedFileRef[]): DocumentParseSection[] {
  return extractWorkflowDocumentPayloads(event).map((payload, index) => {
    const uploaded = findUploadedFile(payload.fileName, payload.previewUrl, index, uploadedFiles);
    return {
      fileName: uploaded?.name || payload.fileName,
      uploadId: uploaded?.uploadId || '',
      markdown: payload.markdown
    };
  }).filter(section => Boolean(section.fileName && section.markdown));
}

async function uploadMaterial(
  material: ReimburseReviewMaterial,
  signal?: AbortSignal
): Promise<UploadedFileRef> {
  signal?.throwIfAborted();
  const url = materialUrl(material);
  if (!url) throw new Error(`材料缺少可解析地址：${material.fileName || material.materialId}`);
  const config = resolveDocumentParseConfig();

  try {
    const response = await fetch(url, { signal });
    if (!response.ok) throw new Error(`读取材料失败：${response.status}`);
    const blob = await response.blob();
    signal?.throwIfAborted();
    const file = new File([blob], material.fileName || `${material.materialId}.bin`, {
      type: blob.type || 'application/octet-stream'
    });
    const uploaded = await uploadChatFile(config, file, {
      appId: config.appId,
      chatId: config.chatId
    });
    return {
      name: uploaded.name,
      url: uploaded.url,
      uploadId: material.materialId,
      sourceKey: uploaded.key
    };
  } catch (error) {
    if (signal?.aborted) throw error;
    // 上传页留下的 FastGPT/公网 URL 可直接重交解析 Workflow；本地相对路径必须先成功读取。
    if (/^https?:\/\//i.test(url)) return { name: material.fileName, url, uploadId: material.materialId };
    throw error;
  }
}

function textSectionsFromMarkdown(
  material: ReimburseReviewMaterial,
  markdown: string
): ReimburseMaterialTextSection[] {
  const document = createDocumentModel({
    documentId: material.documentId || undefined,
    fileName: material.fileName,
    previewUrl: materialUrl(material),
    sourceKey: material.sourceKey,
    rawMarkdown: markdown,
    parseMode: 'reimburse-on-demand'
  });
  const blocksById = new Map(document.blocks.map(block => [block.blockId || '', block]));
  const sections = document.sections.map(section => {
    const blocks = section.blockIds
      .map(blockId => blocksById.get(blockId))
      .filter((block): block is NonNullable<typeof block> => Boolean(block));
    return {
      sectionId: section.sectionId,
      title: section.headingPath?.at(-1) || '',
      text: serializeDocumentBlocks(blocks).trim()
    };
  }).filter(section => section.text);
  return sections.length ? sections : [{ sectionId: `content:${material.materialId}`, text: markdown.trim() }];
}

async function parseMaterialsWithoutSections(
  materials: ReimburseReviewMaterial[],
  signal: AbortSignal | undefined,
  onProgress: ((progress: ReimburseMaterialContextProgress) => void) | undefined
): Promise<Map<string, ReimburseMaterialTextSection[]>> {
  const result = new Map<string, ReimburseMaterialTextSection[]>();
  if (!materials.length) return result;
  const uploaded: UploadedFileRef[] = [];
  for (let index = 0; index < materials.length; index += 1) {
    const material = materials[index];
    onProgress?.({ stage: 'uploading', completed: index, total: materials.length, fileName: material.fileName });
    uploaded.push(await uploadMaterial(material, signal));
  }
  onProgress?.({ stage: 'parsing', completed: 0, total: materials.length });
  const parsed = await parseUploadedDocuments({
    uploadedFiles: uploaded,
    collectDetailSections: collectParsedSections,
    signal
  });
  const parsedSections = parsed.sections.length
    ? parsed.sections
    : extractWorkflowDocumentPayloads(parsed.answer).map((payload, index) => ({
        fileName: payload.fileName || uploaded[index]?.name || '',
        uploadId: uploaded[index]?.uploadId || '',
        markdown: payload.markdown
      }));

  materials.forEach((material, index) => {
    const uploadedFile = uploaded[index];
    const parsedSection = parsedSections.find(section => section.uploadId === material.materialId)
      || parsedSections.find(section => comparableFileName(section.fileName || '') === comparableFileName(material.fileName))
      || parsedSections.find(section => comparableFileName(section.fileName || '') === comparableFileName(uploadedFile?.name || ''));
    if (parsedSection?.markdown?.trim()) {
      result.set(material.materialId, textSectionsFromMarkdown(material, parsedSection.markdown));
    }
  });
  return result;
}

function metadataFromAnnotation(annotation: {
  tag: string;
  values: string[];
  confidence: unknown;
  reason: string;
  requiresReview: boolean;
  evidence: unknown;
}): ReimburseMaterialMetadata {
  const value = annotation.values.map(text).filter(Boolean).join('；');
  return {
    tag: annotation.tag,
    key: annotation.tag,
    label: annotation.tag,
    value,
    normalizedValue: value,
    evidence: Array.isArray(annotation.evidence)
      ? annotation.evidence
      : annotation.evidence ? [annotation.evidence] : [],
    confidence: typeof annotation.confidence === 'number' ? annotation.confidence : null,
    status: annotation.requiresReview ? 'review' : 'auto'
  };
}

async function extractMetadataForMaterials(
  materials: ReimburseReviewMaterial[],
  signal: AbortSignal | undefined,
  onProgress: ((progress: ReimburseMaterialContextProgress) => void) | undefined
): Promise<Map<string, ReimburseMaterialMetadata[]>> {
  const ownerBySection = new Map<string, string>();
  const sections = materials.flatMap(material => (material.textSections || []).map(section => {
    ownerBySection.set(section.sectionId, material.materialId);
    return {
      sectionId: section.sectionId,
      titlePath: section.title ? [section.title] : [],
      text: section.text
    };
  }));
  if (!sections.length) return new Map();
  onProgress?.({ stage: 'extracting', completed: 0, total: materials.length });
  const collection = await extractDocumentMetadata({
    documentId: `reimburse-metadata-${Date.now()}`,
    filename: materials.length === 1 ? materials[0].fileName : `报销材料包-${materials.length}份`,
    target: 'reimburse',
    sections,
    signal
  });
  const result = new Map<string, ReimburseMaterialMetadata[]>();
  collection.results.forEach(section => {
    const materialId = ownerBySection.get(section.sectionId);
    if (!materialId) return;
    const current = result.get(materialId) || [];
    section.annotations.forEach(annotation => {
      const field = metadataFromAnnotation(annotation);
      if (field.value) current.push(field);
    });
    result.set(materialId, current);
  });
  return result;
}

/**
 * 发票报销中间态：
 * 1. 有 Metadata：直接返回并展示；
 * 2. 无 Metadata、有原文 Section：补做 Metadata 提取；
 * 3. 两者都无：先批量解析文件恢复 Section，再统一提取 Metadata。
 */
export async function ensureReimburseMaterialContexts(
  materials: ReimburseReviewMaterial[],
  options: {
    signal?: AbortSignal;
    onProgress?: (progress: ReimburseMaterialContextProgress) => void;
  } = {}
): Promise<ReimburseReviewMaterial[]> {
  const { signal, onProgress } = options;
  const cached = materials.map(material => {
    if (materialHasAuditContext(material)) return material;
    const context = materialContextCache.get(cacheKey(material));
    return context ? { ...material, ...context } : material;
  });
  const missingMetadata = cached.filter(material => !materialHasAuditContext(material));
  if (!missingMetadata.length) return cached;

  const withoutSections = missingMetadata.filter(material => !hasTextSections(material));
  const parsedSections = await parseMaterialsWithoutSections(withoutSections, signal, onProgress);
  const withSections = cached.map(material => {
    const textSections = parsedSections.get(material.materialId);
    return textSections?.length
      ? { ...material, documentId: material.documentId || `parsed:${material.materialId}`, textSections }
      : material;
  });
  const unresolvedSections = withSections.filter(material => (
    !materialHasAuditContext(material) && !hasTextSections(material)
  ));
  if (unresolvedSections.length) {
    throw new Error(`以下材料解析后未返回可用原文：${unresolvedSections.map(item => item.fileName || item.materialId).join('、')}`);
  }

  const metadataTargets = withSections.filter(material => !materialHasAuditContext(material));
  const metadataById = await extractMetadataForMaterials(metadataTargets, signal, onProgress);
  const enriched = withSections.map(material => {
    if (materialHasAuditContext(material)) return material;
    const metadata = metadataById.get(material.materialId) || [];
    if (!metadata.length) return material;
    const next = { ...material, metadata };
    materialContextCache.set(cacheKey(material), {
      textSections: next.textSections || [],
      metadata
    });
    return next;
  });
  const unresolvedMetadata = enriched.filter(material => !materialHasAuditContext(material));
  if (unresolvedMetadata.length) {
    throw new Error(`以下材料未提取到可展示 Metadata：${unresolvedMetadata.map(item => item.fileName || item.materialId).join('、')}`);
  }
  onProgress?.({ stage: 'ready', completed: missingMetadata.length, total: missingMetadata.length });
  return enriched;
}
