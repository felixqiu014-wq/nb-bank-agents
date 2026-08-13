// 文本工具：只做字符串清洗和安全展示，不依赖 DOM 之外的业务状态。

export function cleanText(value = ''): string {
  return String(value ?? '')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .replace(/\uFEFF/g, '')
    .replace(/\u00A0/g, ' ');
}

export function trimCleanText(value = ''): string {
  return cleanText(value).trim();
}

export function escapeHtml(value = ''): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function safeJsonParse(value: string, fallback: unknown = null): unknown {
  try {
    return JSON.parse(value);
  } catch {
    return fallback;
  }
}
