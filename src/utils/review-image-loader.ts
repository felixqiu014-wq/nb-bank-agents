// 审阅画布图片加载器：把 Markdown 中的图片引用（含 FastGPT MinIO 文件地址）渲染为可加载的 <img>。
// FastGPT 文件接口（/api/system/file/d/{fileId}）需要鉴权：
//   1. 优先使用图片 URL 自带的 token；
//   2. 其次使用会话内缓存（解析响应中带 token 的图片地址会登记 fileId → token）；
//   3. 仍无 token 时用 Bearer apiKey 代理拉取为 blob 再渲染；
//   4. 全部失败则显示占位说明，不阻断审阅。

import { readFastGPTConfig } from '../services/fastgpt/config-loader';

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

export function isFastGPTFileUrl(url: string): boolean {
  return FASTGPT_FILE_RE.test(url);
}

/** Bearer 代理：img 标签无法带鉴权头，改用 fetch 拉取为 objectURL。 */
async function proxyFetchBlob(url: string): Promise<string | null> {
  try {
    const config = readFastGPTConfig('FASTGPT_DOCUMENT_PARSE_CONFIG') || readFastGPTConfig('FASTGPT_CONFIG');
    const headers: Record<string, string> = {};
    if (config?.apiKey) headers.Authorization = `Bearer ${config.apiKey}`;
    const response = await fetch(url, { headers, credentials: 'include' });
    if (!response.ok) return null;
    const blob = await response.blob();
    if (!blob.type.startsWith('image/')) return null;
    return URL.createObjectURL(blob);
  } catch {
    return null;
  }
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
