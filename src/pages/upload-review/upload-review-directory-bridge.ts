// 上传审阅 DirectoryBar 接入桥：把 legacy 状态（reviewFiles / documentExtractions / 暂存 key 族）
// 归一化为 DirectoryBar 组件数据契约的纯函数集合。
// 本模块不依赖 DOM / Vue / window（storage 通过参数注入），便于单测与在 UploadReviewPanel 中复用。
// 规格依据：v3/docs/ux改造/scope-rails-spec.md §1.4 + v3/docs/ux改造/upload-review.md R1-R4。

import { metadataRegistry } from '../../services/metadata/metadata-registry';
import type {
  MetadataExtractionResult,
  ReviewContext,
  ReviewContextOptions,
  ReviewFeatures,
  ReviewMode,
  ReviewPackage,
  ReviewPackageFile
} from '../../types/upload-review';
import type { DirectoryFile, DirectoryGroup, DirectoryKeyframe, DirectoryPackage } from '../../components/scope-rails/DirectoryBar.vue';

/** 暂存 key 前缀族（与 bootstrap.ts L162-166 对齐，不新增散落 key） */
export const STASH_KEY_PREFIXES = {
  mappingDraft: 'bon_mapping_draft_v2_',
  documentMetadata: 'bon_document_metadata_extractions_v1_',
  documentRemarks: 'bon_document_selection_remarks_v1_'
} as const;

/** 异常聚合组的固定 key（DirectoryBar 分组点击时页面据此定位聚合条） */
export const ABNORMAL_GROUP_KEY = '__abnormal__';

/** 无 slot 文件的统一包 id（与 buildDirectoryPackages 的 '__noslot__' 对齐，R0 契约导出常量） */
export const NOSLOT_PACKAGE_ID = '__noslot__';

interface BridgeFileLike {
  fileName?: string;
  [key: string]: unknown;
}

interface BridgeSlotFileLike {
  fileName?: string;
  slotId?: string;
  slotLabel?: string;
  [key: string]: unknown;
}

/** reviewFiles → DirectoryFile[]（key 用 fileName，空文件名回退序号） */
export function buildDirectoryFiles(files: BridgeFileLike[] | unknown[] | undefined | null): DirectoryFile[] {
  if (!Array.isArray(files)) return [];
  return files
    .map((raw, index) => {
      const file = raw && typeof raw === 'object' ? raw as BridgeFileLike : null;
      const name = String(file?.fileName || file?.name || '').trim();
      return { key: name || `file-${index + 1}`, name: name || `文件 ${index + 1}` };
    })
    .filter(Boolean);
}

/**
 * reviewFiles → 卡片包列表（按 slotId 分组，slot 即卡片包）。
 * 同 slot 文件归一个包，label 取 slotLabel（缺省回退「卡片包 n」）；
 * 无 slot 的文件统一归入「其他文件」包，保证始终至少 1 个包。
 */
export function buildDirectoryPackages(
  files: BridgeSlotFileLike[] | unknown[] | undefined | null
): DirectoryPackage[] {
  if (!Array.isArray(files) || !files.length) return [];
  const groups = new Map<string, { label: string; count: number }>();
  files.forEach((raw, index) => {
    const file = raw && typeof raw === 'object' ? raw as BridgeSlotFileLike : null;
    const slotId = String(file?.slotId || '').trim();
    const key = slotId || '__noslot__';
    const label = String(file?.slotLabel || '').trim()
      || (slotId ? `卡片包 ${index + 1}` : '其他文件');
    const existing = groups.get(key);
    if (existing) existing.count += 1;
    else groups.set(key, { label, count: 1 });
  });
  return [...groups.entries()].map(([key, group]) => ({
    key,
    label: group.label,
    fileCount: group.count
  }));
}

/** 当前文件 index 所属的包下标（0-based；越界收敛到首/末包） */
export function packageIndexForFile(
  packages: DirectoryPackage[] | undefined | null,
  fileIndex: number
): number {
  if (!Array.isArray(packages) || !packages.length) return 0;
  let acc = 0;
  for (let i = 0; i < packages.length; i += 1) {
    acc += packages[i].fileCount;
    if (fileIndex < acc) return i;
  }
  return Math.max(0, packages.length - 1);
}

/** 第 packageIndex 个包的起始文件下标（0-based，用于包切换定位包内首个文件） */
export function packageStartIndex(
  packages: DirectoryPackage[] | undefined | null,
  packageIndex: number
): number {
  if (!Array.isArray(packages)) return 0;
  let start = 0;
  for (let i = 0; i < packageIndex; i += 1) start += packages[i]?.fileCount || 0;
  return start;
}

