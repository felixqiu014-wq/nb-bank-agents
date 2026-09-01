// 上传审阅文档动作测试：真实文件 URL / markdown 内容优先进入预览链路。
// 覆盖 buildUploadItems：
// - markdown 分支优先使用 source 携带的真实 markdown/content（场景宿主重建的 File 可能不带内容）；
// - 图片分支优先使用已上传/安全的本地 URL，不盲目 createObjectURL（blob 序列化后失效）；
// - 安全 URL 白名单（http(s)/blob/data:image/相对路径），拒绝 javascript: 注入；
// - 序列化保存的 blob 图片引用被真实 previewUrl 替换；
// - previewUrl/sourceKey 随 UploadItem 透传，确认/组包后不丢失。

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createUploadReviewDocumentActions } from './upload-review-document-actions';
import type { UploadReviewSourceInput } from '../../types/upload-review';

function makeDeps() {
  return {
    reviewSubtitle: document.createElement('p'),
    uploadSub: document.createElement('p'),
    getReviewFiles: () => [],
    renderReview: vi.fn(),
    parseMarkdownBlocks: vi.fn(),
    looksLikeSheetSummaryTable: vi.fn()
  };
}

function source(file: File, extra: Record<string, unknown> = {}): UploadReviewSourceInput {
  return { file, uploadId: 'up-1', slotId: 'main', slotIndex: 0, slotLabel: '材料', ...extra };
}

beforeEach(() => {
  (window as unknown as { __UPLOAD_REVIEW_QUERY__?: string }).__UPLOAD_REVIEW_QUERY__ = '?target=audit';
  // jsdom 不实现 URL.createObjectURL：注入默认 mock（返回 blob: 形式 URL）。
  (URL as unknown as { createObjectURL?: (...args: unknown[]) => string }).createObjectURL =
    vi.fn(() => 'blob:mock-default-1');
  (URL as unknown as { revokeObjectURL?: (...args: unknown[]) => void }).revokeObjectURL = vi.fn();
  // jsdom 的 File 未实现 text()：按浏览器语义补充（读自身内容为字符串，用 FileReader 兼容 jsdom）。
  if (typeof File.prototype.text !== 'function') {
    (File.prototype as unknown as { text?: () => Promise<string> }).text = async function (this: File) {
      return await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(reader.error);
        reader.readAsText(this);
      });
    };
  }
});

afterEach(() => {
  delete (window as unknown as { __UPLOAD_REVIEW_QUERY__?: string }).__UPLOAD_REVIEW_QUERY__;
  vi.restoreAllMocks();
});

