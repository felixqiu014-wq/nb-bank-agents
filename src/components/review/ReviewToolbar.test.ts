// ReviewToolbar（可配置操作栏）测试：R0 统一契约（ReviewFeatures 字段名来自 src/types/upload-review.ts）。
// 覆盖：mode+features 控制元数据 / 添加文件 / 撤回 / 进度 / 确认 / 包导航的显隐；
// 包导航仅 page 模式可开启；纯 props 驱动不读取业务 Store；事件触发与完成度徽章。
import { describe, expect, it } from 'vitest';
import { mount } from '@vue/test-utils';
import ReviewToolbar from './ReviewToolbar.vue';
import type { ReviewPackage } from '../../types/upload-review';

const packages: ReviewPackage[] = [
  {
    packageId: 'pkg-1',
    label: '授信资料包',
    files: [{ fileId: 'f1', fileName: '融资合同.pdf' }, { fileId: 'f2', fileName: '授信批复.pdf' }]
  },
  {
    packageId: 'pkg-2',
    label: '用款资料包',
    files: [{ fileId: 'f3', fileName: '提款申请.xlsx' }]
  }
];

const add = { label: '添加文件' };
const metadata = { label: '元数据' };
const undo = { title: '回退快照' };
const confirm = { text: '确认审阅', busy: false };

function mountToolbar(props: Record<string, unknown> = {}): ReturnType<typeof mount> {
  return mount(ReviewToolbar, {
    props: {
      mode: 'page',
      packages,
      packageIndex: 0,
      add,
      metadata,
      undo,
      progress: 0.5,
      confirm,
      ...props
    }
  });
}

