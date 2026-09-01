// ReviewFileNav（包内文件导航）测试：R0 统一契约（ReviewPackageFile 的 fileId/fileName）。
// 覆盖：仅渲染当前包内文件、active 高亮、select/close 事件、parsing/error 状态徽标、
// 禁止 button 嵌套 button（关闭按钮与选择按钮同级）、showFileNav 能力控制、空包占位。
import { describe, expect, it } from 'vitest';
import { mount } from '@vue/test-utils';
import ReviewFileNav from './ReviewFileNav.vue';
import type { ReviewPackageFile } from '../../types/upload-review';

const files: ReviewPackageFile[] = [
  { fileId: '融资合同.pdf', fileName: '融资合同.pdf' },
  { fileId: '授信批复.pdf', fileName: '授信批复.pdf' },
  { fileId: '还款计划.xlsx', fileName: '还款计划.xlsx', status: 'parsing' },
  { fileId: '担保合同.pdf', fileName: '担保合同.pdf', status: 'error' }
];

function mountNav(props: Record<string, unknown> = {}): ReturnType<typeof mount> {
  return mount(ReviewFileNav, {
    // page 模式 R0 默认开启 showFileNav（embedded 默认关闭，由 Shell 上下文控制）
    props: { mode: 'page', files, activeFileId: '融资合同.pdf', ...props }
  });
}

describe('ReviewFileNav（包内文件导航，R0 统一契约）', () => {
  it('渲染当前包内文件页签（全部为包内文件，不跨包）；页签用 fileId 作为 key', () => {
    const wrapper = mountNav();
    const tabs = wrapper.findAll('.rfn-tab');
    expect(tabs).toHaveLength(4);
    expect(tabs.map(tab => tab.find('.rfn-name').text())).toEqual([
      '融资合同.pdf',
      '授信批复.pdf',
      '还款计划.xlsx',
      '担保合同.pdf'
    ]);
    wrapper.unmount();
  });

  it('activeFileId 对应的页签高亮（is-active + role=tab + aria-selected）', () => {
    const wrapper = mountNav({ activeFileId: '授信批复.pdf' });
    const active = wrapper.find('.rfn-tab.is-active');
    expect(active.find('.rfn-name').text()).toContain('授信批复.pdf');
    expect(active.attributes('role')).toBe('tab');
    expect(active.attributes('aria-selected')).toBe('true');
    expect(wrapper.findAll('.rfn-tab').filter(tab => tab.classes().includes('is-active'))).toHaveLength(1);
    wrapper.unmount();
  });

  it('点击选择按钮发出 select(fileId)', async () => {
    const wrapper = mountNav();
    const target = wrapper.findAll('.rfn-tab').find(tab => tab.find('.rfn-name').text().includes('还款计划.xlsx'));
    await target?.find('.rfn-select').trigger('click');
    expect(wrapper.emitted('select')).toEqual([['还款计划.xlsx']]);
    wrapper.unmount();
  });

  it('状态徽标：parsing / error 圆点（扩展字段经 R0 index signature 读取）', () => {
    const wrapper = mountNav();
    const tabs = wrapper.findAll('.rfn-tab');
    const parsing = tabs.find(tab => tab.find('.rfn-name').text().includes('还款计划.xlsx'));
    const error = tabs.find(tab => tab.find('.rfn-name').text().includes('担保合同.pdf'));
    expect(parsing?.find('.rfn-dot-parsing').exists()).toBe(true);
    expect(parsing?.find('.rfn-dot-parsing').attributes('title')).toBe('解析中');
    expect(error?.find('.rfn-dot-error').exists()).toBe(true);
    expect(error?.find('.rfn-dot-error').attributes('title')).toBe('解析失败');
    // aria-label 携带状态
    expect(parsing?.attributes('aria-label')).toBe('还款计划.xlsx（解析中）');
    expect(error?.attributes('aria-label')).toBe('担保合同.pdf（解析失败）');
    wrapper.unmount();
  });

  it('禁止 button 嵌套 button：关闭按钮与选择按钮同级（真实 DOM 断言）', () => {
    const wrapper = mountNav({ closable: true });
    // 每个 button 内部不再嵌套 button
    const buttons = wrapper.findAll('button');
    expect(buttons.length).toBeGreaterThan(0);
    for (const button of buttons) {
      expect(button.find('button').exists()).toBe(false);
    }
    expect(wrapper.findAll('button button')).toHaveLength(0);
    wrapper.unmount();
  });

  it('closable：关闭按钮与选择按钮同级，点击发出 close(fileId) 且不触发 select', async () => {
    const wrapper = mountNav({ closable: true });
    const activeTab = wrapper.find('.rfn-tab.is-active');
    const closeBtn = activeTab.find('.rfn-close');
    expect(closeBtn.exists()).toBe(true);
    expect(closeBtn.attributes('aria-label')).toBe('关闭 融资合同.pdf');
    await closeBtn.trigger('click');
    expect(wrapper.emitted('close')).toEqual([['融资合同.pdf']]);
    expect(wrapper.emitted('select')).toBeUndefined();
    wrapper.unmount();
  });

  it('closable=false：无关闭按钮', () => {
    const wrapper = mountNav({ closable: false });
    expect(wrapper.find('.rfn-close').exists()).toBe(false);
    wrapper.unmount();
  });

  it('空包：展示占位提示', () => {
    const wrapper = mountNav({ files: [] });
    expect(wrapper.find('.rfn-empty').exists()).toBe(true);
    expect(wrapper.text()).toContain('当前资料包暂无文件');
    wrapper.unmount();
  });

  it('能力由 R0 showFileNav 控制：关闭时不渲染导航', () => {
    const wrapper = mountNav({ features: { showFileNav: false } });
    expect(wrapper.find('.review-file-nav').exists()).toBe(false);
    wrapper.unmount();
  });

  it('readonly 模式 R0 默认保留文件导航（只读证据查看可切换文件）', () => {
    const wrapper = mountNav({ mode: 'readonly' });
    expect(wrapper.find('.review-file-nav').exists()).toBe(true);
    expect(wrapper.findAll('.rfn-tab')).toHaveLength(4);
    wrapper.unmount();
  });

  it('embedded 模式 R0 默认关闭文件导航（由场景负责），可局部开启', () => {
    const off = mountNav({ mode: 'embedded' });
    expect(off.find('.review-file-nav').exists()).toBe(false);

    const on = mountNav({ mode: 'embedded', features: { showFileNav: true } });
    expect(on.find('.review-file-nav').exists()).toBe(true);
    off.unmount();
    on.unmount();
  });
});
