// 审核要点清单桥接行为锁定：只放行「已确认 + 已启用」规则，按大类有序分组。

import { beforeEach, describe, expect, it } from 'vitest';
import { loadConfirmedChecklist } from './checklist-bridge';
import { STORAGE_KEY } from './ai-config-data';

function seedConfig(ruleDocs: unknown): void {
  localStorage.setItem(STORAGE_KEY, JSON.stringify({
    version: 1,
    bots: { audit: { ruleDocs } }
  }));
}

function makeRule(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: 'r1',
    article: '第八条',
    text: '融资申请须提交融资申请报告。',
    group: '材料完整性',
    enabled: true,
    confirmed: true,
    ...overrides
  };
}

describe('loadConfirmedChecklist', () => {
  beforeEach(() => localStorage.removeItem(STORAGE_KEY));

  it('无配置 / 损坏配置时返回空数组', () => {
    expect(loadConfirmedChecklist('audit')).toEqual([]);
    localStorage.setItem(STORAGE_KEY, '{bad json');
    expect(loadConfirmedChecklist('audit')).toEqual([]);
  });

  it('只放行已确认且已启用的规则', () => {
    seedConfig([{
      fileName: '融资管理制度.docx',
      docName: '《XX集团融资管理制度》',
      status: 'done',
      rules: [
        makeRule({ id: 'r1' }),
        makeRule({ id: 'r2', confirmed: false }),
        makeRule({ id: 'r3', enabled: false }),
        makeRule({ id: 'r4', confirmed: undefined })
      ]
    }]);
    const groups = loadConfirmedChecklist('audit');
    expect(groups).toHaveLength(1);
    expect(groups[0].rules).toHaveLength(1);
    expect(groups[0].rules[0]).toMatchObject({
      article: '第八条',
      docName: '《XX集团融资管理制度》'
    });
  });

  it('按审核要点大类有序分组（完整性 → 合规性 → 财务指标）', () => {
    seedConfig([{
      fileName: '融资管理制度.docx',
      status: 'done',
      rules: [
        makeRule({ id: 'r1', group: '财务指标', article: '第二十条' }),
        makeRule({ id: 'r2', group: '合规性', article: '第十一条' }),
        makeRule({ id: 'r3', group: '材料完整性', article: '第八条' }),
        makeRule({ id: 'r4', group: '自定义类', article: '附则' })
      ]
    }]);
    const groups = loadConfirmedChecklist('audit');
    expect(groups.map(item => item.group)).toEqual(['材料完整性', '合规性', '财务指标', '自定义类']);
  });

  it('解析中的文档与未命中的机器人不产出清单', () => {
    seedConfig([{ fileName: '解析中.pdf', status: 'parsing', rules: [] }]);
    expect(loadConfirmedChecklist('audit')).toEqual([]);
    expect(loadConfirmedChecklist('home')).toEqual([]);
  });
});
