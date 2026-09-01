/**
 * 值清洗工具函数（统一实现）。
 *
 * 背景：text()/numberValue()/toNumber()/isRecord()/dateKey() 等清洗逻辑
 * 原本散落在 10+ 文件（financing-derivations、financing-upload、
 * financing-use-cases、local-financing-repository、audit-review-session-store、
 * metadata-registry、upload-review-state、audit-review-bridge、agent-data、
 * storage/*、fastgpt/* 等），同类逻辑各写一份，改口径需多处同步。
 * 本文件收敛全部公共清洗函数，取各现有实现中最完善版本合并，签名保持兼容。
 */

/** 空值 → ''，其余转字符串并 trim（financing-derivations / use-cases 带 fallback 版本）。 */
export function text(value: unknown, fallback = ''): string {
  const result = String(value ?? '').trim();
  return result || fallback;
}

/** 不 trim 的字符串化（metadata-registry / upload-review-document-model 等保持原样语义）。 */
export function stringValue(value: unknown): string {
  return value == null ? '' : String(value);
}

/**
 * 解析数值：去千分位/币种符号/空格，无效或空（含 '--'）返回 fallback（默认 0）。
 * 取 financing-derivations 最完善版本，行为与拆前一致。
 */
export function numberValue(value: unknown, fallback = 0): number {
  if (typeof value === 'number') return Number.isFinite(value) ? value : fallback;
  const valueText = String(value ?? '').replace(/[,，\s]/g, '').replace(/[￥¥]/g, '').trim();
  if (!valueText || valueText === '--') return fallback;
  const result = Number(valueText.replace(/[^\d.+-]/g, ''));
  return Number.isFinite(result) ? result : fallback;
}

/** toNumber 与 numberValue 语义一致（agent-data 历史别名，签名兼容）。 */
export function toNumber(value: unknown, fallback = 0): number {
  return numberValue(value, fallback);
}

/** 是否普通对象（非 null、非数组），全部散落文件实现一致。 */
export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** isRecord 的便捷返回值版本：非普通对象返回空对象（review-dataset-store 语义）。 */
export function asRecord(value: unknown): Record<string, unknown> {
  return isRecord(value) ? value : {};
}

/**
 * 归一化日期为 YYYY-MM-DD（容错清洗版，支持 Date 实例与多种格式）。
 * 解析失败返回原文前 10 位（financing-derivations 语义，有测试保护）。
 */
export function dateKey(value: unknown): string {
  if (!value) return '';
  const valueText = String(value).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(valueText)) return valueText;
  // Excel 序列号日期（1900 日期系统：1 = 1900-01-01；60 = 1900-02-29 假闰日，兼容跳过）。
  // 客户台账（如现金流事件表）常以序列号存储日期，不转换会导致事件日期全无效、预测曲线全平。
  if (/^\d{5}(?:\.\d+)?$/.test(valueText)) {
    const serial = Math.floor(Number(valueText));
    if (serial >= 2958466) return valueText.slice(0, 10); // ≥9999-12-31 超界，交回原文
    const ms = Math.round((serial - 25569) * 86400000); // 1970-01-01 = 25569
    const date = new Date(ms);
    const pad = (item: number): string => String(item).padStart(2, '0');
    return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`;
  }
  const date = value instanceof Date
    ? new Date(value)
    : new Date(valueText.replace(/[./年]/g, '-').replace(/月/g, '-').replace(/日/g, ''));
  if (Number.isNaN(date.getTime())) return valueText.slice(0, 10);
  const pad = (item: number): string => String(item).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** 严格版 dateKey：解析失败返回 ''（agent-data 历史语义，供依赖空串过滤的调用方）。 */
export function dateKeyStrict(value: unknown): string {
  const result = dateKey(value);
  return /^\d{4}-\d{2}-\d{2}$/.test(result) ? result : '';
}
