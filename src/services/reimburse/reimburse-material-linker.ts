// 报销材料关联层：保留上传文件、Excel 行、图片与报销单之间的可追溯关系。
// 该模块只做确定性关联，不让 AI 根据金额、商户名等字段猜测归属。

export type ReimburseMaterialKind =
  | 'invoice'
  | 'payment'
  | 'application'
  | 'approval'
  | 'travel'
  | 'menu'
  | 'other';

export type ReimburseMaterialLinkStatus = 'linked' | 'unlinked';

export interface ReimburseMaterialMetadata {
  tag: string;
  key: string;
  label: string;
  value: string;
  normalizedValue: string;
  evidence: unknown[];
  confidence: number | null;
  status: string;
}

/** 文档解析后的原文 Section；保留来源 ID，供审核 Payload 精确回溯。 */
export interface ReimburseMaterialTextSection {
  sectionId: string;
  title?: string;
  text: string;
}

export interface ReimburseMaterialReference {
  materialId: string;
  claimId: string;
  linkStatus: ReimburseMaterialLinkStatus;
  kind: ReimburseMaterialKind;
  fileIndex: number;
  fileName: string;
  uploadId: string;
  sourceKey: string;
  previewUrl: string;
  documentId: string;
  imageId: string;
  imageUrl: string;
  sectionId: string;
  sheetName: string;
  rowIndex: number | null;
  cellRef: string;
  source: 'file' | 'sheet-row' | 'image';
  /** PDF/Word 远程解析结果；图片字段只作为 metadata，不伪造文字 Section。 */
  textSections?: ReimburseMaterialTextSection[];
  metadata?: ReimburseMaterialMetadata[];
}

interface UnknownRecord {
  [key: string]: unknown;
}

function recordOf(value: unknown): UnknownRecord {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? value as UnknownRecord
    : {};
}

function textOf(value: unknown): string {
  return String(value ?? '').trim();
}

/** 预览地址净化：blob: 是会话级资源，持久化/跨会话消费必然 404，一律视为无地址。
 * 旧确认快照可能已存入 blob: 地址，这里在装配层统一拦下。 */
function durableUrl(value: unknown): string {
  const url = textOf(value);
  return /^blob:/i.test(url) ? '' : url;
}

function explicitClaimId(value: UnknownRecord): string {
  return textOf(value.claimId || value.reimburseClaimId || value.expenseClaimId);
}

function materialKind(value: UnknownRecord): ReimburseMaterialKind {
  const text = `${textOf(value.slotId)} ${textOf(value.slotLabel)} ${textOf(value.fileName || value.name)}`;
  if (/发票|invoice/i.test(text)) return 'invoice';
  if (/支付|回单|流水|payment/i.test(text)) return 'payment';
  if (/审批|approval/i.test(text)) return 'approval';
  if (/申请|报销单|application/i.test(text)) return 'application';
  if (/行程|出差|travel/i.test(text)) return 'travel';
  if (/菜单|结账|消费明细|menu/i.test(text)) return 'menu';
  return 'other';
}

function stableId(prefix: string, ...parts: unknown[]): string {
  const value = parts.map(textOf).join(':');
  return `${prefix}:${value || 'unknown'}`;
}

function documentTextSections(value: UnknownRecord): ReimburseMaterialTextSection[] {
  const document = recordOf(value.document);
  const blocks = Array.isArray(document.blocks) ? document.blocks.map(recordOf) : [];
  const blockMap = new Map(blocks.map(block => [textOf(block.blockId), textOf(block.text)]));
  const sections = Array.isArray(document.sections) ? document.sections : [];
  const result = sections.map(sectionValue => {
    const section = recordOf(sectionValue);
    const sectionId = textOf(section.sectionId);
    const text = (Array.isArray(section.blockIds) ? section.blockIds : [])
      .map(blockId => blockMap.get(textOf(blockId)) || '')
      .filter(Boolean)
      .join('\n')
      .trim();
    return { sectionId, title: textOf(section.title), text };
  }).filter(section => section.sectionId && section.text);
  if (result.length) return result;
  const rawMarkdown = textOf(document.rawMarkdown || value.markdown || value.content);
  return rawMarkdown
    ? [{ sectionId: `content:${textOf(value.uploadId || value.fileName || value.name) || 'document'}`, text: rawMarkdown }]
    : [];
}

