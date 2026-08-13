// 表格导出工具：生成浏览器可打开的 Excel HTML，不执行任何未转义的业务文本。

export function exportTableExcel(filename: string, headers: unknown[], rows: unknown[][]): void {
  const escapeCell = (value: unknown) => String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
  const html = `<html xmlns:x="urn:schemas-microsoft-com:office:excel"><head><meta charset="utf-8"></head><body>`
    + `<table border="1"><thead><tr>${headers.map(header => `<th>${escapeCell(header)}</th>`).join('')}</tr></thead>`
    + `<tbody>${rows.map(row => `<tr>${row.map(cell => `<td>${escapeCell(cell)}</td>`).join('')}</tr>`).join('')}</tbody></table>`
    + '</body></html>';
  const blob = new Blob(['\ufeff' + html], { type: 'application/vnd.ms-excel' });
  const anchor = document.createElement('a');
  anchor.href = URL.createObjectURL(blob);
  anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(anchor.href);
}
