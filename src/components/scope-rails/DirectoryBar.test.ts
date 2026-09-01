// DirectoryBar —— review 目录条变形公共组件（规格 §1.4）单元测试
import { describe, expect, it, vi } from 'vitest';
import { mount } from '@vue/test-utils';
import DirectoryBar, {
  type DirectoryConfirm,
  type DirectoryFile,
  type DirectoryGroup,
  type DirectoryKeyframe
} from './DirectoryBar.vue';

// jsdom 无原生 scrollIntoView，打桩
Element.prototype.scrollIntoView = vi.fn();

const files: DirectoryFile[] = [
  { key: '融资合同.pdf', name: '融资合同.pdf' },
  { key: '授信批复.pdf', name: '授信批复.pdf' },
  { key: '还款计划.xlsx', name: '还款计划.xlsx' },
  { key: '担保合同.pdf', name: '担保合同.pdf' },
  { key: 'LPR 表.xlsx', name: 'LPR 表.xlsx' }
];

const groups: DirectoryGroup[] = [
  { key: '合同要素', label: '合同要素', no: 1 },
  { key: '金额条款', label: '金额条款', no: 2 },
  { key: '日期与签署', label: '日期与签署', no: 3 },
  { key: '__abnormal__', label: '异常聚合', no: 4, count: 3, tone: 'risk', priorityExpand: true }
];

const keyframes: DirectoryKeyframe[] = [
  { id: 's1', label: '借款主体', at: 0.1 },
  { id: 's2', label: '金额条款', at: 0.45 },
  { id: 's3', label: '签署页', at: 0.9 }
];

const confirm: DirectoryConfirm = { text: '确认审阅', busy: false };

function mountBar(props: Record<string, unknown> = {}): ReturnType<typeof mount> {
  return mount(DirectoryBar, {
    props: {
      files,
      index: 1,
      groups,
      progress: 0.5,
      keyframes,
      doneCount: 3,
      totalCount: 8,
      pendingCount: 2,
      confirm,
      ...props
    }
  });
}

