import { beforeEach, describe, expect, it } from 'vitest';
import { createDocumentModel, normalizeDocumentMarkdown } from './upload-review-document-model';
import { renderDocumentCanvas, renderInlineMarkdownHtml, renderInlineImagesOnly } from './upload-review-text-canvas';

const markdown = [
  '# 第一条 合同条款',
  '',
  '**甲方**与**乙方**签署本合同，合同金额为**壹佰万元整**。',
  '',
  '| 字段 | 值 |',
  '| --- | --- |',
  '| 贷款银行 | 宁波银行 |',
  '',
  '- 第一项义务',
  '- 第二项义务'
].join('\n');

describe('合同文档渲染链路', () => {
  beforeEach(() => {
    delete globalThis.UPLOAD_REVIEW_TEXT_LAYOUT;
  });

  it('沉浸布局声明后：段落渲染行内 markdown（** 加粗、列表、表格）', () => {
    globalThis.UPLOAD_REVIEW_TEXT_LAYOUT = 'immersive';
    const model = createDocumentModel({ fileName: '贷款合同.md', rawMarkdown: markdown });
    const container = document.createElement('div');
    renderDocumentCanvas(container, model, {
      renderTableBlock: () => {
        const wrap = document.createElement('div');
        wrap.className = 'document-table-block';
        return wrap;
      }
    });
    const html = container.innerHTML;
    // 段落中的 ** 加粗应渲染为 strong，而不是字面量
    expect(html).toContain('<strong>甲方</strong>');
    expect(html).not.toContain('**甲方**');
    // 列表项渲染为 ul/li
    expect(container.querySelector('ul')).not.toBeNull();
    expect(container.querySelectorAll('li')).toHaveLength(2);
  });

  it('未声明沉浸布局时保持纯文本（基线行为）', () => {
    const model = createDocumentModel({ fileName: '贷款合同.md', rawMarkdown: markdown });
    const container = document.createElement('div');
    renderDocumentCanvas(container, model, {
      renderTableBlock: () => {
        const wrap = document.createElement('div');
        wrap.className = 'document-table-block';
        return wrap;
      }
    });
    expect(container.innerHTML).toContain('**甲方**');
    expect(container.innerHTML).not.toContain('<strong>甲方</strong>');
  });

  it('数据层：字面 \\n 换行被还原为真实换行（上游转义修复）', () => {
    const markdown = '第6.5条 包装费。\\n\\n第7条 装运单证。\\n\\n第8条 风险转移。';
    const normalized = normalizeDocumentMarkdown(markdown);
    expect(normalized).not.toContain('\\n');
    expect(normalized).toContain('\n\n');
    // 还原后应按真实换行切分为多个段落，而不是一个巨型段落
    const model = createDocumentModel({ fileName: '合同.md', rawMarkdown: normalized });
    expect(model.blocks.length).toBeGreaterThan(1);
  });

  it('渲染层：行内残留的字面 \\n 渲染为 <br>（表格单元格等路径兕底）', () => {
    const html = renderInlineMarkdownHtml('第一行\\n第二行');
    expect(html).toContain('<br>');
    expect(html).not.toContain('\\n');
  });

  it('渲染章节标题时不显示 SECTION 序号标记', () => {
    const model = createDocumentModel({ fileName: '合同.md', rawMarkdown: '# 第一章 申请事项\\n\\n正文内容' });
    const container = document.createElement('div');
    renderDocumentCanvas(container, model, {
      renderTableBlock: () => document.createElement('div')
    });

    expect(container.querySelector('.document-section-index')).toBeNull();
    expect(container.querySelector('.document-section-title')?.textContent).toBe('第一章 申请事项');
  });
});

describe('Markdown 图片渲染（FastGPT 索引图）', () => {
  it('renderInlineImagesOnly 把 ![alt](url) 渲染为 img（非沉浸模式基线不破坏）', () => {
    const html = renderInlineImagesOnly('正文 ![图](https://cloud.fastgpt.cn/api/system/file/d/abc) 说明');
    expect(html).toContain('<img');
    expect(html).toContain('data-review-img');
    expect(html).toContain('src="https://cloud.fastgpt.cn/api/system/file/d/abc"');
    // 其余文本保持纯文本（无 strong 转换）
    expect(html).toContain('正文');
    expect(html).not.toContain('<strong>');
  });

  it('renderInlineMarkdownHtml 沉浸模式同样输出图片与格式', () => {
    const html = renderInlineMarkdownHtml('**标题** ![x](http://localhost/a.png)');
    expect(html).toContain('<strong>标题</strong>');
    expect(html).toContain('img');
  });

  it('本地图片文件（blob objectURL）渲染为 img', () => {
    const html = renderInlineImagesOnly('![票据.png](blob:http://localhost:5173/abc-123)');
    expect(html).toContain('<img');
    expect(html).toContain('blob:http://localhost:5173/abc-123');
  });

  it('DOM 回读保留图片语法（syncActiveReviewDocument 后图片不消失）', async () => {
    const { renderDocumentCanvas, snapshotDocumentBlocks } = await import('./upload-review-text-canvas');
    const { createDocumentModel } = await import('./upload-review-document-model');
    const model = createDocumentModel({ fileName: 'x.md', rawMarkdown: '# 标题\n\n![票据](blob:http://localhost:5173/abc)' });
    const host = document.createElement('div');
    renderDocumentCanvas(host, model, { renderTableBlock: () => document.createElement('div') });
    const blocks = snapshotDocumentBlocks(host, model);
    const paragraph = blocks.find(b => b.type === 'paragraph');
    expect(paragraph.text).toContain('![票据](blob:http://localhost:5173/abc)');
  });

  it('非法协议图片不渲染（防注入）', () => {
    const html = renderInlineImagesOnly('![x](javascript:alert(1))');
    expect(html).not.toContain('img');
  });
});
