// 付款审核应用层：把 review-dataset 确认数据装配成页面可消费的会话输入（对齐票据/融资 session 定位）。

import { loadReviewDataset } from '../storage/review-dataset-store';
import type { HistoryInvoice, ReimburseClaim } from './reimburse-types';
import type { ReimburseMaterialReference } from './reimburse-material-linker';

export type ReimburseDataSource = 'uploaded' | 'empty';

export interface ReimburseSessionInputs {
  snapshotId: string;
  claims: ReimburseClaim[];
  history: HistoryInvoice[];
  /** 上传审阅阶段保存的材料元数据与来源关系，供点击支付记录时动态检索候选。 */
  materials: ReimburseMaterialReference[];
  source: ReimburseDataSource;
  /** 演示基准日：fixture 带 baselineDate 时以它为「今天」。 */
  today: string;
}

const VALID_CATEGORIES = new Set([
  'travel', 'office', 'entertainment', 'meeting', 'transport', 'consulting',
  'meal', 'phone', 'training'
]);

function parseInvoices(value: unknown): ReimburseClaim['invoices'] {
  if (!Array.isArray(value)) return [];
  return value.map(item => {
    const row = (item ?? {}) as Record<string, unknown>;
    return {
      no: String(row.no ?? ''),
      date: String(row.date ?? ''),
      seller: String(row.seller ?? ''),
      total: Number(row.total) || 0,
      imageUrl: row.imageUrl ? String(row.imageUrl) : undefined
    };
  });
}

function parsePayment(value: unknown): ReimburseClaim['payment'] {
  const row = (value ?? {}) as Record<string, unknown>;
  return {
    no: String(row.no ?? ''),
    date: String(row.date ?? ''),
    payee: String(row.payee ?? ''),
    amount: Number(row.amount) || 0,
    imageUrl: row.imageUrl ? String(row.imageUrl) : undefined
  };
}

/** 预聚合扁平行：发票号码/日期/销售方/金额支持「；」分隔多张发票（对齐单表示例样例）。 */
function splitList(value: unknown): string[] {
  return String(value ?? '').split(/[；;]/).map(item => item.trim()).filter(Boolean);
}

function parseBoolean(value: unknown): boolean | undefined {
  if (value === true || value === false) return value;
  const text = String(value ?? '').trim();
  if (!text) return undefined;
  if (/^(是|已|已备案|true|yes|y|1)$/i.test(text)) return true;
  if (/^(否|未|未备案|false|no|n|0)$/i.test(text)) return false;
  return undefined;
}

/** 从预聚合扁平行（每行一个报销单，发票/支付要素为列）构造嵌套 invoices / payment。 */
function parseFlatClaimInvoices(row: Record<string, unknown>): ReimburseClaim['invoices'] {
  const nos = splitList(row.invoiceNo);
  if (!nos.length) return [];
  const dates = splitList(row.invoiceDate);
  const sellers = splitList(row.sellerName);
  const amounts = splitList(row.invoiceAmount).map(item => Number(item) || 0);
  return nos.map((no, index) => ({
    no,
    date: dates[index] || '',
    seller: sellers[index] || '',
    total: amounts[index] ?? amounts[0] ?? 0
  }));
}

function parseFlatClaimPayment(row: Record<string, unknown>): ReimburseClaim['payment'] {
  return {
    no: String(row.paymentNo ?? ''),
    date: String(row.paymentDate ?? ''),
    payee: String(row.payeeName ?? ''),
    amount: Number(row.paymentAmount) || 0
  };
}

