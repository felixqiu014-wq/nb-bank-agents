// 审阅画布图片加载器：FastGPT 文件地址识别、token 登记、Bearer 代理与占位降级。

import { describe, expect, it, vi } from 'vitest';
import {
  isFastGPTFileUrl,
  recordFastGPTImageToken,
  hydrateReviewImages
} from './review-image-loader';

describe('review-image-loader', () => {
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
});