/**
 * 字段分组子胶囊：按 metadataRegistry.tagGroupsForTable(target, tableId) 组名构建编号分组，
 * 末尾附加「异常聚合(N)」组（status === 'needs_review' 的字段数；无异常时不附加）。
 * 规格 R2 的「合同要素 / 金额条款 / 日期与签署」为示例形态，真实组名来自 registry 表级分组。
 */
export function buildDirectoryGroups(
  target: string,
  tableId: string,
  fields: MetadataExtractionResult['fields'] = []
): DirectoryGroup[] {
  const groups: DirectoryGroup[] = [];
  const registryGroups = metadataRegistry.tagGroupsForTable(target, tableId) || [];
  registryGroups.forEach((group) => {
    if (!group.name) return;
    groups.push({
      key: group.name,
      label: group.name,
      no: groups.length + 1,
      tone: 'normal'
    });
  });
  const abnormalCount = fields.filter(field => field.status === 'needs_review').length;
  if (abnormalCount > 0) {
    groups.push({
      key: ABNORMAL_GROUP_KEY,
      label: '异常聚合',
      no: groups.length + 1,
      count: abnormalCount,
      tone: 'risk',
      priorityExpand: true
    });
  }
  return groups;
}

/** documentExtractions → 完成度徽章与待确认计数（filledFieldCount/invalidFieldCount 缺失时按字段回退计算） */
export function buildDirectoryCounts(
  extraction: Partial<MetadataExtractionResult> | undefined | null
): { doneCount: number; totalCount: number; pendingCount: number } {
  const fields = Array.isArray(extraction?.fields) ? extraction.fields : [];
  const hasValue = (field: MetadataExtractionResult['fields'][number]): boolean =>
    field.normalizedValue != null && String(field.normalizedValue).trim() !== '';
  const doneCount = Number.isFinite(Number(extraction?.filledFieldCount))
    ? Number(extraction?.filledFieldCount)
    : fields.filter(hasValue).length;
  const pendingCount = Number.isFinite(Number(extraction?.invalidFieldCount))
    ? Number(extraction?.invalidFieldCount)
    : fields.filter(field => field.status === 'needs_review').length;
  return { doneCount, totalCount: fields.length, pendingCount };
}

/** 滚动进度（0..1）：reviewBody/reviewContent 滚动驱动，rAF 节流由调用方负责 */
export function computeReviewProgress(scrollTop: number, scrollHeight: number, clientHeight: number): number {
  const max = scrollHeight - clientHeight;
  if (!Number.isFinite(scrollTop) || max <= 0) return 0;
  return Math.max(0, Math.min(1, scrollTop / max));
}

/**
 * 章节关键帧：document.sections 对应的 .document-section DOM → { id, label, at }
 * at = offsetTop / content.scrollHeight 归一化（clamp 0.01..0.99，规格 §1.4 历史册先例）。
 */
export function buildDirectoryKeyframes(
  sectionElements: HTMLElement[],
  content: HTMLElement | null | undefined
): DirectoryKeyframe[] {
  if (!content || !Array.isArray(sectionElements)) return [];
  const scrollHeight = Math.max(1, content.scrollHeight);
  return sectionElements
    .map((section) => {
      const id = section.dataset.sectionId || '';
      if (!id) return null;
      const title = section.querySelector<HTMLElement>('.document-section-title, h2');
      const label = (title?.textContent || '').trim() || '章节';
      const at = Math.max(0.01, Math.min(0.99, section.offsetTop / scrollHeight));
      return { id, label, at };
    })
    .filter((item): item is DirectoryKeyframe => Boolean(item));
}

/** 当前命中的关键帧 id：视口内第一个 section（用于 .is-active 高亮） */
export function findActiveKeyframeId(
  sectionElements: HTMLElement[],
  containerTop: number,
  offset = 8
): string {
  const first = sectionElements.find(section => {
    const rect = section.getBoundingClientRect();
    return rect.top >= containerTop - offset;
  });
  return first?.dataset.sectionId || '';
}

/**
 * 扫描是否存在可恢复的审阅进度（任一暂存前缀族有 key 且值非空）。
 * 与 bootstrap 分片暂存（R4）对齐：只检测「审阅进度」类 key，折叠态/侧栏展开态不计入。
 */
export function scanStashKeys(target: string, storage: Pick<Storage, 'key' | 'getItem' | 'length'>): boolean {
  const prefixes = [
    `${STASH_KEY_PREFIXES.mappingDraft}${target}::`,
    `${STASH_KEY_PREFIXES.documentMetadata}${target}`,
    `${STASH_KEY_PREFIXES.documentRemarks}${target}`
  ];
  for (let i = 0; i < storage.length; i += 1) {
    const key = storage.key(i);
    if (!key) continue;
    if (prefixes.some(prefix => key.startsWith(prefix))) {
      const value = storage.getItem(key);
      if (value) return true;
    }
  }
  return false;
}

