import { describe, expect, it } from 'vitest';
import { mount } from '@vue/test-utils';
import RuleKnowledgePreview from './RuleKnowledgePreview.vue';
import type { AgentKnowledgeDocument } from '../../domain/agent-knowledge-base';

const documentFixture: AgentKnowledgeDocument = {
  id: 'uploaded-audit-rule-1',
  agentKey: 'audit',
  category: 'rule',
  name: '共性需求.docx',
  description: '审核制度规则',
  source: '共性需求.docx',
  type: 'DOCX',
  mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  sizeLabel: '352.4 KB',
  updatedAt: '2026-08-25',
  chunks: 3,
  status: 'local',
  previewText: '',
  rules: [
    { id: 'r1', article: '第1条', text: '材料应完整。', group: '材料完整性', enabled: true, confirmed: false },
    { id: 'r2', article: '第2条', text: '申请须履行审批程序。', group: '流程程序', enabled: true, confirmed: true }
  ]
};

describe('RuleKnowledgePreview', () => {
  it('按规则分组展示，并支持全部确认、启停和删除', async () => {
    const wrapper = mount(RuleKnowledgePreview, {
      props: { document: documentFixture, returnLocation: { name: 'ai-config' } },
      global: { stubs: { RouterLink: true } }
    });

    expect(wrapper.text()).toContain('材料完整性');
    expect(wrapper.text()).toContain('流程程序');
    expect(wrapper.text()).toContain('已确认 1/2');

    await wrapper.find('button[title="确认规则"]').trigger('click');
    expect(wrapper.emitted('update')?.at(-1)?.[0]).toEqual(expect.arrayContaining([expect.objectContaining({ id: 'r1', confirmed: true })]));

    await wrapper.get('button[aria-label="删除规则"]').trigger('click');
    expect(wrapper.emitted('update')?.at(-1)?.[0]).toHaveLength(1);

    await wrapper.findAll('button').find(button => button.text() === '全部确认')?.trigger('click');
    expect(wrapper.emitted('update')?.at(-1)?.[0]).toEqual(expect.arrayContaining([expect.objectContaining({ confirmed: true })]));
  });

  it('支持切换到切片预览', async () => {
    const wrapper = mount(RuleKnowledgePreview, {
      props: { document: documentFixture, returnLocation: { name: 'ai-config' } },
      global: { stubs: { RouterLink: true } }
    });
    await wrapper.findAll('button').find(button => button.text() === '切片预览')?.trigger('click');
    expect(wrapper.text()).toContain('每条切片对应一个条款编号');
    expect(wrapper.text()).toContain('第1条');
  });
});
