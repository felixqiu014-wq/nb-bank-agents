// 当前资料包文件过滤测试：真实上传方案必须进入预览，不能只按名字过滤。
// 覆盖：去扩展名归一（.md 重建名 ↔ 原始名）、uploadId/sourceKey 匹配、
// 同 slot 携带真实内容（markdown/content）或 URL（previewUrl/url）时保留、包为空不过滤。

import { describe, expect, it } from 'vitest';
import {
  filterToReviewPackageFiles,
  isReviewPackageSource
} from './upload-review-package-filter';
import type { ReviewPackageFile } from '../../types/upload-review';

const pkgFiles: ReviewPackageFile[] = [
  { fileId: '申请材料.docx', fileName: '申请材料.docx', uploadId: 'up-1', sourceKey: 'sk-1', slotId: 'main' },
  { fileId: '发票-001.jpg', fileName: '发票-001.jpg', uploadId: 'up-2', slotId: 'invoice' },
  { fileId: '融资台账.xlsx', fileName: '融资台账.xlsx', uploadId: 'up-3', slotId: 'ledger' }
];

function fileSource(name: string, extra: Record<string, unknown> = {}): { file: File; [key: string]: unknown } {
  return { file: new File(['x'], name, { type: 'text/plain' }), ...extra };
}

describe('upload-review-package-filter（当前包文件过滤：不丢真实文件）', () => {
  it('去扩展名归一：.md 重建名 ↔ 原始名（申请材料.md ↔ 申请材料.docx）匹配', () => {
    const sources = [
      fileSource('申请材料.md', { uploadId: 'up-1', slotId: 'main' }),
      fileSource('发票-001.md', { uploadId: 'up-2', slotId: 'invoice' })
    ];
    const kept = filterToReviewPackageFiles(sources, pkgFiles);
    expect(kept).toHaveLength(2);
    expect(kept.map(item => (item as { file: File }).file.name)).toEqual(['申请材料.md', '发票-001.md']);
  });

  it('完整文件名匹配（不依赖去扩展名）', () => {
    expect(isReviewPackageSource(fileSource('申请材料.docx'), pkgFiles)).toBe(true);
  });

  it('名字不同但 uploadId 匹配 → 保留（真实文件不因改名丢失）', () => {
    expect(isReviewPackageSource(fileSource('改名后的材料.md', { uploadId: 'up-3', slotId: 'ledger' }), pkgFiles)).toBe(true);
  });

  it('名字不同但 sourceKey 匹配 → 保留（已上传 URL 的 sourceKey 归属）', () => {
    expect(isReviewPackageSource(fileSource('其他名字.md', { sourceKey: 'sk-1', slotId: 'main' }), pkgFiles)).toBe(true);
  });

  it('同 slot 且携带真实 markdown 内容 → 保留（即使文件名归一不一致）', () => {
    const source = fileSource('材料-v2.md', { slotId: 'main', markdown: '# 真实内容\n正文段落' });
    expect(isReviewPackageSource(source, pkgFiles)).toBe(true);
  });

  it('同 slot 且携带真实 content / previewUrl / url → 保留', () => {
    expect(isReviewPackageSource(fileSource('m.md', { slotId: 'invoice', content: '![发票](https://cdn.example.com/inv.jpg)' }), pkgFiles)).toBe(true);
    expect(isReviewPackageSource(fileSource('m.md', { slotId: 'invoice', previewUrl: 'https://cdn.example.com/inv.jpg' }), pkgFiles)).toBe(true);
    expect(isReviewPackageSource(fileSource('m.md', { slotId: 'invoice', url: 'blob:https://app.local/abc' }), pkgFiles)).toBe(true);
  });

  it('同 slot 但无真实内容/URL（纯空重建文件）→ 过滤，避免空态进入审阅', () => {
    expect(isReviewPackageSource(fileSource('m.md', { slotId: 'invoice' }), pkgFiles)).toBe(false);
    expect(isReviewPackageSource(fileSource('m.md', { slotId: 'invoice', markdown: '' }), pkgFiles)).toBe(false);
  });

  it('名字、uploadId、sourceKey、slot 都不匹配 → 过滤（包外文件不进入）', () => {
    expect(isReviewPackageSource(fileSource('其他包文件.pdf', { slotId: 'other-pkg' }), pkgFiles)).toBe(false);
  });

  it('包为空（宿主未注入数据边界）→ 不过滤，保持原样', () => {
    const sources = [fileSource('任意.md')];
    expect(filterToReviewPackageFiles(sources, [])).toHaveLength(1);
  });

  it('File 直接传入（无 source 包裹）也能按文件名匹配', () => {
    const file = new File(['x'], '融资台账.xlsx');
    expect(isReviewPackageSource(file, pkgFiles)).toBe(true);
  });
});
