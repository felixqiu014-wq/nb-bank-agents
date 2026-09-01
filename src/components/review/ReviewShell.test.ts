// ReviewShell（Review 公共外壳）测试：R0 统一契约（mode+features 来自 src/types/upload-review.ts）。
// 覆盖：mode 决定头部显隐（embedded 恒不渲染自身顶栏）、contentEditable/editableMetadata 数据属性、
// drawer 形态的关闭按钮 / ESC / 外部点击收起 / 焦点移入 / 响应式 class、slots 渲染、provide 上下文继承。
import { describe, expect, it } from 'vitest';
import { h } from 'vue';
import { mount } from '@vue/test-utils';
import ReviewShell from './ReviewShell.vue';
import ReviewToolbar from './ReviewToolbar.vue';
import ReviewFileNav from './ReviewFileNav.vue';
import type { ReviewPackage } from '../../types/upload-review';

function mountShell(props: Record<string, unknown> = {}, slots: Record<string, unknown> = {}): ReturnType<typeof mount> {
  return mount(ReviewShell, {
    props: { ...props },
    slots: {
      default: '<div class="mock-body">主体内容</div>',
      ...slots
    },
    global: { stubs: { Teleport: true } }
  });
}

describe('ReviewShell（Review 公共外壳，R0 统一契约）', () => {
  it('page 模式：渲染自身头部（标题 + 副标题）与主体插槽', () => {
    const wrapper = mountShell({
      mode: 'page',
      title: '文档解析审阅',
      subtitle: '解析、字段映射与确认均在此完成'
    });

    expect(wrapper.find('.review-shell').exists()).toBe(true);
    expect(wrapper.find('.review-shell--page').exists()).toBe(true);
    expect(wrapper.find('.review-shell__head').exists()).toBe(true);
    expect(wrapper.find('.review-shell__head-title strong').text()).toBe('文档解析审阅');
    expect(wrapper.find('.review-shell__head-title span').text()).toBe('解析、字段映射与确认均在此完成');
    expect(wrapper.find('.mock-body').text()).toBe('主体内容');
    // page 模式无抽屉关闭按钮
    expect(wrapper.find('.review-shell__close').exists()).toBe(false);
    wrapper.unmount();
  });

  it('embedded 模式：根本不渲染自身 header（场景 ScopeRails 作为唯一顶栏）', () => {
    const wrapper = mountShell({ mode: 'embedded', title: '不应显示' });
    expect(wrapper.find('.review-shell__head').exists()).toBe(false);
    expect(wrapper.find('.review-shell--embedded').exists()).toBe(true);
    expect(wrapper.find('.mock-body').exists()).toBe(true);
    wrapper.unmount();
  });

  it('drawer / readonly 模式渲染外壳头部（抽屉外壳负责顶栏）', () => {
    const drawer = mountShell({ mode: 'drawer', title: '上传资料', open: true });
    expect(drawer.find('.review-shell__head').exists()).toBe(true);
    expect(drawer.find('.review-shell__head-title strong').text()).toBe('上传资料');

    const readonly = mountShell({ mode: 'readonly', title: '发票与支付记录', open: true });
    expect(readonly.find('.review-shell__head').exists()).toBe(true);
    expect(readonly.find('.review-shell__head-title strong').text()).toBe('发票与支付记录');
    drawer.unmount();
    readonly.unmount();
  });

  it('editable 能力通过 R0 features 数据属性暴露：readonly 强制只读（contentEditable/editableMetadata=false）', () => {
    const editable = mountShell({ mode: 'page' });
    expect(editable.find('.review-shell').attributes('data-editable')).toBe('true');
    expect(editable.find('.review-shell').attributes('data-editable-metadata')).toBe('true');

    const readonly = mountShell({ mode: 'readonly', open: true });
    expect(readonly.find('.review-shell').attributes('data-editable')).toBe('false');
    expect(readonly.find('.review-shell').attributes('data-editable-metadata')).toBe('false');
    editable.unmount();
    readonly.unmount();
  });

  it('features 局部覆盖可关闭内容编辑（contentEditable=false）', () => {
    const wrapper = mountShell({ mode: 'page', features: { contentEditable: false } });
    expect(wrapper.find('.review-shell').attributes('data-editable')).toBe('false');
    wrapper.unmount();
  });

  it('drawer 形态：渲染抽屉 class 与关闭按钮，点击关闭发出 close + update:open false', async () => {
    const wrapper = mountShell({ mode: 'drawer', title: '上传资料', open: true });
    expect(wrapper.find('.review-shell.is-drawer').exists()).toBe(true);

    await wrapper.find('.review-shell__close').trigger('click');
    expect(wrapper.emitted('close')).toHaveLength(1);
    expect(wrapper.emitted('update:open')).toEqual([[false]]);
    wrapper.unmount();
  });

  it('drawer 形态：open=false 时不渲染抽屉（v-model:open 受控）', () => {
    const wrapper = mountShell({ mode: 'drawer', open: false });
    expect(wrapper.find('.review-shell').exists()).toBe(false);
    wrapper.unmount();
  });

  it('drawer 形态：ESC 键关闭', async () => {
    const wrapper = mountShell({ mode: 'drawer', open: true });
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(wrapper.emitted('update:open')).toEqual([[false]]);
    wrapper.unmount();
  });

  it('drawer 形态：点击抽屉外部自动收起（pointerdown 监听）', async () => {
    const wrapper = mountShell({ mode: 'drawer', open: true });
    await new Promise(resolve => requestAnimationFrame(resolve));
    await new Promise(resolve => setTimeout(resolve, 20));

    document.body.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }));
    await wrapper.vm.$nextTick();
    expect(wrapper.emitted('update:open')).toEqual([[false]]);
    wrapper.unmount();
  });

  it('drawer 形态：点击抽屉内部时不收起', async () => {
    const wrapper = mountShell({ mode: 'drawer', open: true });
    await new Promise(resolve => requestAnimationFrame(resolve));
    await new Promise(resolve => setTimeout(resolve, 20));

    await wrapper.find('.review-shell__head').trigger('pointerdown');
    await wrapper.vm.$nextTick();
    expect(wrapper.emitted('update:open')).toBeUndefined();
    wrapper.unmount();
  });

  it('drawer 形态：closable=false 时 ESC / 关闭按钮均不生效', async () => {
    const wrapper = mountShell({ mode: 'drawer', open: true, closable: false });
    expect(wrapper.find('.review-shell__close').exists()).toBe(false);
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(wrapper.emitted('update:open')).toBeUndefined();
    wrapper.unmount();
  });

  it('drawer 形态：点击外部时 .cc-payment-link 内的 pointerdown 不触发收起（宿主切换单据竞态保护）', async () => {
    const wrapper = mountShell({ mode: 'drawer', open: true });
    await new Promise(resolve => requestAnimationFrame(resolve));
    await new Promise(resolve => setTimeout(resolve, 20));

    const link = document.createElement('button');
    link.className = 'cc-payment-link';
    document.body.appendChild(link);
    link.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }));
    await wrapper.vm.$nextTick();
    expect(wrapper.emitted('update:open')).toBeUndefined();
    link.remove();
    wrapper.unmount();
  });

  it('slots：header / toolbar / footer 均可自定义；header 自定义后不再渲染默认标题与 header-actions', async () => {
    const wrapper = mountShell(
      { mode: 'page', title: '默认标题', closable: false },
      {
        header: '<span class="custom-header">自定义头部</span>',
        toolbar: '<div class="custom-toolbar">操作栏</div>',
        footer: '<div class="custom-footer">底部</div>'
      }
    );
    expect(wrapper.find('.custom-header').text()).toBe('自定义头部');
    // header 插槽替换后不再渲染默认标题 / header-actions
    expect(wrapper.find('.review-shell__head-title').exists()).toBe(false);
    expect(wrapper.find('.review-shell__head-actions').exists()).toBe(false);
    expect(wrapper.find('.custom-toolbar').text()).toBe('操作栏');
    expect(wrapper.find('.custom-footer').text()).toBe('底部');
    wrapper.unmount();
  });

  it('header-actions 插槽：不提供 header 时渲染在默认头部右侧操作区', () => {
    const wrapper = mountShell(
      { mode: 'page', title: '默认标题' },
      {
        'header-actions': '<button type="button" class="custom-action">返回看板</button>'
      }
    );
    expect(wrapper.find('.review-shell__head-title strong').text()).toBe('默认标题');
    expect(wrapper.find('.custom-action').text()).toBe('返回看板');
    wrapper.unmount();
  });

  it('Toolbar / FileNav 嵌套在 Shell 内自动继承 R0 mode + features（provide 上下文）', () => {
    const packageData: ReviewPackage = {
      packageId: 'pkg-1',
      label: '授信资料包',
      files: [
        { fileId: 'f1', fileName: '融资合同.pdf' },
        { fileId: 'f2', fileName: '授信批复.pdf' }
      ]
    };
    const wrapper = mount(ReviewShell, {
      props: { mode: 'page', title: '继承测试' },
      slots: {
        toolbar: () =>
          h(ReviewToolbar, {
            packages: [packageData],
            packageIndex: 0,
            add: { label: '添加文件' },
            metadata: { label: '元数据' },
            undo: {},
            confirm: { text: '确认审阅' }
          }),
        default: () =>
          h(ReviewFileNav, {
            files: packageData.files,
            activeFileId: 'f1'
          })
      },
      global: { stubs: { Teleport: true } }
    });
    // provide 继承：page 模式默认开启包导航 / 文件导航（R0 showPackageNav/showFileNav）
    expect(wrapper.find('.rt-track').exists()).toBe(true);
    expect(wrapper.find('.review-file-nav').exists()).toBe(true);
    wrapper.unmount();
  });
});