describe('buildUploadItems · 真实文件内容与 URL 优先', () => {
  it('markdown 分支：File 为空（重建文件无内容）时优先使用 source.markdown 真实内容', async () => {
    const actions = createUploadReviewDocumentActions(makeDeps());
    const items = await actions.buildUploadItems(source(
      new File([''], '申请材料.md', { type: 'text/markdown' }),
      { markdown: '# 真实方案\n\n审批要点：开户材料齐全。' }
    ));
    expect(items).toHaveLength(1);
    expect(items[0].sourceKind).toBe('markdown');
    expect(items[0].localMarkdown).toContain('真实方案');
    expect(items[0].localMarkdown).toContain('开户材料齐全');
  });

  it('markdown 分支：content 字段同样作为真实内容来源（兼容序列化别名）', async () => {
    const actions = createUploadReviewDocumentActions(makeDeps());
    const items = await actions.buildUploadItems(source(
      new File([''], '说明.txt', { type: 'text/plain' }),
      { content: '本地 txt 原文内容' }
    ));
    expect(items[0].localMarkdown).toBe('本地 txt 原文内容');
  });

  it('markdown 分支：无 source 内容时回退 File.text()（既有人工上传链路）', async () => {
    const actions = createUploadReviewDocumentActions(makeDeps());
    const file = new File(['人工上传的 markdown 原文'], '说明.md', { type: 'text/markdown' });
    Object.defineProperty(file, 'text', { value: async () => '人工上传的 markdown 原文' });
    const items = await actions.buildUploadItems(source(file));
    expect(items[0].localMarkdown).toBe('人工上传的 markdown 原文');
  });

  it('图片分支：保留原始 File，等待一键归一阶段上传，不提前生成 blob Markdown', async () => {
    const actions = createUploadReviewDocumentActions(makeDeps());
    const createObjectURL = vi.mocked(URL.createObjectURL);
    const items = await actions.buildUploadItems(source(
      new File([''], '发票-001.jpg', { type: 'image/jpeg' }),
      { previewUrl: 'https://cdn.example.com/invoice-001.jpg' }
    ));
    expect(createObjectURL).not.toHaveBeenCalled();
    expect(items[0].sourceKind).toBe('file');
    expect(items[0].localMarkdown).toBeUndefined();
    expect(items[0].previewUrl).toBe('https://cdn.example.com/invoice-001.jpg');
  });

  it('图片分支：previewUrl 缺失时不生成 blob，保留 File 等待上传', async () => {
    const actions = createUploadReviewDocumentActions(makeDeps());
    const createObjectURL = vi.mocked(URL.createObjectURL);
    const items = await actions.buildUploadItems(source(
      new File([''], '扫描件.png', { type: 'image/png' })
    ));
    expect(createObjectURL).not.toHaveBeenCalled();
    expect(items[0].sourceKind).toBe('file');
    expect(items[0].localMarkdown).toBeUndefined();
  });

  it('图片分支：拒绝不安全 URL，仍保留原始 File 等待上传', async () => {
    const actions = createUploadReviewDocumentActions(makeDeps());
    const items = await actions.buildUploadItems(source(
      new File([''], 'x.jpg', { type: 'image/jpeg' }),
      { previewUrl: 'javascript:alert(1)' }
    ));
    // 不安全 URL 被丢弃；图片仍走原始文件上传，不进入 Markdown 渲染
    expect(items[0].sourceKind).toBe('file');
    expect(items[0].previewUrl).toBe('');
    expect(items[0].localMarkdown).toBeUndefined();
  });

  it('markdown 分支：blob 图片引用被真实 previewUrl 替换（序列化保存的 objectURL 失效兜底）', async () => {
    const actions = createUploadReviewDocumentActions(makeDeps());
    const items = await actions.buildUploadItems(source(
      new File([''], '票据.md', { type: 'text/markdown' }),
      {
        markdown: '![票据](blob:http://localhost/expired-1)\n\n已盖章。',
        previewUrl: 'https://cdn.example.com/rebilled.jpg'
      }
    ));
    expect(items[0].localMarkdown).toContain('![票据](https://cdn.example.com/rebilled.jpg)');
    expect(items[0].localMarkdown).not.toContain('blob:');
    expect(items[0].localMarkdown).toContain('已盖章');
  });

  it('previewUrl / sourceKey 随 UploadItem 透传（确认数据保留真实地址）', async () => {
    const actions = createUploadReviewDocumentActions(makeDeps());
    const items = await actions.buildUploadItems(source(
      new File([''], '方案.md', { type: 'text/markdown' }),
      { markdown: '# 内容', previewUrl: 'https://cdn.example.com/plan.pdf', sourceKey: 'sk-real-1' }
    ));
    expect(items[0].previewUrl).toBe('https://cdn.example.com/plan.pdf');
    expect(items[0].sourceKey).toBe('sk-real-1');
  });

  it('PDF 没有远程 previewUrl 时也生成本地占位地址，避免文件导航丢失', async () => {
    const actions = createUploadReviewDocumentActions(makeDeps());
    const items = await actions.buildUploadItems(source(
      new File(['%PDF-1.7'], '发票-001.pdf', { type: 'application/pdf' })
    ));
    expect(items[0].sourceKind).toBe('file');
    expect(items[0].previewUrl).toBe('blob:mock-default-1');
    expect(URL.createObjectURL).toHaveBeenCalled();
  });

  it('普通文档（pdf/docx）分支：保留 sourceKey/uploadId 归属，走远端上传', async () => {
    const actions = createUploadReviewDocumentActions(makeDeps());
    const items = await actions.buildUploadItems(source(
      new File([''], '贷款合同.pdf', { type: 'application/pdf' }),
      { sourceKey: 'sk-pdf-1' }
    ));
    expect(items[0].sourceKind).toBe('file');
    expect(items[0].sourceKey).toBe('sk-pdf-1');
    expect(items[0].uploadId).toBe('up-1');
  });
});