function fileBase(value: UnknownRecord, fileIndex: number): Omit<ReimburseMaterialReference, 'materialId' | 'source' | 'rowIndex' | 'cellRef' | 'sheetName' | 'imageId' | 'imageUrl' | 'sectionId'> {
  const claimId = explicitClaimId(value);
  return {
    claimId,
    linkStatus: claimId ? 'linked' : 'unlinked',
    kind: materialKind(value),
    fileIndex,
    fileName: textOf(value.fileName || value.name),
    uploadId: textOf(value.uploadId || value.sourceId),
    sourceKey: textOf(value.sourceKey),
    previewUrl: durableUrl(value.previewUrl || value.url),
    documentId: textOf(recordOf(value.document).documentId || value.documentId),
    textSections: documentTextSections(value)
  };
}

function imageMarkers(value: UnknownRecord): UnknownRecord[] {
  const document = recordOf(value.document);
  const markers = Array.isArray(document.imageMarkers)
    ? document.imageMarkers
    : Array.isArray(value.imageMarkers) ? value.imageMarkers : [];
  return markers.map(recordOf);
}

function sheetRows(value: UnknownRecord): Array<{ sheetName: string; rows: unknown[]; embeddedImages: UnknownRecord[] }> {
  const sheets = Array.isArray(value.sheets)
    ? value.sheets
    : Array.isArray(value.localSheets) ? value.localSheets : [];
  return sheets.map(sheetValue => {
    const sheet = recordOf(sheetValue);
    const block = recordOf(sheet.block);
    const rows = Array.isArray(block.rows) ? block.rows : [];
    const embeddedImages = Array.isArray(sheet.embeddedImages)
      ? sheet.embeddedImages.map(recordOf)
      : [];
    return { sheetName: textOf(sheet.sheetName), rows, embeddedImages };
  });
}

function claimIdFromRow(row: unknown): string {
  const record = recordOf(row);
  return explicitClaimId(record) || textOf(record['报销单号'] || record['费用报销单号']);
}

/**
 * 构建报销材料清单：
 * - 明确 claimId 的文件/行才标记 linked；
 * - 没有 claimId 的材料保留为 unlinked，后续必须人工补关联；
 * - 不使用金额、日期、人员或商户名进行模糊匹配。
 */
