import { beforeEach, describe, expect, it } from 'vitest';
import { createDocumentModel, normalizeDocumentMarkdown } from './upload-review-document-model';
import { renderDocumentCanvas, renderInlineMarkdownHtml } from './upload-review-text-canvas';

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
});
