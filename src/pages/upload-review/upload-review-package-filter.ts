// 当前资料包文件过滤（R2 content 模式数据边界）：
// 判断一个 source 是否属于当前 ReviewPackage，只保留包内文件进入 legacy 解析/审阅/页签链路。
//
// 匹配不只看文件名：同时按 uploadId / sourceKey / slotId 归属判定，且携带真实内容
// （markdown/content）或 URL（previewUrl/url）的 source 不因文件名归一差异被误杀——
// 真实上传方案必须进入预览，不能只按名字过滤（避免 Audit/ReviewFileNav 组包后空态）。

import type { ReviewPackageFile } from '../../types/upload-review';

/** source 的最小形状（UploadReviewSourceInput / File 的兼容视图；扩展字段走 index signature）。 */
export interface ReviewPackageSourceLike {
  file?: File;
  uploadId?: unknown;
  sourceKey?: unknown;
  slotId?: unknown;
  markdown?: unknown;
  content?: unknown;
  previewUrl?: unknown;
  url?: unknown;
  [key: string]: unknown;
}

function stringValue(value: unknown): string {
  return value == null ? '' : String(value);
}

/** 是否属于当前包：名字 / uploadId / sourceKey / 同 slot 携带真实内容或 URL 四种判定。 */
export function isReviewPackageSource(
  source: unknown,
  pkgFiles: ReviewPackageFile[]
): boolean {
  if (!pkgFiles.length) return true;
  const record = (source instanceof File ? { file: source } : source) as ReviewPackageSourceLike | null;
  if (!record || typeof record !== 'object') return false;

  const name = stringValue(record.file?.name);
  const base = name.replace(/\.[^.]+$/, '');
  const allowedNames = new Set(pkgFiles.map(file => stringValue(file.fileId || file.fileName || '').replace(/\.[^.]+$/, '')));
  const allowedFullNames = new Set(pkgFiles.map(file => stringValue(file.fileId || file.fileName || '')));
  // .md 重建名 ↔ 原始名（如 申请材料.md ↔ 申请材料.docx）：去扩展名归一后匹配即属当前包。
  if (allowedNames.has(base) || allowedFullNames.has(name)) return true;

  const uploadId = stringValue(record.uploadId);
  const sourceKey = stringValue(record.sourceKey);
  if (uploadId && pkgFiles.some(file => stringValue(file.uploadId) === uploadId)) return true;
  if (sourceKey && pkgFiles.some(file => stringValue(file.sourceKey) === sourceKey)) return true;

  // 包内存在同 slot 归属且该 source 携带真实内容/URL：视为当前包文件（不因名字归一差异丢失）。
  const slotId = stringValue(record.slotId);
  if (slotId && pkgFiles.some(file => stringValue(file.slotId) === slotId)) {
    const hasRealContent = Boolean(
      stringValue(record.markdown ?? record.content).trim()
      || stringValue(record.previewUrl ?? record.url).trim()
    );
    if (hasRealContent) return true;
  }
  return false;
}

/** 过滤输入列表：只保留当前包文件；包为空时不过滤（宿主未注入数据边界时保持原样）。 */
export function filterToReviewPackageFiles<T>(input: T[], pkgFiles: ReviewPackageFile[]): T[] {
  if (!pkgFiles.length) return input;
  return input.filter(source => isReviewPackageSource(source, pkgFiles));
}
