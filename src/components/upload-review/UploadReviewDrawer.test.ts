import { describe, expect, it, vi } from 'vitest';
import { mount } from '@vue/test-utils';
import UploadReviewDrawer from './UploadReviewDrawer.vue';

vi.mock('./UploadReviewPanel.vue', () => ({
  default: {
    name: 'UploadReviewPanel',
    props: ['target', 'source', 'scene', 'mode'],
    emits: ['ready', 'confirmed', 'error'],
    template: '<div data-test="review-panel"><button type="button" data-test="ready-from-panel" @click="$emit(\'ready\')">就绪</button><button type="button" data-test="confirm-from-panel" @click="$emit(\'confirmed\', { target: \'financing\', source: \'sheet\', auxiliary: false, data: { target: \'financing\' } })">确认上传</button></div>'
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

  it('点击抽屉外部区域时自动收起（pointerdown 监听）', async () => {
    const wrapper = mount(UploadReviewDrawer, {
      props: { open: true, target: 'financing', source: 'sheet' },
      global: { stubs: { Teleport: true } }
    });
    // 等待 rAF 注册全局监听
    await new Promise(resolve => requestAnimationFrame(resolve));
    await new Promise(resolve => setTimeout(resolve, 20));

    // 模拟点击抽屉外（body 自身，drawerEl 不包含它）。jsdom 无 PointerEvent，用 MouseEvent 兼容。
    document.body.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }));
    await wrapper.vm.$nextTick();
    expect(wrapper.emitted('update:open')).toEqual([[false]]);

    wrapper.unmount();
  });

  it('点击抽屉内部时不收起', async () => {
    const wrapper = mount(UploadReviewDrawer, {
      props: { open: true, target: 'financing', source: 'sheet' },
      global: { stubs: { Teleport: true } }
    });
    await new Promise(resolve => requestAnimationFrame(resolve));
    await new Promise(resolve => setTimeout(resolve, 20));

    // 点击抽屉头内部
    await wrapper.find('.upload-review-drawer-head').trigger('pointerdown');
    await wrapper.vm.$nextTick();
    expect(wrapper.emitted('update:open')).toBeUndefined();

    wrapper.unmount();
  });

  it('查看模式：viewFiles 传入时，面板就绪后把文件 fetch 成 File 送入 legacy 审阅链路', async () => {
    // 模拟图片资源：fetch 返回可读 blob
    const fetchMock = vi.fn(async (_url: string) => ({
      ok: true,
      status: 200,
      blob: async () => new Blob(['fake-image-bytes'], { type: 'image/jpeg' })
    }));
    vi.stubGlobal('fetch', fetchMock);
    const handleFiles = vi.fn();
    (window as unknown as { uploadReviewPageApi?: unknown }).uploadReviewPageApi = { handleFiles };

    const wrapper = mount(UploadReviewDrawer, {
      props: {
        open: true,
        target: 'reimburse',
        source: 'claims',
        title: 'BX-2026-0612 · 发票与支付记录',
        viewFiles: [
          { fileName: '发票-243170000552.jpg', url: '/data/reimburse-samples/taxi-001.jpg', slotId: 'invoice-files', slotLabel: '发票文件' },
          { fileName: '支付记录-PAY20260702088.jpg', url: '/data/reimburse-samples/payment-01.jpg', slotId: 'payment-records', slotLabel: '支付记录' }
        ]
      },
      global: { stubs: { Teleport: true } }
    });

    // 面板就绪 → 触发查看模式装配
    await wrapper.get('[data-test="ready-from-panel"]').trigger('click');
    await new Promise(resolve => setTimeout(resolve, 30));

    expect(wrapper.emitted('ready')).toBeTruthy();
    expect(handleFiles).toHaveBeenCalledTimes(1);
    const sources = handleFiles.mock.calls[0][0] as Array<{
      file: File; uploadId: string; slotId: string; slotLabel: string;
    }>;
    expect(sources).toHaveLength(2);
    expect(sources[0].file).toBeInstanceOf(File);
    expect(sources[0].file.name).toBe('发票-243170000552.jpg');
    expect(sources[0].slotId).toBe('invoice-files');
    expect(sources[0].slotLabel).toBe('发票文件');
    expect(sources[1].file.name).toBe('支付记录-PAY20260702088.jpg');
    expect(sources[1].slotId).toBe('payment-records');
    expect(sources[1].slotLabel).toBe('支付记录');

    wrapper.unmount();
    vi.unstubAllGlobals();
    delete (window as unknown as { uploadReviewPageApi?: unknown }).uploadReviewPageApi;
  });

  it('查看模式：viewFiles 为空时不调用 handleFiles（保持原上传流程）', async () => {
    const handleFiles = vi.fn();
    (window as unknown as { uploadReviewPageApi?: unknown }).uploadReviewPageApi = { handleFiles };
    const wrapper = mount(UploadReviewDrawer, {
      props: { open: true, target: 'reimburse', source: 'claims' },
      global: { stubs: { Teleport: true } }
    });

    await wrapper.get('[data-test="ready-from-panel"]').trigger('click');
    await new Promise(resolve => setTimeout(resolve, 30));
    expect(handleFiles).not.toHaveBeenCalled();

    wrapper.unmount();
    delete (window as unknown as { uploadReviewPageApi?: unknown }).uploadReviewPageApi;
  });
});