/** 放弃恢复：清除本 target 全部审阅进度暂存 key（恢复浮层「放弃」，R4） */
export function clearStashKeys(target: string, storage: Pick<Storage, 'key' | 'removeItem' | 'length'>): number {
  const prefixes = [
    `${STASH_KEY_PREFIXES.mappingDraft}${target}::`,
    `${STASH_KEY_PREFIXES.documentMetadata}${target}`,
    `${STASH_KEY_PREFIXES.documentRemarks}${target}`
  ];
  const keysToRemove: string[] = [];
  for (let i = 0; i < storage.length; i += 1) {
    const key = storage.key(i);
    if (key && prefixes.some(prefix => key.startsWith(prefix))) keysToRemove.push(key);
  }
  keysToRemove.forEach(key => storage.removeItem(key));
  return keysToRemove.length;
}

// ============ R0：ReviewPackage 数据边界契约（纯函数，不依赖 DOM / Vue / window） ============
// 依据 docs/审阅架构重构计划.md R0：当前资料包选择、包内文件过滤、空包、自由上传兼容。
// 既有 DirectoryBar 桥函数（buildDirectoryFiles / buildDirectoryPackages 等）保持不变。

/** 归一化可选字符串（空/缺失返回 undefined，与既有桥函数风格一致） */
function optionalString(value: unknown): string | undefined {
  const result = String(value ?? '').trim();
  return result || undefined;
}

/** 文件包归属键：显式 packageId 优先，其次 target+scene 组合；slotId 只是包内分组/文件归属，不构成包边界。 */
export function packageIdOfFile(file: BridgeSlotFileLike | unknown): string {
  if (!file || typeof file !== 'object') return NOSLOT_PACKAGE_ID;
  const record = file as BridgeSlotFileLike & { packageId?: unknown; target?: unknown; scene?: unknown };
  const explicit = String(record.packageId ?? '').trim();
  if (explicit) return explicit;
  const target = String(record.target ?? '').trim();
  const scene = String(record.scene ?? '').trim();
  if (target && scene) return `${target}:${scene}`;
  return NOSLOT_PACKAGE_ID;
}

/** 归一化单个文件为 ReviewPackageFile：无文件名（无法定位）的文件不入包。 */
function toReviewPackageFile(raw: unknown, index: number): ReviewPackageFile | null {
  if (!raw || typeof raw !== 'object') return null;
  const file = raw as BridgeSlotFileLike;
  const fileName = String(file.fileName || file.name || '').trim();
  if (!fileName) return null;
  const uploadId = String(file.uploadId || '').trim();
  const slotId = String(file.slotId || '').trim();
  const slotIndex = file.slotIndex == null || file.slotIndex === ''
    ? null
    : Number(file.slotIndex);
  return {
    fileId: fileName || uploadId || `file-${index + 1}`,
    fileName,
    uploadId: uploadId || undefined,
    sourceKey: optionalString(file.sourceKey),
    previewUrl: optionalString(file.previewUrl || file.url),
    sourceKind: optionalString(file.sourceKind),
    // 包归属（R2：packageId 独立于 slotId）：透传显式包键与 target+scene，供 packageIdOfFile 识别。
    packageId: optionalString(file.packageId),
    packageLabel: optionalString(file.packageLabel),
    target: optionalString(file.target),
    scene: optionalString(file.scene),
    slotId: slotId || undefined,
    slotIndex,
    slotLabel: optionalString(file.slotLabel),
    tableId: optionalString(file.tableId),
    markdown: optionalString(file.markdown)
  };
}

/**
 * 按当前资料包筛选文件：给定全局文件列表与包 id（packageIdOfFile 包键，见 R2 契约），返回包内文件。
 * 包内文件保留 slotId（slot 是包内分组/文件归属，不作为包边界）。
 * 未指定包 id 时默认取 NOSLOT 包（自由上传场景全部文件无包归属 → 返回全部）。
 */
export function selectPackageFiles(
  files: unknown[] | undefined | null,
  packageId?: string
): ReviewPackageFile[] {
  if (!Array.isArray(files)) return [];
  const targetId = String(packageId || '').trim() || NOSLOT_PACKAGE_ID;
  return files
    .map((raw, index) => toReviewPackageFile(raw, index))
    .filter((file): file is ReviewPackageFile => Boolean(file) && packageIdOfFile(file) === targetId);
}

/**
 * 从全局文件列表构建资料包列表（R2 包边界：packageId 独立于 slotId；一包 = 一个场景资料包）。
 * 包内保留该包全部 slot 文件（slotId 仅作分组/归属，不拆包）；
 * 无包归属的文件归入 NOSLOT 单包（自由上传兼容）。
 */
