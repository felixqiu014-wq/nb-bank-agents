// 平台管理页 toast：回归修复「空 toast 常驻页面右下角」。
// 根因：useToast 返回普通对象包裹的 ref，模板复合表达式 `toast.visible && toast.text` 中
// 嵌套 ref 不会被自动解包（Ref 对象恒为 truthy），导致空容器常驻渲染。
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { nextTick } from 'vue';
import { mount, RouterLinkStub } from '@vue/test-utils';
import { createRouter, createWebHashHistory } from 'vue-router';
import PlatformAdminView from './PlatformAdminView.vue';

async function mountPlatformAdmin() {
  const router = createRouter({
    history: createWebHashHistory(),
    routes: [{ path: '/platform', name: 'platform', component: PlatformAdminView }]
  });
  await router.push('/platform');
  return mount(PlatformAdminView, {
    global: { plugins: [router], stubs: { RouterLink: RouterLinkStub } },
    attachTo: document.body
  });
}

describe('PlatformAdminView · toast 提示', () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => localStorage.clear());

  it('空闲状态下不渲染 toast 容器', async () => {
    const wrapper = await mountPlatformAdmin();
    await nextTick();

    expect(wrapper.find('.platform-toast').exists()).toBe(false);

    wrapper.unmount();
  });

  it('操作完成后显示结果提示文本', async () => {
    const wrapper = await mountPlatformAdmin();
    await nextTick();

    const createButton = wrapper.findAll('button').find(button => button.text() === '新增用户');
    expect(createButton).toBeDefined();
    await createButton!.trigger('click');
    await nextTick();
    await wrapper.find('form.platform-modal-body').trigger('submit');
    await nextTick();

    const toast = wrapper.find('.platform-toast');
    expect(toast.exists()).toBe(true);
    expect(toast.text().length).toBeGreaterThan(0);

    wrapper.unmount();
  });
});