export function buildReimburseMaterialManifest(
  files: unknown[] = [],
  tables: unknown[] = []
): ReimburseMaterialReference[] {
  const result: ReimburseMaterialReference[] = [];
  const tableRows = new Map<string, UnknownRecord>();
  tables.forEach(tableValue => {
    const table = recordOf(tableValue);
    const fileIndex = Number(table.fileIndex);
    const sheetIndex = Number(table.sheetIndex);
    const records = Array.isArray(table.records) ? table.records : [];
    records.forEach((row, rowIndex) => {
      tableRows.set(`${fileIndex}:${sheetIndex}:${rowIndex}`, {
        ...recordOf(row),
        __claimId: claimIdFromRow(row)
      });
    });
  });

  files.forEach((fileValue, fileIndex) => {
    const file = recordOf(fileValue);
    const base = fileBase(file, fileIndex);
    const markers = imageMarkers(file);
    markers.forEach((marker, markerIndex) => {
      const claimId = base.claimId;
      result.push({
        ...base,
        materialId: stableId('image', base.uploadId || base.fileName, marker.imageId || markerIndex),
        claimId,
        linkStatus: claimId ? 'linked' : 'unlinked',
        source: 'image',
        rowIndex: null,
        cellRef: '',
        sheetName: '',
        imageId: textOf(marker.imageId),
        imageUrl: textOf(marker.url),
        sectionId: textOf(marker.sectionId),
        textSections: base.textSections
      });
    });

    const sheets = sheetRows(file);
    if (sheets.length) {
      sheets.forEach((sheet, sheetIndex) => {
          sheet.rows.forEach((_row, rowIndex) => {
          const rowMeta = tableRows.get(`${fileIndex}:${sheetIndex}:${rowIndex}`) || {};
          const claimId = textOf(rowMeta.__claimId) || base.claimId;
          result.push({
            ...base,
            materialId: stableId('row', base.uploadId || base.fileName, sheet.sheetName, rowIndex),
            claimId,
            linkStatus: claimId ? 'linked' : 'unlinked',
            kind: 'application',
            source: 'sheet-row',
            rowIndex,
            cellRef: `${sheet.sheetName}!${rowIndex + 1}`,
            sheetName: sheet.sheetName,
            imageId: '',
            imageUrl: '',
            sectionId: ''
          });
        });
        sheet.embeddedImages.forEach((image, imageIndex) => {
          const rowIndex = Number(image.rowIndex);
          const rowMeta = tableRows.get(`${fileIndex}:${sheetIndex}:${rowIndex}`) || {};
          const claimId = textOf(rowMeta.__claimId) || base.claimId;
          const columnHeader = textOf(image.columnHeader);
          const imageKind = materialKind({ slotLabel: columnHeader, fileName: columnHeader });
          result.push({
            ...base,
            materialId: stableId('embedded-image', base.uploadId || base.fileName, image.imageId || imageIndex),
            claimId,
            linkStatus: claimId ? 'linked' : 'unlinked',
            kind: imageKind === 'other' ? 'other' : imageKind,
            source: 'image',
            rowIndex: Number.isInteger(rowIndex) ? rowIndex : null,
            cellRef: textOf(image.cellRef),
            sheetName: sheet.sheetName,
            imageId: textOf(image.imageId),
            imageUrl: textOf(image.url),
            sectionId: ''
          });
        });
      });
    }

    // PDF 即使存在图片标记，也保留一个 file 材料承载完整文字 Sections。
    if ((!markers.length && !sheets.length) || (Boolean(base.textSections?.length) && !sheets.length)) {
      result.push({
        ...base,
        materialId: stableId('file', base.uploadId || base.fileName, fileIndex),
        source: 'file',
        rowIndex: null,
        cellRef: '',
        sheetName: '',
        imageId: '',
        imageUrl: '',
        sectionId: '',
        textSections: base.textSections
      });
    }
  });
  return result;
}

function normalizeMetadataField(value: unknown): ReimburseMaterialMetadata | null {
  const field = recordOf(value);
  const tag = textOf(field.tag || field.key || field.label);
  const rawValues = Array.isArray(field.values)
    ? field.values
    : field.value == null ? [] : [field.value];
  const valueText = rawValues.map(textOf).filter(Boolean).join('；');
  if (!tag && !valueText) return null;
  return {
    tag,
    key: textOf(field.key),
    label: textOf(field.label || tag),
    value: valueText,
    normalizedValue: textOf(field.normalizedValue || valueText),
    evidence: Array.isArray(field.evidence) ? field.evidence : [],
    confidence: typeof field.confidence === 'number' ? field.confidence : null,
    status: textOf(field.status)
  };
}

/** 将各材料来源的 AI 字段挂回材料；无法定位来源时保留在未归属字段桶，不强行复制。 */
export function attachReimburseMaterialMetadata(
  materials: ReimburseMaterialReference[] = [],
  extractionResults: unknown[] = []
): ReimburseMaterialReference[] {
  const fields = extractionResults.flatMap(result => {
    const record = recordOf(result);
    return Array.isArray(record.fields) ? record.fields : [];
  }).map(normalizeMetadataField).filter((field): field is ReimburseMaterialMetadata => Boolean(field));
  return materials.map(material => {
    const matched = fields.filter(field => field.evidence.some(reference => {
      const evidence = recordOf(reference);
      const evidenceImageId = textOf(evidence.imageId);
      const evidenceFileName = textOf(evidence.fileName || evidence.filename);
      const evidenceDocumentId = textOf(evidence.documentId);
      return (material.imageId && evidenceImageId === material.imageId)
        || (material.fileName && evidenceFileName === material.fileName)
        || (material.documentId && evidenceDocumentId === material.documentId);
    }));
    return matched.length ? { ...material, metadata: matched } : material;
  });
}

export function unlinkedReimburseMaterials(
  materials: ReimburseMaterialReference[] = []
): ReimburseMaterialReference[] {
  return materials.filter(material => material.linkStatus === 'unlinked');
}