export function buildReviewPackages(files: unknown[] | undefined | null): ReviewPackage[] {
  if (!Array.isArray(files) || !files.length) return [];
  const packages = new Map<string, ReviewPackage>();
  files.forEach((raw, index) => {
    const file = toReviewPackageFile(raw, index);
    if (!file) return;
    const packageId = packageIdOfFile(file);
    const existing = packages.get(packageId);
    if (existing) {
      existing.files.push(file);
      existing.fileCount = existing.files.length;
      return;
    }
    const label = String(file.packageLabel || '') || (packageId === NOSLOT_PACKAGE_ID ? '其他文件' : `资料包 ${index + 1}`);
    packages.set(packageId, {
      packageId,
      label,
      files: [file],
      fileCount: 1
    });
  });
  return [...packages.values()].map((pkg, pkgIndex) => ({ ...pkg, index: pkgIndex }));
}

/** 构建空资料包（空包兜底；label 缺省「其他文件」，适配自由上传）。 */
export function emptyReviewPackage(label?: string): ReviewPackage {
  return {
    packageId: NOSLOT_PACKAGE_ID,
    label: label || '其他文件',
    files: [],
    fileCount: 0,
    index: 0
  };
}

/** 包内文件下标收敛：空包返回 -1；越界收敛到首/末文件。 */
export function clampPackageFileIndex(
  pkg: ReviewPackage | undefined | null,
  activeIndex: number
): number {
  const count = pkg?.files?.length || 0;
  if (!count) return -1;
  return Math.max(0, Math.min(Number.isFinite(activeIndex) ? Math.trunc(activeIndex) : 0, count - 1));
}

/** 包内文件导航：相对步进（+1 下一个 / -1 上一个），空包返回 -1，到达包边界后不再越界。 */
export function stepPackageFileIndex(
  pkg: ReviewPackage | undefined | null,
  activeIndex: number,
  delta: number
): number {
  const current = clampPackageFileIndex(pkg, activeIndex);
  if (current < 0) return -1;
  const next = current + (Number.isFinite(delta) ? Math.trunc(delta) : 0);
  return clampPackageFileIndex(pkg, next);
}

/** 包内当前文件：空包或越界返回 undefined。 */
export function packageFileAt(
  pkg: ReviewPackage | undefined | null,
  activeIndex: number
): ReviewPackageFile | undefined {
  const index = clampPackageFileIndex(pkg, activeIndex);
  return index < 0 ? undefined : pkg?.files?.[index];
}

/** 归一化 mode 为合法 ReviewMode（'inline' 视为 embedded 的 legacy 别名；未知值回退 page）。 */
export function normalizeReviewMode(value: unknown): ReviewMode {
  const mode = String(value || '').trim();
  if (mode === 'page' || mode === 'drawer' || mode === 'embedded' || mode === 'readonly') return mode;
  if (mode === 'inline') return 'embedded';
  return 'page';
}

/**
 * R0 默认能力矩阵（mode 预设，对应重构计划「默认能力」表）。
 * page：自渲染顶栏 + 场景包导航；drawer：由抽屉外壳负责顶栏；embedded：能力由场景负责；
 * readonly：只读证据查看，不触发上传 API / confirmed 回流。
 */
export function defaultReviewFeatures(mode: ReviewMode | string): ReviewFeatures {
  switch (normalizeReviewMode(mode)) {
    case 'readonly':
      return {
        showFileNav: true,
        showPackageNav: false,
        showMetadata: true,
        editableMetadata: false,
        showAddFile: false,
        showUndo: false,
        showConfirm: false,
        showProgress: false,
        contentEditable: false
      };
    case 'drawer':
      return {
        showFileNav: true,
        showPackageNav: false,
        showMetadata: true,
        editableMetadata: true,
        showAddFile: true,
        showUndo: true,
        showConfirm: true,
        showProgress: true,
        contentEditable: true
      };
    case 'embedded':
      return {
        showFileNav: false,
        showPackageNav: false,
        showMetadata: true,
        editableMetadata: true,
        showAddFile: false,
        showUndo: false,
        showConfirm: false,
        showProgress: false,
        contentEditable: true
      };
    case 'page':
    default:
      return {
        showFileNav: true,
        showPackageNav: true,
        showMetadata: true,
        editableMetadata: true,
        showAddFile: true,
        showUndo: true,
        showConfirm: true,
        showProgress: true,
        contentEditable: true
      };
  }
}

/** 构建审阅上下文：场景 + 当前包 + 能力配置（features 缺省取 mode 预设，支持局部覆盖）。 */
export function buildReviewContext(options: ReviewContextOptions): ReviewContext {
  const mode = normalizeReviewMode(options.mode);
  const features = { ...defaultReviewFeatures(mode), ...(options.features || {}) };
  return {
    target: String(options.target || '').trim() || 'unknown',
    scene: String(options.scene || '').trim(),
    mode,
    package: options.package,
    features
  };
}
