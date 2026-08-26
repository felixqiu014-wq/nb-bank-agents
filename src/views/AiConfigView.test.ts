import { nextTick } from 'vue';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mount } from '@vue/test-utils';
import { createMemoryHistory, createRouter } from 'vue-router';
import { AGENT_KNOWLEDGE_STORAGE_KEY } from '../domain/agent-knowledge-base';

describe('AiConfigView 知识库上传入口', () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => localStorage.clear());

  it('进入配置页默认展示提示词配置', async () => {
    const { default: AiConfigView } = await import('./AiConfigView.vue');
    const router = createRouter({
      history: createMemoryHistory(),
      routes: [{ path: '/ai-config', name: 'ai-config', component: { template: '<div />' } }]
    });
    await router.push('/ai-config?agent=financing');
    await router.isReady();

    const wrapper = mount(AiConfigView, { global: { plugins: [router] } });

    expect(wrapper.find('#config-module-tab-prompt').attributes('aria-selected')).toBe('true');
    expect(wrapper.find('#config-module-panel-prompt').exists()).toBe(true);
    expect(wrapper.find('#config-module-panel-basic').exists()).toBe(false);
  });

  it('点击业务知识上传按钮后直接打开文件选择器', async () => {
    const { default: AiConfigView } = await import('./AiConfigView.vue');
    const router = createRouter({
      history: createMemoryHistory(),
      routes: [{ path: '/ai-config', name: 'ai-config', component: { template: '<div />' } }]
    });
    await router.push('/ai-config?agent=financing');
    await router.isReady();

    const wrapper = mount(AiConfigView, { global: { plugins: [router] } });
    await wrapper.find('#config-module-tab-knowledge').trigger('click');
    const uploadButton = wrapper.find('.kb-actions .ui-button');

    expect(uploadButton.exists()).toBe(true);
    await uploadButton.trigger('click');
    await nextTick();

    const input = wrapper.find('.knowledge-upload-input');
    expect(input.exists()).toBe(true);
    expect(input.attributes('accept')).toContain('.csv');
    expect(wrapper.find('.knowledge-drawer-layer').exists()).toBe(false);

    const file = new File(['日期,金额\n2026-08-25,100'], '业务数据.csv', { type: 'text/csv' });
    Object.defineProperty(input.element, 'files', { configurable: true, value: [file] });
    await input.trigger('change');
    await vi.waitFor(() => {
      const documents = JSON.parse(localStorage.getItem(AGENT_KNOWLEDGE_STORAGE_KEY) || '[]');
      expect(documents.some((document: { name?: string }) => document.name === '业务数据.csv')).toBe(true);
    });
  });

  it('上传 Agent logo 后更新预览和当前配置', async () => {
    const { default: AiConfigView } = await import('./AiConfigView.vue');
    const router = createRouter({
      history: createMemoryHistory(),
      routes: [{ path: '/ai-config', name: 'ai-config', component: { template: '<div />' } }]
    });
    await router.push('/ai-config?agent=financing');
    await router.isReady();

    const wrapper = mount(AiConfigView, { global: { plugins: [router] } });
    await wrapper.find('#config-module-tab-basic').trigger('click');
    const input = wrapper.find('input[type="file"]');
    const file = new File(['logo'], 'agent-logo.png', { type: 'image/png' });

    Object.defineProperty(input.element, 'files', { configurable: true, value: [file] });
    await input.trigger('change');

    await vi.waitFor(() => {
      expect(wrapper.find('.config-avatar-preview img').attributes('src')).toMatch(/^data:image\/png;base64,/);
    });
  });

  it('从规则知识预览返回后定位到对应记录', async () => {
    localStorage.setItem(AGENT_KNOWLEDGE_STORAGE_KEY, JSON.stringify([{
      id: 'uploaded-financing-rule-focus',
      agentKey: 'financing',
      category: 'rule',
      name: '共性需求.docx',
      description: '审核制度规则',
      source: '共性需求.docx',
      type: 'DOCX',
      mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      sizeLabel: '352 KB',
      updatedAt: '2026-08-25',
      chunks: 4,
      status: 'local',
      previewText: '',
      rules: []
    }]));
    const scrollSpy = vi.fn();
    Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', { configurable: true, value: scrollSpy });
    const { default: AiConfigView } = await import('./AiConfigView.vue');
    const router = createRouter({
      history: createMemoryHistory(),
      routes: [{ path: '/ai-config', name: 'ai-config', component: { template: '<div />' } }]
    });
    await router.push('/ai-config?agent=financing&focusKnowledge=uploaded-financing-rule-focus&focusCategory=rule');
    await router.isReady();

    const wrapper = mount(AiConfigView, { attachTo: document.body, global: { plugins: [router] } });
    await vi.waitFor(() => expect(wrapper.find('#knowledge-panel-rule').exists()).toBe(true));
    await vi.waitFor(() => expect(wrapper.find('#knowledge-record-uploaded-financing-rule-focus').exists()).toBe(true));
    await new Promise(resolve => setTimeout(resolve, 180));
    expect(scrollSpy).toHaveBeenCalled();
    wrapper.unmount();
    delete (HTMLElement.prototype as unknown as { scrollIntoView?: unknown }).scrollIntoView;
  });
});
