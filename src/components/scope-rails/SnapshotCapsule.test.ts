// SnapshotCapsule 快照区三态组件测试：四态信号、版本列表浮层、恢复浮层、Esc 关闭、saved 3s 淡出。
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mount, type VueWrapper } from '@vue/test-utils';
import { nextTick } from 'vue';
import SnapshotCapsule, { type SnapshotStatus, type SnapshotVersion } from './SnapshotCapsule.vue';

const versions: SnapshotVersion[] = [
  { id: 'base-financing-2026-02', label: '确认数据底表', at: '03-12 10:32', type: 'base', current: true },
  { id: 'revision-abc-123', label: '人工编辑覆盖', at: '03-12 11:00', type: 'override' },
  { id: 'local-cache', label: '本地配置缓存', at: '03-11 09:00', type: 'local' }
];

function mountCapsule(props: Record<string, unknown> = {}): VueWrapper {
  return mount(SnapshotCapsule, { props });
}

describe('SnapshotCapsule 快照区三态', () => {
  let mounted: VueWrapper[] = [];

  beforeEach(() => {
    vi.useRealTimers();
    mounted = [];
  });

  afterEach(() => {
    // 卸载全部实例：避免 document keydown 监听器跨用例泄漏
    mounted.forEach(wrapper => wrapper.unmount());
    mounted = [];
    vi.useRealTimers();
  });

  function mountTracked(props: Record<string, unknown> = {}): VueWrapper {
    const wrapper = mountCapsule(props);
    mounted.push(wrapper);
    return wrapper;
  }

  it('a11y：胶囊 role=status + aria-live=polite', () => {
    const wrapper = mountTracked({ status: 'dirty', text: '未保存修改' });
    const capsule = wrapper.get('.snap-capsule');
    expect(capsule.attributes('role')).toBe('status');
    expect(capsule.attributes('aria-live')).toBe('polite');
  });

  it('dirty 态：--down 视觉类 + 文本', () => {
    const wrapper = mountTracked({ status: 'dirty', text: '未保存修改' });
    const capsule = wrapper.get('.snap-capsule');
    expect(capsule.classes()).toContain('is-dirty');
    expect(wrapper.text()).toContain('未保存修改');
  });

  it('saved 态：--up 视觉类', () => {
    const wrapper = mountTracked({ status: 'saved', text: '已保存' });
    expect(wrapper.get('.snap-capsule').classes()).toContain('is-saved');
  });

  it('info 态：来源 + detail 次行（等宽时间戳）', () => {
    const wrapper = mountTracked({ status: 'info', text: '台账看板 · 业务数据', detail: '03-12 10:32 更新' });
    const capsule = wrapper.get('.snap-capsule');
    expect(capsule.classes()).toContain('is-info');
    expect(wrapper.text()).toContain('台账看板 · 业务数据');
    expect(wrapper.text()).toContain('03-12 10:32 更新');
  });

  it('computing 态：进度条 + aria-valuenow', () => {
    const wrapper = mountTracked({ status: 'computing', text: 'AI 提取中', percent: 42 });
    const capsule = wrapper.get('.snap-capsule');
    expect(capsule.classes()).toContain('is-computing');
    const bar = wrapper.get('[role="progressbar"]');
    expect(bar.attributes('aria-valuenow')).toBe('42');
    expect(bar.attributes('aria-valuemin')).toBe('0');
    expect(bar.attributes('aria-valuemax')).toBe('100');
  });

  it('版本列表：快照态可点击展开，类型 chip + 时间 + ✓ 当前 + 回滚事件', async () => {
    const wrapper = mountTracked({ status: 'info', text: '台账看板 · 业务数据', versions });
    const capsule = wrapper.get('.snap-capsule');
    expect(capsule.classes()).toContain('is-clickable');
    expect(wrapper.find('.snap-pop').exists()).toBe(false);

    await capsule.trigger('click');
    expect(wrapper.find('.snap-pop').exists()).toBe(true);

    const items = wrapper.findAll('.snap-version');
    expect(items).toHaveLength(3);
    expect(items[0].text()).toContain('底表版');
    expect(items[0].text()).toContain('确认数据底表');
    expect(items[0].text()).toContain('✓ 当前');
    expect(items[1].text()).toContain('人工覆盖版');
    expect(items[2].text()).toContain('本地配置版');

    // 当前版本无回滚按钮，非当前版本可回滚并 emit revert
    expect(items[0].find('.snap-v-revert').exists()).toBe(false);
    await items[1].get('.snap-v-revert').trigger('click');
    expect(wrapper.emitted('revert')).toEqual([['revision-abc-123']]);
    expect(wrapper.find('.snap-pop').exists()).toBe(false); // 回滚后浮层关闭
  });

  it('版本列表：dirty/computing 态不可点击展开', async () => {
    const dirty = mountTracked({ status: 'dirty', text: '未保存修改', versions });
    expect(dirty.get('.snap-capsule').classes()).not.toContain('is-clickable');
    await dirty.get('.snap-capsule').trigger('click');
    expect(dirty.find('.snap-pop').exists()).toBe(false);

    const computing = mountTracked({ status: 'computing', text: 'AI 提取中', percent: 10, versions });
    expect(computing.get('.snap-capsule').classes()).not.toContain('is-clickable');
  });

  it('版本列表 Esc 关闭', async () => {
    const wrapper = mountTracked({ status: 'info', text: 'x', versions });
    await wrapper.get('.snap-capsule').trigger('click');
    expect(wrapper.find('.snap-pop').exists()).toBe(true);
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    await nextTick();
    expect(wrapper.find('.snap-pop').exists()).toBe(false);
  });

  it('有暂存草稿：不弹窗，胶囊显示「有暂存草稿」标记（恢复/放弃由顶部栏撤回按钮处理）', async () => {
    const wrapper = mountTracked({ status: 'info', text: '台账看板 · 业务数据', restoreVisible: true });
    // 无恢复浮层弹窗（不再打扰）
    expect(wrapper.find('.snap-restore').exists()).toBe(false);
    // 胶囊常驻 + 草稿标记
    expect(wrapper.find('.snap-capsule').exists()).toBe(true);
    expect(wrapper.find('.snap-capsule.is-has-draft').exists()).toBe(true);
    expect(wrapper.find('.snap-draft-tag').text()).toContain('有暂存草稿');
    // 胶囊不因草稿而点击弹出版本列表（非 saved/info + versions 场景）
    await wrapper.get('.snap-capsule').trigger('click');
    expect(wrapper.find('.snap-pop').exists()).toBe(false);
  });

  it('无暂存时胶囊无草稿标记', () => {
    const wrapper = mountTracked({ status: 'saved', text: '✓ 已保存', restoreVisible: false });
    expect(wrapper.find('.snap-capsule.is-has-draft').exists()).toBe(false);
    expect(wrapper.find('.snap-draft-tag').exists()).toBe(false);
  });

  it('dirty→saved 停留 3s 后淡出（.3s 过渡）', async () => {
    vi.useFakeTimers();
    const wrapper = mountTracked({ status: 'dirty', text: '未保存修改' });
    await wrapper.setProps({ status: 'saved', text: '已保存' });
    await nextTick();
    expect(wrapper.get('.snap-capsule').classes()).not.toContain('is-faded');

    vi.advanceTimersByTime(2999);
    await nextTick();
    expect(wrapper.get('.snap-capsule').classes()).not.toContain('is-faded');

    vi.advanceTimersByTime(1);
    await nextTick();
    expect(wrapper.get('.snap-capsule').classes()).toContain('is-faded');
  });

  it('dirty 继续编辑时取消淡出', async () => {
    vi.useFakeTimers();
    const wrapper = mountTracked({ status: 'dirty', text: '未保存修改' });
    await wrapper.setProps({ status: 'saved', text: '已保存' });
    await nextTick();
    vi.advanceTimersByTime(3000);
    await nextTick();
    expect(wrapper.get('.snap-capsule').classes()).toContain('is-faded');

    await wrapper.setProps({ status: 'dirty', text: '未保存修改' });
    await nextTick();
    expect(wrapper.get('.snap-capsule').classes()).not.toContain('is-faded');
  });

  it('busy 时胶囊禁用', () => {
    const wrapper = mountTracked({ status: 'info', text: 'x', busy: true });
    expect(wrapper.get('.snap-capsule').attributes('disabled')).toBeDefined();
  });

  it('版本列表状态参数四态类型契约完整', () => {
    const statuses: SnapshotStatus[] = ['dirty', 'saved', 'computing', 'info'];
    statuses.forEach(status => {
      const wrapper = mountTracked({ status, text: 't' });
      expect(wrapper.get('.snap-capsule').classes()).toContain(`is-${status}`);
      wrapper.unmount();
    });
  });
});
