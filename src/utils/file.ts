// 文件工具：统一文件大小展示、扩展名和常见 MIME 类型判断。

export function formatFileSize(size = 0): string {
  const value = Number(size || 0);
  if (value < 1024) return `${value} B`;
  if (value < 1024 * 1024) return `${(value / 1024).toFixed(1)} KB`;
  return `${(value / 1024 / 1024).toFixed(1)} MB`;
}

export function extOf(filename = ''): string {
  return String(filename).split('.').pop()?.toLowerCase() || '';
}

export function contentTypeOf(input: string | Pick<File, 'name' | 'type'> = ''): string {
  const filename = typeof input === 'string' ? input : input.name || '';
  const fallbackType = typeof input === 'string' ? '' : input.type || '';
  const ext = extOf(filename);
  const map: Record<string, string> = {
    md: 'text/markdown; charset=utf-8',
    txt: 'text/plain; charset=utf-8',
    csv: 'text/csv; charset=utf-8',
    json: 'application/json',
    pdf: 'application/pdf',
    doc: 'application/msword',
    docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    xls: 'application/vnd.ms-excel',
    xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    ppt: 'application/vnd.ms-powerpoint',
    pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    jpg: 'image/jpeg',
    jpeg: 'image/jpeg',
    png: 'image/png',
    gif: 'image/gif',
    webp: 'image/webp'
  };
  return map[ext] || fallbackType || 'application/octet-stream';
}

export function isSpreadsheet(filename = ''): boolean {
  return ['xlsx', 'xls', 'csv'].includes(extOf(filename));
}
