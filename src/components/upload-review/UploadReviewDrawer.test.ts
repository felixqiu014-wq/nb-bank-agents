import { describe, expect, it, vi } from 'vitest';
import { mount } from '@vue/test-utils';
import UploadReviewDrawer from './UploadReviewDrawer.vue';

vi.mock('./UploadReviewPanel.vue', () => ({
  default: {
    name: 'UploadReviewPanel',
    props: ['target', 'source', 'scene', 'mode'],
    emits: ['ready', 'confirmed', 'error'],
    template: '<div data-test="review-panel"><button type="button" data-test="confirm-from-panel" @click="$emit(\'confirmed\', { target: \'financing\', source: \'sheet\', auxiliary: false, data: { target: \'financing\' } })">确认上传</button></div>'
  }
}));

describe('UploadReviewDrawer', () => {
  it('打开时显示审阅宿主，关闭时发出 update:open 且不锁定背景滚动', async () => {
    const wrapper = mount(UploadReviewDrawer, {
      props: {
        open: true,
        target: 'financing',
        source: 'sheet',
        title: '智能上传融资台账'
      },
      global: {
        stubs: { Teleport: true }
      }
    });

    expect(wrapper.text()).toContain('智能上传融资台账');
    expect(wrapper.find('[data-test="review-panel"]').exists()).toBe(true);
    expect(document.body.style.overflow).toBe('');

    await wrapper.get('button[aria-label="关闭上传抽屉"]').trigger('click');
    expect(wrapper.emitted('update:open')).toEqual([[false]]);

    wrapper.unmount();
    expect(document.body.style.overflow).toBe('');
  });

  it('把审阅面板的确认事件原样转发给场景宿主', async () => {
    const wrapper = mount(UploadReviewDrawer, {
      props: { open: true, target: 'financing', source: 'sheet' },
      global: { stubs: { Teleport: true } }
    });

    await wrapper.get('[data-test="confirm-from-panel"]').trigger('click');
    expect(wrapper.emitted('confirmed')).toEqual([[
      { target: 'financing', source: 'sheet', auxiliary: false, data: { target: 'financing' } }
    ]]);
    wrapper.unmount();
  });

  it('点击抽屉外的空白区域时关闭抽屉', async () => {
    const wrapper = mount(UploadReviewDrawer, {
      props: { open: true, target: 'financing', source: 'sheet' },
      global: { stubs: { Teleport: true } }
    });

    await wrapper.get('.upload-review-drawer-layer').trigger('pointerdown');
    expect(wrapper.emitted('update:open')).toEqual([[false]]);
    wrapper.unmount();
  });
});