/** 从 review-dataset 确认快照中提取报销单台账记录；结构不符时按空数据处理。 */
export function parseReimburseClaims(dataset: unknown): ReimburseClaim[] {
  if (!dataset || typeof dataset !== 'object') return [];
  const tables = (dataset as Record<string, unknown>).tables;
  if (!Array.isArray(tables)) return [];
  // 一个客户工作簿可按 Sheet 产生多张同业务表（部分费用报销 / 差旅餐费报销），
  // 必须合并所有 reimburseClaims 表，不能只取第一张导致真实差旅记录丢失。
  const claimTables = tables.filter(item => {
    const row = item as Record<string, unknown>;
    return row?.tableId === 'reimburseClaims' || row?.businessTableId === 'reimburseClaims';
  }) as Record<string, unknown>[];
  const rows = claimTables.flatMap(table => Array.isArray(table.records) ? table.records : []);
  return rows
    .filter((row): row is Record<string, unknown> => Boolean(row) && typeof row === 'object')
    .map((row, index) => {
      const category = String(row.category || 'office');
      // 兼容两种形态：fixture/review-dataset 嵌套（invoices/payment 为对象），
      // 或单表预聚合扁平行（发票/支付要素为列，多发票用「；」分隔，见 T11 示例样例）。
      const hasNestedInvoices = Array.isArray(row.invoices);
      return {
        __id: String(row.__id || `claim-${index + 1}`),
        claimId: String(row.claimId || ''),
        person: String(row.person || ''),
        dept: String(row.dept || ''),
        item: String(row.item || ''),
        amount: Number(row.amount) || 0,
        category: (VALID_CATEGORIES.has(category) ? category : 'office') as ReimburseClaim['category'],
        invoices: hasNestedInvoices ? parseInvoices(row.invoices) : parseFlatClaimInvoices(row),
        payment: hasNestedInvoices ? parsePayment(row.payment) : parseFlatClaimPayment(row),
        note: row.note ? String(row.note) : undefined,
        attendees: row.attendees != null && row.attendees !== '' ? Number(row.attendees) : undefined,
        hotelRate: row.hotelRate != null && row.hotelRate !== '' ? Number(row.hotelRate) : undefined,
        contractFiled: parseBoolean(row.contractFiled),
        duplicateRef: row.duplicateRef ? String(row.duplicateRef) : undefined,
        budgetUsedPct: row.budgetUsedPct != null && row.budgetUsedPct !== '' ? Number(row.budgetUsedPct) : undefined,
        rank: row.rank ? String(row.rank) : undefined,
        rankLabel: row.rankLabel ? String(row.rankLabel) : undefined,
        tripDestination: row.tripDestination ? String(row.tripDestination) : undefined,
        invoiceLocation: row.invoiceLocation ? String(row.invoiceLocation) : undefined,
        approvalStatus: row.approvalStatus === 'pending' || /审批中/.test(String(row.approvalStatus || '')) ? 'pending' : row.approvalStatus ? 'approved' : undefined,
        approvalInitiator: row.approvalInitiator ? String(row.approvalInitiator) : undefined,
        menuItems: Array.isArray(row.menuItems) ? row.menuItems.map(String) : splitList(row.menuItems),
        monthlyTotal: row.monthlyTotal != null && row.monthlyTotal !== '' ? Number(row.monthlyTotal) : undefined,
        monthlyCap: row.monthlyCap != null && row.monthlyCap !== '' ? Number(row.monthlyCap) : undefined,
        singleCap: row.singleCap != null && row.singleCap !== '' ? Number(row.singleCap) : undefined
      } as ReimburseClaim;
    })
    // 员工档案等补充表可能沿用 reimburseClaims 的展示槽，但不是报销实体；
    // 只有带业务主键或有效报销金额的行才进入报销 Session。
    .filter(claim => Boolean(claim.claimId.trim()) || claim.amount > 0);
}

/** 历史已报销发票库（重复报销检测底库，来自确认快照顶层 reimburseHistory）。 */
export function parseReimburseHistory(dataset: unknown): HistoryInvoice[] {
  if (!dataset || typeof dataset !== 'object') return [];
  const value = (dataset as Record<string, unknown>).reimburseHistory;
  if (!Array.isArray(value)) return [];
  return value
    .map(item => {
      const row = (item ?? {}) as Record<string, unknown>;
      return {
        claimId: String(row.claimId ?? ''),
        invoiceNo: String(row.invoiceNo ?? ''),
        amount: Number(row.amount) || 0
      };
    })
    .filter(item => Boolean(item.invoiceNo));
}

/* ---------- 证据影像回填（预览逻辑参考 review 页确认数据文件缓存） ----------
 * 预览地址来源优先级：
 * 1. 报销单自身携带的 imageUrl（AI 解析结果 / 示例数据）；
 * 2. 确认数据集文件缓存（dataset.files[].previewUrl，上传审阅确认时写入）——真实上传的发票/支付记录；
 * 3. 已知示例文件名 → 本地静态示例影像（显式示例链路 previewUrl 为空时兼容）。
 * 不再用本地示例影像循环兜底真实数据：客户上传的报销单缺影像时如实显示「该分组暂无影像」，
 * 避免证据抽屉展示与该报销单无关的演示发票（验收数据真实性要求）。 */

