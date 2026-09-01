// 审阅画布图片加载器：把 Markdown 中的图片引用（含 FastGPT MinIO 文件地址）渲染为可加载的 <img>。
// FastGPT 文件接口（/api/system/file/d/{fileId}）需要鉴权：
//   1. 优先使用图片 URL 自带的 token；
//   2. 其次使用会话内缓存（解析响应中带 token 的图片地址会登记 fileId → token）；
//   3. 仍无 token 时用 Bearer apiKey 代理拉取为 blob 再渲染；
//   4. 全部失败则显示占位说明，不阻断审阅。

const FASTGPT_FILE_RE = /\/api\/system\/file\/d\/([^/?#]+)/;

interface FastGPTImageToken {
  fileId: string;
  token: string;
}

const tokenCache: FastGPTImageToken[] = [];

/** 登记图片 URL 中自带的 token（fileId → token），供后续同文件图片复用。 */
export function recordFastGPTImageToken(url: string): void {
  if (!url) return;
  const match = url.match(FASTGPT_FILE_RE);
  if (!match) return;
  const fileId = match[1];
  let token = '';
  try {
    token = new URL(url, window.location.origin).searchParams.get('token') || '';
  } catch { /* 忽略非法 URL */ }
  if (!token) return;
  if (!tokenCache.some(item => item.fileId === fileId)) {
    tokenCache.push({ fileId, token });
  }
}

/**
 * FastGPT 文件地址 → 同源代理地址：
 * `https://cloud.fastgpt.cn/api/system/file/d/{fileId}` → `/api/system/file/d/{fileId}`。
 * 代理由 vite dev server / 生产 BFF 注入真实 Bearer key；前端密钥永不下发。
 * 直连 cloud.fastgpt.cn 只在 S3 预签名有效窗口内（约 5 分钟）可用，过期后必 unAuthFile。
 */
export function fastgptProxyUrl(url: string): string {
  const match = url.match(FASTGPT_FILE_RE);
  if (!match) return url;
  return `/api/system/file/d/${match[1]}${url.slice(url.indexOf(match[1]) + match[1].length)}`;
}

export function isFastGPTFileUrl(url: string): boolean {
  return FASTGPT_FILE_RE.test(url);
}

/** 图片专用代理：走同源 /api/system/file 代理（dev server/BFF 注入真实 key），拉取为 objectURL。 */
async function proxyFetchBlob(url: string): Promise<string | null> {
  try {
    const response = await fetch(fastgptProxyUrl(url));
    if (!response.ok) return null;
    const blob = await response.blob();
    if (!blob.type.startsWith('image/')) return null;
    return URL.createObjectURL(blob);
  } catch {
    return null;
  }
}

/**
 * 通用 FastGPT 文件拉取（图片/PDF 等任意类型共用）：
 * 1. 直接 fetch（FastGPT 文件接口匿名访问会 302 到 S3 预签名 URL，约 5 分钟有效）；
 * 2. 失败（签名过期 / unAuthFile）→ 带 Bearer apiKey 重试；
 * 3. 成功返回 objectURL（会话内可重复渲染），失败返回 null 由调用方降级。
 * 非 FastGPT 地址（本地静态 / 同源路径）不属于本函数职责，调用方直接使用原地址。
 */
export async function fetchFastGPTFileObjectUrl(url: string): Promise<string | null> {
  if (!url || !isFastGPTFileUrl(url)) return null;
  // 1. 原地址直连（不带 credentials，避免 CORS 阻断）：S3 预签名有效窗口内可走通（302 → S3）
  try {
    const direct = await fetch(url);
    if (direct.ok) return URL.createObjectURL(await direct.blob());
  } catch { /* 直连失败 → 走同源代理 */ }
  // 2. 同源代理：vite/BFF 注入真实 Bearer key，签名过期后仍可读。
  try {
    const response = await fetch(fastgptProxyUrl(url));
    if (!response.ok) return null;
    return URL.createObjectURL(await response.blob());
  } catch {
    return null;
  }
}

/**
 * PDF 待解析占位预览：FastGPT 远端地址不能直接进 iframe——
 * 实测首跳 302 带 x-frame-options: DENY，S3 终跳带 frame-ancestors 'self' 与
 * content-disposition: attachment，直连 iframe 必被拦截/强制下载。
 * 因此先 fetch 为同源 blob objectURL 再喂 iframe；失败时降级为提示 + 下载链接。
 * 同一文件重复渲染走缓存，不重复拉取。返回是否成功嵌入。
 */
const pdfPreviewObjectUrlCache = new Map<string, string>();

export async function hydrateFastGPTPdfPreview(
  frame: HTMLIFrameElement,
  messageEl: HTMLElement,
  url: string
): Promise<boolean> {
  const cached = pdfPreviewObjectUrlCache.get(url);
  const objectUrl = cached || await fetchFastGPTFileObjectUrl(url);
  if (!objectUrl) {
    messageEl.textContent = 'PDF 预览加载失败（文件签名可能已过期）。';
    const link = document.createElement('a');
    link.className = 'review-pdf-download';
    link.href = url;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    link.textContent = '点击下载原文件';
    messageEl.appendChild(link);
    return false;
  }
  if (!cached) pdfPreviewObjectUrlCache.set(url, objectUrl);
  if (frame.isConnected) frame.src = objectUrl;
  return true;
}

function showFallback(img: HTMLImageElement, url: string): void {
  const wrapper = document.createElement('span');
  wrapper.className = 'review-image-fallback';
  wrapper.title = url;
  wrapper.textContent = '🖼 图片需 FastGPT 登录态才能加载';
  img.replaceWith(wrapper);
}

/** 扫描容器内 [data-review-img]，对 FastGPT 文件地址执行加载与降级。
 * FastGPT 图片地址 /api/system/file/d/{id} 公开可访问：302 → file.fastgpt.cn 预签名 URL（约 5 分钟有效）。
 * 因此直接加载即可；签名过期 / 网络失败时用 Bearer apiKey 代理重试（重新走 302 拿新签名），再失败显示占位。 */
export function hydrateReviewImages(container: HTMLElement | null): void {
  if (!container) return;
  const images = Array.from(container.querySelectorAll<HTMLImageElement>('img[data-review-img]'));
  if (!images.length) return;
  images.forEach(img => {
    const url = img.getAttribute('src') || '';
    if (!url || url.startsWith('data:')) return;
    if (!isFastGPTFileUrl(url)) return;
    img.referrerPolicy = 'no-referrer';
    recordFastGPTImageToken(url);
    img.addEventListener('load', () => { /* 加载成功即完成；保留 data-review-img 标记便于调试 */ }, { once: true });
    img.addEventListener('error', async () => {
      const blobUrl = await proxyFetchBlob(url);
      if (blobUrl) img.src = blobUrl;
      else showFallback(img, url);
    }, { once: true });
  });
}
