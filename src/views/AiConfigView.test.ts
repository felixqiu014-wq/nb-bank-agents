import { nextTick } from 'vue';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mount } from '@vue/test-utils';
import { createMemoryHistory, createRouter } from 'vue-router';

describe('AiConfigView 知识库上传入口', () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => localStorage.clear());

  it('点击业务知识上传按钮后打开上传面板', async () => {
    const { default: AiConfigView } = await import('./AiConfigView.vue');
    const router = createRouter({
      history: createMemoryHistory(),
      routes: [{ path: '/ai-config', name: 'ai-config', component: { template: '<div />' } }]
    });
    await router.push('/ai-config?agent=financing');
    await router.isReady();

    const wrapper = mount(AiConfigView, { global: { plugins: [router] } });
    const uploadButton = wrapper.find('.kb-actions .ui-button');

    expect(uploadButton.exists()).toBe(true);
    await uploadButton.trigger('click');
    await nextTick();

    expect(wrapper.find('.knowledge-drawer-layer').exists()).toBe(true);
    expect(wrapper.find('#knowledge-upload-title').text()).toBe('上传业务数据');
  });
});
