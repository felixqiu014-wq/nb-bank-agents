// FastGPT 工作流 JSON 载荷（[{filename,url,text}]）解析测试：
// 历史遗留的「review 页开头/末尾出现 JSON 残留」= 载荷骨架被当普通文本渲染，这里锁定解析正确性。

import { describe, expect, it } from 'vitest';
import { extractWorkflowDocumentPayloads, looseParseWorkflowPayloadList, normalizeDocumentMarkdown } from './upload-review-document-model';

const WORKFLOW_JSON = [
  { "filename": "3.0数据指标动态看板 PRD（修订版）.docx", "url": "https://cloud.fastgpt.cn/api/system/file/d/cA5aPGiUeNutNsKt.hqctl.sswmGvXmzlJdIdg8bu6XfY", "text": "数据指标动态看板\n\n一、产品概述\n\n本产品面向集团母公司及其子公司的财务分析场景。" },
  { "filename": "票据管理智能体.docx", "url": "https://cloud.fastgpt.cn/api/system/file/d/another-token", "text": "票据管理智能体\n\n一、场景背景\n\n企业在销售回款过程中会收到大量票据。" }
];

describe('extractWorkflowDocumentPayloads（FastGPT JSON 载荷）', () => {
  it('从 [{filename,url,text}] 数组拆出每个文件的正文（不含 JSON 骨架）', () => {
    const payloads = extractWorkflowDocumentPayloads(JSON.stringify(WORKFLOW_JSON), { fileName: '解析结果.md' });
    expect(payloads.length).toBe(2);
    expect(payloads[0].fileName).toContain('3.0数据指标动态看板');
    expect(payloads[0].markdown).toContain('数据指标动态看板');
    expect(payloads[0].markdown).toContain('一、产品概述');
    expect(payloads[0].markdown).not.toContain('cloud.fastgpt.cn');
    expect(payloads[0].markdown).not.toContain('"filename"');
    expect(payloads[1].fileName).toContain('票据管理智能体');
    expect(payloads[1].markdown).toContain('场景背景');
  });

  it('普通 markdown 文本保持原样（不受 JSON 检测干扰）', () => {
    const payloads = extractWorkflowDocumentPayloads('# 正常文档\n\n这是正文。', { fileName: 'a.docx' });
    expect(payloads.length).toBe(1);
    expect(payloads[0].markdown).toContain('这是正文');
  });

  it('容错：text 含未转义换行导致 JSON.parse 失败时，正则仍能拆出正文（去掉 JSON 骨架）', () => {
    // 工作流若把换行未转义直接拼进 text → JSON.parse 失败 → looseParseWorkflowPayloadList 兜底
    const broken = '[{"filename":"3.0数据指标动态看板 PRD（修订版）.docx","url":"https://cloud.fastgpt.cn/api/system/file/d/x","text":"数据指标动态看板\n\n一、产品概述\n页面底部固定综合结论。"}]';
    expect(() => JSON.parse(broken)).toThrow();
    const loose = looseParseWorkflowPayloadList(broken);
    expect(loose.length).toBe(1);
    expect(loose[0].fileName).toContain('3.0数据指标动态看板');
    expect(loose[0].markdown).toContain('数据指标动态看板');
    expect(loose[0].markdown).toContain('一、产品概述');
    expect(loose[0].markdown).toContain('综合结论');
    expect(loose[0].markdown).not.toContain('"filename"');
    expect(loose[0].markdown).not.toContain('cloud.fastgpt.cn');
  });

  it('extractWorkflowDocumentPayloads 对非法 JSON 字符串同样容错（collectDetailSections 路径）', () => {
    const broken = '[{"filename":"票据管理智能体.docx","url":"u","text":"票据管理智能体\n\n一、场景背景"}]';
    const payloads = extractWorkflowDocumentPayloads(broken, { fileName: '解析结果.md' });
    expect(payloads.length).toBe(1);
    expect(payloads[0].markdown).toContain('场景背景');
    expect(payloads[0].markdown).not.toContain('"filename"');
  });

  it('normalizeDocumentMarkdown 还原转义换行', () => {
    const md = normalizeDocumentMarkdown('数据指标动态看板\\n\\n一、产品概述');
    expect(md).toContain('\n\n一、产品概述');
  });
});
