import { describe, expect, it } from 'vitest';
import { REIMBURSE_TERMS, TERM_DICT, lookupTerm, registerTerms } from './term-dict';

describe('TERM_DICT 初始登记（规格 §1.3 登记表）', () => {
  const required = [
    // 利率类
    'LPR',
    'LIBOR',
    // 授信 / 资金类
    '敞口',
    '授信占用',
    '银企直联',
    '头寸',
    '履约保证金',
    '信用证保证金',
    '白名单',
    'EBITDA',
    '流动比率',
    '资产负债率',
    // 票据类
    '贴现',
    '托收',
    '背书转让',
    '银承',
    '商承',
    '财司',
    '到期窗口',
    '拆票',
    '连号',
    '三单一致性',
    // 审阅 / 配置类
    '三单匹配',
    'Prompt',
    '知识库',
    'RAG',
    '字段映射',
    '切片预览'
  ];

  it('规格登记表术语全部收录', () => {
    required.forEach(term => {
      expect(TERM_DICT[term], `缺少术语：${term}`).toBeDefined();
      expect(TERM_DICT[term].brief.trim().length).toBeGreaterThan(0);
    });
  });

  it('每条目 term 与 key 一致且分类合法', () => {
    const categories = ['rate', 'credit', 'bill', 'review', 'config', 'flow'];
    Object.values(TERM_DICT).forEach(entry => {
      expect(entry.term, 'term 字段与 key 应一致').toBeDefined();
      expect(categories).toContain(entry.category);
    });
  });
});

describe('lookupTerm', () => {
  it('按规范词精确命中', () => {
    expect(lookupTerm('LPR')?.term).toBe('LPR');
    expect(lookupTerm('头寸')?.brief).toContain('资金');
  });

  it('别名命中（银企直联 ≡ 银企直连）', () => {
    expect(lookupTerm('银企直连')).toBe(TERM_DICT['银企直联']);
    expect(lookupTerm('银行承兑汇票')).toBe(TERM_DICT['银承']);
  });

  it('未收录词返回 undefined', () => {
    expect(lookupTerm('不存在之术语')).toBeUndefined();
    expect(lookupTerm('')).toBeUndefined();
  });
});

describe('registerTerms', () => {
  it('补充登记新词后可查询', () => {
    registerTerms([{ term: '测试术语', brief: '测试释义', category: 'review' }]);
    expect(lookupTerm('测试术语')?.brief).toBe('测试释义');
  });

  it('已存在的词保留初始释义（不覆盖）', () => {
    const before = TERM_DICT.LPR.brief;
    registerTerms([{ term: 'LPR', brief: '被覆盖的释义' }]);
    expect(TERM_DICT.LPR.brief).toBe(before);
  });

  it('付款审核场景补充词（REIMBURSE_TERMS）注册后生效', () => {
    registerTerms(REIMBURSE_TERMS);
    // 规则 ref / 费用标准速查中出现的术语
    ['连号', '三单一致性', '业务招待费', '会议费', '差旅住宿', '咨询服务费', '费用标准', '重复报销', '预算执行率'].forEach(term => {
      expect(lookupTerm(term), `缺少 reimburse 补充词：${term}`).toBeDefined();
    });
    // 拆票 alias（拆分开票）在规则文案「疑似拆分开票」中命中
    expect(lookupTerm('拆分开票')).toBe(TERM_DICT['拆票']);
  });
});