/** 本地示例影像（public/data/reimburse-samples/）：仅用于识别显式示例链路的文件名，
 * 不再作为真实上传数据的兑底影像。 */
const SAMPLE_EVIDENCE_BASE = '/data/reimburse-samples/';
const KNOWN_SAMPLE_FILES = new Set([
  'invoice-kfc.png', 'invoice-starbucks.png', 'invoice-tims.png',
  'payment-01.jpg', 'payment-02.jpg', 'payment-03.jpg', 'payment-04.jpg', 'payment-05.jpg', 'payment-06.jpg'
]);

/** 预览/证据地址白名单校验：blob: 不允许——它只在本会话内有效，持久数据里的 blob 地址必然失效。 */
function safeEvidenceUrl(value: unknown): string {
  const url = String(value ?? '').trim();
  return /^(https?:\/\/|\/|data:image\/)/i.test(url) ? url : ''
}

export interface ReimburseEvidencePools {
  invoices: string[];
  payments: string[];
}

/** 从确认数据集文件缓存收集证据影像地址池（按槽位名 / 文件名分为发票池与支付记录池）。 */
export function collectEvidencePools(dataset: unknown): ReimburseEvidencePools {
  const pools: ReimburseEvidencePools = { invoices: [], payments: [] };
  if (!dataset || typeof dataset !== 'object') return pools;
  const files = (dataset as Record<string, unknown>).files;
  if (!Array.isArray(files)) return pools;
  files.forEach(item => {
    const row = (item ?? {}) as Record<string, unknown>;
    const fileName = String(row.fileName ?? '');
    const slotLabel = String(row.slotLabel ?? '');
    // 非影像/PDF 文件（报销单 xlsx、说明文档）不进入证据池。
    if (!/\.(png|jpe?g|webp|bmp|gif|pdf)$/i.test(fileName)) return;
    // 真实上传：确认数据缓存的 previewUrl；示例文件：previewUrl 为空时回退本地静态路径。
    const url = safeEvidenceUrl(row.previewUrl) || (KNOWN_SAMPLE_FILES.has(fileName) ? `${SAMPLE_EVIDENCE_BASE}${fileName}` : '');
    if (!url) return;
    const text = `${slotLabel} ${fileName}`;
    if (/支付|payment|流水|回单/i.test(text)) pools.payments.push(url);
    else if (/发票|invoice/i.test(text)) pools.invoices.push(url);
  });
  return pools;
}

/** 缺失 imageUrl 的报销单回填证据影像：仅回填确认数据集里的真实上传地址（按序消耗），
 * 池耗尽或无缓存时保持空值——证据抽屉如实显示「该分组暂无影像」，不伪造示例影像。 */
export function backfillEvidenceImages(claims: ReimburseClaim[], dataset: unknown): ReimburseClaim[] {
  const pools = collectEvidencePools(dataset);
  let invoiceCursor = 0;
  let paymentCursor = 0;
  return claims.map(claim => {
    const invoices = claim.invoices.map(invoice => {
      if (invoice.imageUrl) return invoice;
      const url = pools.invoices[invoiceCursor];
      invoiceCursor += 1;
      return url ? { ...invoice, imageUrl: url } : invoice;
    });
    let payment = claim.payment;
    if (payment?.no && !payment.imageUrl) {
      const url = pools.payments[paymentCursor];
      paymentCursor += 1;
      if (url) payment = { ...payment, imageUrl: url };
    }
    return { ...claim, invoices, payment };
  });
}

export function loadReimburseSession(): ReimburseSessionInputs {
  const dataset = loadReviewDataset('reimburse') as (Record<string, unknown> & { baselineDate?: string }) | null;
  const claims = backfillEvidenceImages(parseReimburseClaims(dataset), dataset);
  const materials = Array.isArray(dataset?.reimburseMaterials)
    ? dataset.reimburseMaterials.filter((item): item is ReimburseMaterialReference => (
      Boolean(item) && typeof item === 'object' && !Array.isArray(item)
    ))
    : [];
  return {
    snapshotId: String(dataset?.confirmedAt || ''),
    claims,
    history: parseReimburseHistory(dataset),
    materials,
    source: claims.length ? 'uploaded' : 'empty',
    today: String(dataset?.baselineDate || '') || new Date().toISOString().slice(0, 10)
  };
}