describe('DirectoryBar（review 目录条变形）', () => {
  it('顶层行渲染「第 x / n 份 · 文件名」+ aria-current="page"', () => {
    const wrapper = mountBar();
    expect(wrapper.find('.db-files-count').text()).toContain('第 2 / 5 份');
    expect(wrapper.find('.db-file-name').text()).toBe('授信批复.pdf');
    expect(wrapper.find('.db-center').attributes('aria-current')).toBe('page');
    expect(wrapper.find('.db-center').attributes('aria-selected')).toBe('true');
  });

  it('◀▶ 边界禁用并触发 prev/next（含 aria-label）', async () => {
    const first = mountBar({ index: 0 });
    expect(first.find('.db-prev').attributes('disabled')).toBeDefined();
    expect(first.find('.db-next').attributes('disabled')).toBeUndefined();
    await first.find('.db-next').trigger('click');
    expect(first.emitted('next')).toHaveLength(1);

    const last = mountBar({ index: files.length - 1 });
    expect(last.find('.db-next').attributes('disabled')).toBeDefined();
    await last.find('.db-prev').trigger('click');
    expect(last.emitted('prev')).toHaveLength(1);
    expect(last.find('.db-prev').attributes('aria-label')).toBe('上一份');
    expect(last.find('.db-next').attributes('aria-label')).toBe('下一份');
  });

  it('进度条：role=progressbar + aria-valuenow 与 width 同步（progress 0..1 → %）', () => {
    const wrapper = mountBar({ progress: 0.5 });
    const bar = wrapper.find('.db-progress');
    expect(bar.attributes('role')).toBe('progressbar');
    expect(bar.attributes('aria-valuenow')).toBe('50');
    expect(bar.attributes('aria-valuemin')).toBe('0');
    expect(bar.attributes('aria-valuemax')).toBe('100');
    expect(wrapper.find('.db-progress-fill').attributes('style')).toContain('width: 50%');
  });

  it('章节关键帧：按 at 百分比定位 + click 携带 sectionId + active 高亮', async () => {
    const wrapper = mountBar({ activeKeyframe: 's2' });
    const markers = wrapper.findAll('.db-keyframe');
    expect(markers).toHaveLength(3);
    expect(markers[1].attributes('style')).toContain('left: 45%');
    expect(markers[1].classes()).toContain('is-active');
    await markers[2].trigger('click');
    const clicked = wrapper.emitted('keyframe-click') as unknown as Array<[string]>;
    expect(clicked?.[0]?.[0]).toBe('s3');
  });

  it('字段分组行：编号徽章 + 异常组红点 + count + 优先展开类，click 携带 groupKey', async () => {
    const wrapper = mountBar();
    const buttons = wrapper.findAll('.db-group');
    expect(buttons).toHaveLength(4);
    expect(buttons[0].find('.db-group-no').text()).toBe('①');
    expect(buttons[3].find('.db-group-no').text()).toBe('④');
    expect(buttons[3].classes()).toContain('is-risk');
    expect(buttons[3].classes()).toContain('is-priority');
    expect(buttons[3].find('.db-group-count').text()).toBe('3');
    expect(buttons[3].find('.db-group-dot').exists()).toBe(true);
    await buttons[3].trigger('click');
    const clicked = wrapper.emitted('group-click') as unknown as Array<[string]>;
    expect(clicked?.[0]?.[0]).toBe('__abnormal__');
  });

  it('完成度徽章：✓ 3/8 + ! 2 待确认（pendingCount 为 0 时不渲染红点徽章）', () => {
    const wrapper = mountBar({ pendingCount: 0 });
    expect(wrapper.find('.db-badge-done').text()).toContain('✓ 3/8');
    expect(wrapper.find('.db-badge-pending').exists()).toBe(false);
    const withPending = mountBar();
    expect(withPending.find('.db-badge-pending').text()).toContain('! 2 待确认');
  });

  it('确认按钮（顶部行动作区，无独立 footer）：按钮文本 + busy 禁用 + click 携带原生事件；confirm 缺省不渲染', async () => {
    const wrapper = mountBar();
    expect(wrapper.find('.db-footer').exists()).toBe(false); // 无底部栏（已收敛进顶部栏）
    const btn = wrapper.find('.db-confirm-btn');
    expect(btn.exists()).toBe(true);
    expect(btn.text()).toBe('确认审阅');
    await btn.trigger('click');
    const confirmed = wrapper.emitted('confirm') as unknown as Array<[MouseEvent]>;
    expect(confirmed?.[0]?.[0]).toBeInstanceOf(MouseEvent);

    const busy = mountBar({ confirm: { text: '确认中…', busy: true } });
    expect(busy.find('.db-confirm-btn').attributes('disabled')).toBeDefined();

    const none = mountBar({ confirm: null });
    expect(none.find('.db-confirm-btn').exists()).toBe(false);
  });

  it('撤回按钮（回退快照）：有暂存可用、无暂存禁用；click 触发 undo 事件', async () => {
    const withDraft = mountBar({ undo: { title: '撤回本次修改' } });
    const undoBtn = withDraft.find('.db-undo-btn');
    expect(undoBtn.exists()).toBe(true);
    expect(undoBtn.text()).toContain('撤回');
    await undoBtn.trigger('click');
    expect(withDraft.emitted('undo')).toBeTruthy();

    const noDraft = mountBar({ undo: { disabled: true, title: '暂无暂存草稿可撤回' } });
    expect(noDraft.find('.db-undo-btn').attributes('disabled')).toBeDefined();
  });

  it('关闭当前文件按钮（多文件时显示）→ close 携带 fileKey', async () => {
    const wrapper = mountBar();
    const close = wrapper.find('.db-close');
    expect(close.exists()).toBe(true);
    await close.trigger('click');
    const closed = wrapper.emitted('close') as unknown as Array<[string]>;
    expect(closed?.[0]?.[0]).toBe('授信批复.pdf');
    // 单文件时不渲染关闭按钮
    const single = mountBar({ files: [files[0]], index: 0 });
    expect(single.find('.db-close').exists()).toBe(false);
  });

  it('快照区 slot 可注入（SnapshotCapsule 由页面传入）', () => {
    const wrapper = mount(DirectoryBar, {
      props: { files, index: 0, confirm: null },
      slots: { snapshot: '<span class="snap-stub">审阅进度</span>' }
    });
    expect(wrapper.find('.db-snapshot .snap-stub').text()).toBe('审阅进度');
  });

  it('sticky/glass 类按 props 切换', () => {
    const wrapper = mountBar({ sticky: true, glass: false });
    expect(wrapper.find('.directory-bar').classes()).toContain('is-sticky');
    expect(wrapper.find('.directory-bar').classes()).not.toContain('is-glass');
  });

  it('包维度：顶层行渲染「第 x/n 包 · 包名 · n 份」，◀▶ 触发 package-prev/package-next 且边界禁用', async () => {
    const packages = [
      { key: 'bill-ledger', label: '历史票据台账', fileCount: 2 },
      { key: 'bill-image', label: '票据影像 / 电票文件', fileCount: 3 }
    ];
    const wrapper = mountBar({ packages, packageIndex: 0, files: [] });
    expect(wrapper.find('.db-files-count').text()).toContain('第 1 / 2 包');
    expect(wrapper.find('.db-file-name').text()).toBe('历史票据台账');
    expect(wrapper.find('.db-package-count').text()).toBe('2 份');
    // 包模式下顶层行按钮语义为包切换
    expect(wrapper.find('.db-prev').attributes('aria-label')).toBe('上一包');
    expect(wrapper.find('.db-next').attributes('aria-label')).toBe('下一包');
    expect(wrapper.find('.db-prev').attributes('disabled')).toBeDefined();
    expect(wrapper.find('.db-next').attributes('disabled')).toBeUndefined();
    // 包模式下不显示文件级关闭按钮（包内文件由下方文件页签管理）
    expect(wrapper.find('.db-close').exists()).toBe(false);
    await wrapper.find('.db-next').trigger('click');
    expect(wrapper.emitted('package-next')).toHaveLength(1);
    expect(wrapper.emitted('next')).toBeUndefined();

    const last = mountBar({ packages, packageIndex: 1 });
    expect(last.find('.db-next').attributes('disabled')).toBeDefined();
    expect(last.find('.db-file-name').text()).toBe('票据影像 / 电票文件');
    await last.find('.db-prev').trigger('click');
    expect(last.emitted('package-prev')).toHaveLength(1);
  });

  it('元数据胶囊：渲染文本 + click 携带事件 + active 高亮 + 缺省不渲染', async () => {
    const wrapper = mountBar({ metadata: { label: '元数据' } });
    const btn = wrapper.find('.db-metadata-btn');
    expect(btn.exists()).toBe(true);
    expect(btn.text()).toBe('元数据');
    expect(btn.classes()).not.toContain('is-active');
    await btn.trigger('click');
    expect(wrapper.emitted('metadata-click')).toHaveLength(1);

    const active = mountBar({ metadata: { label: '元数据' }, metadataActive: true });
    expect(active.find('.db-metadata-btn').classes()).toContain('is-active');
    expect(active.find('.db-metadata-btn').attributes('aria-pressed')).toBe('true');

    const none = mountBar();
    expect(none.find('.db-metadata-btn').exists()).toBe(false);
  });

  it('添加文件入口：渲染文本 + click 携带 add-file + 缺省不渲染', async () => {
    const wrapper = mountBar({ add: { label: '添加文件' } });
    const btn = wrapper.find('.db-add-btn');
    expect(btn.exists()).toBe(true);
    expect(btn.text()).toContain('添加文件');
    await btn.trigger('click');
    const added = wrapper.emitted('add-file') as unknown[];
    expect(added).toHaveLength(1);

    const none = mountBar();
    expect(none.find('.db-add-btn').exists()).toBe(false);
  });

  it('完成度徽章：totalCount 为 0（页面不再上传统计）时不再渲染空徽章；快照 slot 缺省不渲染空占位', () => {
    const plain = mountBar({ doneCount: 0, totalCount: 0, pendingCount: 0 });
    expect(plain.find('.db-badge-done').exists()).toBe(false);
    expect(plain.find('.db-badge-pending').exists()).toBe(false);
    expect(plain.find('.db-snapshot').exists()).toBe(false);
  });
});
