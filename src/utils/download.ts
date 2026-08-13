// 下载工具：封装浏览器 Blob 下载。

export type DownloadContent = BlobPart | Blob;

export function downloadBlob(
  content: DownloadContent,
  filename: string,
  type = 'application/octet-stream'
): void {
  const blob = content instanceof Blob ? content : new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

export function downloadJson(data: unknown, filename: string): void {
  downloadBlob(JSON.stringify(data, null, 2), filename, 'application/json;charset=utf-8');
}