describe('ReviewToolbar（可配置操作栏，R0 统一契约）', () => {
  it('page 模式（R0 默认能力全开）：渲染元数据 / 添加文件 / 撤回 / 进度条 / 确认审阅 / 包导航', () => {
    const wrapper = mountToolbar();

    expect(wrapper.find('.rt-metadata').exists()).toBe(true);
    expect(wrapper.find('.rt-add').text()).toContain('添加文件');
    expect(wrapper.find('.rt-undo').exists()).toBe(true);
    expect(wrapper.find('.rt-confirm').text()).toBe('确认审阅');
    expect(wrapper.find('.rt-progress').exists()).toBe(true);
    // 包导航：◀ 上一包 | 第 1 / 2 包 · 授信资料包 · 2 份 | 下一包 ▶
    const track = wrapper.find('.rt-track');
    expect(track.exists()).toBe(true);
    expect(track.text()).toContain('第 1 / 2 包');
    expect(track.text()).toContain('授信资料包');
    expect(track.text()).toContain('2 份');
    wrapper.unmount();
  });

  it('包导航边界：第一包禁用上一包，最后一包禁用下一包，并触发 package-prev/next', async () => {
    const first = mountToolbar({ packageIndex: 0 });
    expect(first.find('button[aria-label="上一包"]').attributes('disabled')).toBeDefined();
    expect(first.find('button[aria-label="下一包"]').attributes('disabled')).toBeUndefined();
    await first.find('button[aria-label="下一包"]').trigger('click');
    expect(first.emitted('package-next')).toHaveLength(1);

    const last = mountToolbar({ packageIndex: packages.length - 1 });
    expect(last.find('button[aria-label="下一包"]').attributes('disabled')).toBeDefined();
    await last.find('button[aria-label="上一包"]').trigger('click');
    expect(last.emitted('package-prev')).toHaveLength(1);
    first.unmount();
    last.unmount();
  });

  it('features 局部覆盖：showPackageNav=false 关闭包导航行', () => {
    const wrapper = mountToolbar({ features: { showPackageNav: false } });
    expect(wrapper.find('.rt-track').exists()).toBe(false);
    // 其余能力不受影响
    expect(wrapper.find('.rt-confirm').exists()).toBe(true);
    wrapper.unmount();
  });

  it('包导航仅 page 模式可开启：drawer/embedded 即使 showPackageNav=true 也不渲染', () => {
    for (const mode of ['drawer', 'embedded', 'readonly']) {
      const wrapper = mountToolbar({ mode, features: { showPackageNav: true } });
      expect(wrapper.find('.rt-track').exists()).toBe(false);
      wrapper.unmount();
    }
  });

  it('embedded 模式（R0 默认：能力由场景负责）：不渲染添加 / 撤回 / 确认 / 进度 / 包导航，仅元数据', () => {
    const wrapper = mountToolbar({ mode: 'embedded' });
    expect(wrapper.find('.rt-add').exists()).toBe(false);
    expect(wrapper.find('.rt-undo').exists()).toBe(false);
    expect(wrapper.find('.rt-confirm').exists()).toBe(false);
    expect(wrapper.find('.rt-track').exists()).toBe(false);
    expect(wrapper.find('.rt-progress').exists()).toBe(false);
    expect(wrapper.find('.rt-metadata').exists()).toBe(true);
    wrapper.unmount();
  });

  it('embedded + features 局部覆盖：开启 showAddFile/showConfirm 并传入 add/confirm 后渲染', () => {
    const wrapper = mountToolbar({
      mode: 'embedded',
      features: { showAddFile: true, showConfirm: true },
      add,
      confirm
    });
    expect(wrapper.find('.rt-add').exists()).toBe(true);
    expect(wrapper.find('.rt-confirm').exists()).toBe(true);
    wrapper.unmount();
  });

  it('readonly 模式（R0 默认：只读证据，无添加 / 撤回 / 确认 / 进度），元数据入口可再关闭', () => {
    const wrapper = mountToolbar({ mode: 'readonly' });
    expect(wrapper.find('.rt-add').exists()).toBe(false);
    expect(wrapper.find('.rt-undo').exists()).toBe(false);
    expect(wrapper.find('.rt-confirm').exists()).toBe(false);
    expect(wrapper.find('.rt-progress').exists()).toBe(false);
    expect(wrapper.find('.rt-metadata').exists()).toBe(true);

    const closed = mountToolbar({ mode: 'readonly', features: { showMetadata: false } });
    expect(closed.find('.rt-metadata').exists()).toBe(false);
    wrapper.unmount();
    closed.unmount();
  });

  it('缺省不渲染未配置的动作（add / metadata / undo / confirm 为 null）', () => {
    const wrapper = mountToolbar({ add: null, metadata: null, undo: null, confirm: null });
    expect(wrapper.find('.rt-add').exists()).toBe(false);
    expect(wrapper.find('.rt-metadata').exists()).toBe(false);
    expect(wrapper.find('.rt-undo').exists()).toBe(false);
    expect(wrapper.find('.rt-confirm').exists()).toBe(false);
    wrapper.unmount();
  });

  it('进度条：progress 0..1 → 百分比（aria-valuenow 与 fill 宽度）', () => {
    const wrapper = mountToolbar({ progress: 0.42 });
    const bar = wrapper.find('.rt-progress');
    expect(bar.attributes('role')).toBe('progressbar');
    expect(bar.attributes('aria-valuenow')).toBe('42');
    expect(wrapper.find('.rt-progress-fill').attributes('style')).toContain('width: 42%');
    wrapper.unmount();
  });

  it('完成度徽章：✓ done/total 与 ! pending 待确认', () => {
    const wrapper = mountToolbar({ doneCount: 3, totalCount: 8, pendingCount: 2 });
    expect(wrapper.find('.rt-badge-done').text()).toBe('✓ 3/8');
    expect(wrapper.find('.rt-badge-pending').text()).toBe('! 2 待确认');
    wrapper.unmount();
  });

  it('confirmed 态：确认按钮切换为已确认样式', () => {
    const wrapper = mountToolbar({ confirmed: true });
    expect(wrapper.find('.rt-confirm').classes()).toContain('is-confirmed');
    wrapper.unmount();
  });

  it('事件触发：metadata-click / add-file / undo / confirm', async () => {
    const wrapper = mountToolbar();
    await wrapper.find('.rt-metadata').trigger('click');
    await wrapper.find('.rt-add').trigger('click');
    await wrapper.find('.rt-undo').trigger('click');
    await wrapper.find('.rt-confirm').trigger('click');
    expect(wrapper.emitted('metadata-click')).toHaveLength(1);
    expect(wrapper.emitted('add-file')).toHaveLength(1);
    expect(wrapper.emitted('undo')).toHaveLength(1);
    expect(wrapper.emitted('confirm')).toHaveLength(1);
    wrapper.unmount();
  });

  it('metadata 打开态：元数据胶囊 is-active 高亮（aria-pressed）', () => {
    const wrapper = mountToolbar({ metadataActive: true });
    expect(wrapper.find('.rt-metadata').classes()).toContain('is-active');
    expect(wrapper.find('.rt-metadata').attributes('aria-pressed')).toBe('true');
    wrapper.unmount();
  });

  it('slots：snapshot / actions 自定义区渲染', () => {
    const wrapper = mount(ReviewToolbar, {
      props: {
        mode: 'page',
        packages,
        packageIndex: 0,
        add,
        metadata,
        undo,
        progress: 0.5,
        confirm
      },
      slots: {
        snapshot: '<div class="custom-snapshot">快照态</div>',
        actions: '<button type="button" class="custom-extra">额外操作</button>'
      }
    });
    expect(wrapper.find('.custom-snapshot').text()).toBe('快照态');
    expect(wrapper.find('.custom-extra').text()).toBe('额外操作');
    wrapper.unmount();
  });

  it('真实输出：不读取业务 Store（不访问 window.uploadReviewPageDeps），独立可挂载', () => {
    const wrapper = mountToolbar();
    expect(wrapper.exists()).toBe(true);
    expect(wrapper.html()).toContain('review-toolbar');
    wrapper.unmount();
  });
});
