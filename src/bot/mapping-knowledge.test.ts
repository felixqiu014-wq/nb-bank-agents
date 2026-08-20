// 映射知识库解析器行为锁定：JSON / 行式文本真实解析 + 文件名关键词语料回退。

import { describe, expect, it } from 'vitest';
import { parseMappingDocument } from './mapping-knowledge';

describe('parseMappingDocument · 文本真实解析', () => {
  it('解析行式「源字段,目标字段」', () => {
    const mappings = parseMappingDocument('自定义映射.txt', '客户名称,customerName\n应收金额 → receivableAmount');
    expect(mappings).toHaveLength(2);
    expect(mappings[0]).toMatchObject({ source: '客户名称', target: 'customerName' });
    expect(mappings[1]).toMatchObject({ source: '应收金额', target: 'receivableAmount' });
  });

  it('解析 forecast-mapping-templates 结构的 JSON', () => {
    const json = JSON.stringify({
      tables: {
        bankBalance: {
          科目余额表: [
            { columnIndex: 0, key: 'balanceDate', label: '会计期间' },
            { columnIndex: 6, key: 'bookBalance', label: '期末余额' }
          ]
        }
      }
    });
    const mappings = parseMappingDocument('模板.json', json);
    expect(mappings).toHaveLength(2);
    expect(mappings[0]).toMatchObject({ sheet: '科目余额表', source: '会计期间', target: 'balanceDate' });
  });
});

describe('parseMappingDocument · 语料回退', () => {
  it('按文件名关键词匹配应收账款映射', () => {
    const mappings = parseMappingDocument('应收账款账龄明细表.xlsx');
    expect(mappings.some(item => item.target === 'receivableAmount')).toBe(true);
  });

  it('未知文件名回退通用映射', () => {
    const mappings = parseMappingDocument('随便什么表.xlsx');
    expect(mappings.length).toBeGreaterThan(0);
    expect(mappings.every(item => item.sheet === '通用数据表')).toBe(true);
  });
});
