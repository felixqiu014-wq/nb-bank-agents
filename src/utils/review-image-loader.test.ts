// 审阅画布图片加载器：FastGPT 文件地址识别、token 登记、Bearer 代理与占位降级。

import { describe, expect, it, vi } from 'vitest';
import {
  fastgptProxyUrl,
  fetchFastGPTFileObjectUrl,
  hydrateFastGPTPdfPreview,
  hydrateReviewImages,
  isFastGPTFileUrl,
  recordFastGPTImageToken
} from './review-image-loader';

describe('review-image-loader', () => {
  it('FastGPT 文件地址重写为同源代理路径（保留 query）', () => {
    expect(fastgptProxyUrl('https://cloud.fastgpt.cn/api/system/file/d/abc.def?token=t'))
      .toBe('/api/system/file/d/abc.def?token=t');
    expect(fastgptProxyUrl('/api/system/file/d/abc'))
      .toBe('/api/system/file/d/abc');
    // 非 FastGPT 地址原样返回
    expect(fastgptProxyUrl('/data/reimburse-samples/tims52.pdf'))
      .toBe('/data/reimburse-samples/tims52.pdf');
  });

  it('FastGPT 文件通用拉取：直连失败 → 同源代理重试成功 → 返回 objectURL', async () => {
    const blob = new Blob(['%PDF-1.4 fake'], { type: 'application/pdf' });
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response('unAuthFile', { status: 500 }))
      .mockResolvedValueOnce(new Response(blob, { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    vi.stubGlobal('URL', { ...URL, createObjectURL: vi.fn(() => 'blob:preview-1'), revokeObjectURL: vi.fn() });

    const result = await fetchFastGPTFileObjectUrl('https://cloud.fastgpt.cn/api/system/file/d/unauth-file');

    expect(result).toBe('blob:preview-1');
    expect(fetchMock).toHaveBeenCalledTimes(2);
    // 第二次必须走同源代理路径（由 dev server/BFF 注入真实 Bearer key）
    expect(String(fetchMock.mock.calls[1]?.[0])).toBe('/api/system/file/d/unauth-file');
    vi.unstubAllGlobals();
  });

  it('FastGPT 文件通用拉取：两次都失败 → 返回 null（调用方 fail-visible）', async () => {
    const fetchMock = vi.fn(async () => new Response('denied', { status: 403 }));
    vi.stubGlobal('fetch', fetchMock);

    const result = await fetchFastGPTFileObjectUrl('https://cloud.fastgpt.cn/api/system/file/d/other');

    expect(result).toBeNull();
    vi.unstubAllGlobals();
  });

  it('非 FastGPT 地址不进入通用拉取（返回 null，调用方直接用原地址）', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    expect(await fetchFastGPTFileObjectUrl('/data/reimburse-samples/tims52.pdf')).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });

  it('识别 FastGPT 文件地址与普通地址', () => {
    expect(isFastGPTFileUrl('https://cloud.fastgpt.cn/api/system/file/d/rxwqc83TqFR8sfE2.ht540')).toBe(true);
    expect(isFastGPTFileUrl('http://localhost:5173/assets/bon-logo.png')).toBe(false);
    expect(isFastGPTFileUrl('/api/system/file/d/abc')).toBe(true);
  });

  it('登记 URL 自带 token（扩展字段），容器遍历不抛错', () => {
    recordFastGPTImageToken('https://cloud.fastgpt.cn/api/system/file/d/abc?token=tok-1');
    const host = document.createElement('div');
    host.innerHTML = '<img data-review-img="1" src="https://cloud.fastgpt.cn/api/system/file/d/abc" alt="x" />';
    hydrateReviewImages(host);
    // FastGPT 地址直接加载（302 预签名公开可访问），不进入代理
    expect(host.querySelector('img')).toBeTruthy();
  });

  it('FastGPT 图加载失败（签名过期/网络）→ Bearer 代理失败 → 渲染占位，不抛错', async () => {
    const fetchMock = vi.fn(async () => new Response('denied', { status: 403 }));
    vi.stubGlobal('fetch', fetchMock);
    const host = document.createElement('div');
    host.innerHTML = '<img data-review-img="1" src="https://cloud.fastgpt.cn/api/system/file/d/abc2" alt="x" />';
    document.body.appendChild(host);
    hydrateReviewImages(host);
    // jsdom 不真实加载 img，手动派发 error 触发降级
    const img = host.querySelector('img')!;
    img.dispatchEvent(new Event('error'));
    await new Promise(resolve => setTimeout(resolve, 120));
    expect(host.querySelector('.review-image-fallback')).toBeTruthy();
    expect(fetchMock).toHaveBeenCalled();
    host.remove();
    vi.unstubAllGlobals();
  });

  it('普通图片地址不处理（浏览器直接加载）', () => {
    const host = document.createElement('div');
    host.innerHTML = '<img data-review-img="1" src="http://localhost:5173/assets/bon-logo.png" alt="本地" />';
    hydrateReviewImages(host);
    expect(host.querySelector('img')).toBeTruthy();
    expect(host.querySelector('.review-image-fallback')).toBeFalsy();
  });

  it('PDF 预览：FastGPT 地址拉为 blob objectURL 嵌入 iframe（不直连远端 src）', async () => {
    const blob = new Blob(['%PDF-1.4 fake'], { type: 'application/pdf' });
    const fetchMock = vi.fn().mockResolvedValue(new Response(blob, { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    vi.stubGlobal('URL', { ...URL, createObjectURL: vi.fn(() => 'blob:pdf-1'), revokeObjectURL: vi.fn() });

    const frame = document.createElement('iframe');
    document.body.appendChild(frame);
    const message = document.createElement('p');

    const ok = await hydrateFastGPTPdfPreview(frame, message, 'https://cloud.fastgpt.cn/api/system/file/d/pdf-a.b');

    expect(ok).toBe(true);
    expect(frame.src).toContain('blob:pdf-1');
    // 直连仅一次，不再走代理（首跳已成功）
    expect(fetchMock).toHaveBeenCalledTimes(1);
    frame.remove();
    vi.unstubAllGlobals();
  });

  it('PDF 预览：拉取失败 → 提示 + 下载链接降级，iframe 不指向远端', async () => {
    const fetchMock = vi.fn(async () => new Response('unAuthFile', { status: 500 }));
    vi.stubGlobal('fetch', fetchMock);

    const frame = document.createElement('iframe');
    const message = document.createElement('p');
    const url = 'https://cloud.fastgpt.cn/api/system/file/d/pdf-b.c';

    const ok = await hydrateFastGPTPdfPreview(frame, message, url);

    expect(ok).toBe(false);
    expect(frame.getAttribute('src')).toBeNull();
    expect(message.textContent).toContain('加载失败');
    const link = message.querySelector('a.review-pdf-download') as HTMLAnchorElement;
    expect(link?.href).toBe(url);
    vi.unstubAllGlobals();
  });
});
