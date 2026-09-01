import { describe, expect, it } from 'vitest';
import { SCENARIOS } from './audit-data';
import {
  collectAuditItems,
  exportAnnotations,
  reportParas,
  buildReportHtml
} from './audit-domain';

describe('audit-domain · collectAuditItems（AI 流式回答 → 审核要素）', () => {
  it('解析 document_metadata_collection 结构并按 tag::values 去重', () => {
    const text = JSON.stringify({
      templateType: 'document_metadata_collection',
      results: [
        { sectionId: 's1', annotations: [{ tag: '借款主体', values: ['甲公司'] }] },
        { sectionId: 's2', annotations: [
          { tag: '借款主体', values: ['甲公司'] },
          { tag: '贷款金额', values: ['1000万元'] }
        ] }
      ]
    });
    const items = collectAuditItems(text);
    expect(items).toHaveLength(2);
    expect(items[0]).toMatchObject({ tag: '借款主体', values: ['甲公司'], sectionId: 's1' });
    expect(items[1]).toMatchObject({ tag: '贷款金额', values: ['1000万元'], sectionId: 's2' });
  });

  it('解包 Workflow 再次序列化的 JSON 字符串', () => {
    const payload = {
      templateType: 'document_metadata_collection',
      results: [{ sectionId: 'reimburse:claim-1', annotations: [{
        tag: '报销金额', values: ['48'], annotation: '金额属于小额日常办公费用。'
      }] }]
    };
    const items = collectAuditItems(JSON.stringify(JSON.stringify(payload)));
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ tag: '报销金额', values: ['48'] });
  });

  it('从 responseData 字符串中解包结构化 JSON', () => {
    const payload = {
      responseData: JSON.stringify({
        templateType: 'document_metadata_collection',
        results: [{ sectionId: 's1', annotations: [{ tag: '审批状态', values: ['需补充材料'] }] }]
      })
    };
    expect(collectAuditItems(JSON.stringify(payload))[0]).toMatchObject({
      tag: '审批状态', values: ['需补充材料']
    });
  });

  it('从普通文本中提取围栏 JSON 片段', () => {
    const text = '以下是识别结果：\n```json\n{"sectionId":"s1","annotations":[{"tag":"利率","values":["3.5%"]}]}\n```\n请确认。';
    const items = collectAuditItems(text);
    expect(items).toHaveLength(1);
    expect(items[0].tag).toBe('利率');
  });

  it('空 values 的注解被忽略', () => {
    const text = JSON.stringify({
      templateType: 'document_metadata_collection',
      results: [{ sectionId: 's1', annotations: [{ tag: '空字段', values: [] }] }]
    });
    expect(collectAuditItems(text)).toHaveLength(0);
  });
});

describe('audit-domain · exportAnnotations（结论卡 → 报告注解）', () => {
  it('人工批注取 ref 中的原文选区，非通过项作为风险', () => {
    const conclusions = [
      { id: '1', type: '人工批注', desc: '请补充盖章', status: 'warn', ref: '原文选区：「第一条」', quote: '第一条', manual: true },
      { id: '2', type: '合规性', desc: '银行不在白名单', status: 'fail', ref: '', quote: '某城商行', manual: false },
      { id: '3', type: '材料', desc: '材料齐全', status: 'pass', ref: '', quote: '', manual: false }
    ];
    const annotations = exportAnnotations(conclusions as never);
    expect(annotations).toHaveLength(2);
    expect(annotations[0]).toMatchObject({ quote: '第一条', note: '请补充盖章', from: '人工批注' });
    expect(annotations[1]).toMatchObject({ quote: '某城商行', note: '银行不在白名单', from: '合规性' });
  });
});

describe('audit-domain · reportParas（文档文本 → 报告段落）', () => {
  it('优先使用文档文本，忽略标题行并截取前 12 段', () => {
    const paras = reportParas('# 标题\n第一段\n\n第二段\n\n# 副标题\n第三段', ['演示段']);
    expect(paras).toEqual(['第一段', '第二段', '第三段']);
  });

  it('文档文本为空时回退演示段落', () => {
    expect(reportParas('', ['演示段'])).toEqual(['演示段']);
  });
});

describe('audit-domain · buildReportHtml（报告 HTML 组装）', () => {
  it('命中段落的批注内嵌气泡，未命中的追加到文末', () => {
    const scenario = SCENARIOS.open;
    const paras = ['第一段包含目标银行某城商行城东支行内容。', '第二段无批注。'];
    const annotations = [
      { quote: '某城商行城东支行', note: '需报集团审批', from: '合规性' },
      { quote: '找不到的引用', note: '文末批注', from: '人工批注' }
    ];
    const html = buildReportHtml(scenario, paras, annotations, '总体意见');
    expect(html).toContain('审批意见报告</h1>');
    expect(html).toContain('<mark>某城商行城东支行</mark>');
    expect(html).toContain('需报集团审批');
    expect(html).toContain('文末批注');
    expect(html).toContain('<h4>附：其他批注与关注事项</h4>');
  });

  it('外部文本经过 HTML 转义，防止注入', () => {
    const scenario = SCENARIOS.open;
    const html = buildReportHtml(scenario, ['<script>alert(1)</script>'], [], '总体');
    expect(html).not.toContain('<script>');
    expect(html).toContain('&lt;script&gt;');
  });

  it('命中批注的段落同样经过 HTML 转义，防止原文注入', () => {
    const scenario = SCENARIOS.open;
    const html = buildReportHtml(
      scenario,
      ['<img src=x onerror=alert(1)> 某城商行'],
      [{ quote: '某城商行', note: '需要复核', from: 'AI' }],
      '总体'
    );
    expect(html).not.toContain('<img src=x');
    expect(html).toContain('&lt;img');
    expect(html).toContain('<mark>某城商行</mark>');
  });
});
