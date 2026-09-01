// useAutoStash 自动暂存/恢复协议测试：debounce 落盘、版本对比、beforeunload、放弃清空。
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mount } from '@vue/test-utils';
import { defineComponent, nextTick } from 'vue';
import { useAutoStash, type AutoStashController, type AutoStashOptions } from './useAutoStash';

const KEY = 'bon_financing_draft_v3_test';

/** 挂载 harness 以触发 composable 内的 onMounted（注册 beforeunload 监听）。 */
function mountStash(options: AutoStashOptions): { controller: AutoStashController; unmount: () => void } {
  const Harness = defineComponent({
    setup() {
      const controller = useAutoStash(options);
      return { controller };
    },
    template: '<div />'
  });
  const wrapper = mount(Harness);
  return {
    controller: (wrapper.vm as unknown as { controller: AutoStashController }).controller,
    unmount: () => wrapper.unmount()
  };
}

describe('useAutoStash 自动暂存/恢复协议', () => {
  let mounted: Array<{ unmount: () => void }> = [];

  beforeEach(() => {
    localStorage.clear();
    vi.useRealTimers();
    mounted = [];
  });

  afterEach(() => {
    // 先卸载全部 harness：避免 beforeunload 监听器跨用例泄漏写入 localStorage
    mounted.forEach(item => item.unmount());
    mounted = [];
    vi.useRealTimers();
  });

  function track(options: AutoStashOptions): AutoStashController {
    const item = mountStash(options);
    mounted.push(item);
    return item.controller;
  }

  it('dirty 置位后按 debounce 自动暂存并复位', async () => {
    vi.useFakeTimers();
    const controller = track({ key: KEY, source: () => 'payload-v1', debounce: 50 });
    expect(controller.dirty.value).toBe(false);
    expect(localStorage.getItem(KEY)).toBeNull();

    controller.dirty.value = true;
    expect(localStorage.getItem(KEY)).toBeNull(); // debounce 内不落盘
    await nextTick(); // watch 注册 debounce 定时器
    vi.advanceTimersByTime(50);
    await nextTick(); // stash 后 dirty 复位生效

    const record = JSON.parse(localStorage.getItem(KEY) || '{}');
    expect(record.payload).toBe('payload-v1');
    expect(controller.dirty.value).toBe(false);
    expect(controller.stashedVersion.value).toBe(record.v);
  });

  it('stash 立即落盘并复位 dirty；discard 清空暂存', () => {
    const controller = track({ key: KEY, source: () => 'x' });
    controller.dirty.value = true;
    controller.stash();
    expect(controller.dirty.value).toBe(false);
    expect(controller.hasStash()).toBe(true);

    controller.discard();
    expect(localStorage.getItem(KEY)).toBeNull();
    expect(controller.hasStash()).toBe(false);
    expect(controller.stashedVersion.value).toBeNull();
  });

  it('刷新后 stashedVersion 与当前版本对比可判断是否需要恢复', () => {
    // 编辑 → 暂存（记录版本 = 编辑后内容指纹）
    const edited = track({ key: KEY, source: () => 'edited-payload' });
    edited.dirty.value = true;
    edited.stash();

    // 模拟刷新：新实例读同一暂存；若当前内容已还原为原版 → 版本不一致，应提示恢复
    const fresh = track({ key: KEY, source: () => 'original-payload' });
    expect(fresh.stashedVersion.value).toBeTruthy();
    expect(fresh.stashedVersion.value).not.toBe(fresh.currentVersion());

    // 若刷新后内容与暂存一致（已保存过）→ 版本一致，不提示恢复
    const unchanged = track({ key: KEY, source: () => 'edited-payload' });
    expect(unchanged.stashedVersion.value).toBe(unchanged.currentVersion());
  });

  it('restore 返回暂存记录供页面回填', () => {
    const controller = track({ key: KEY, source: () => JSON.stringify({ a: 1 }) });
    controller.dirty.value = true;
    controller.stash();
    const record = controller.restore();
    expect(record).not.toBeNull();
    expect(record?.payload).toBe(JSON.stringify({ a: 1 }));
    expect(record?.at).toBeTruthy();
    expect(record?.v).toBeTruthy();
  });

  it('beforeunload 时 dirty 同步暂存并提示（防止刷新丢失编辑）', () => {
    const controller = track({ key: KEY, source: () => 'payload' });
    controller.dirty.value = true;
    const event = new Event('beforeunload');
    window.dispatchEvent(event);
    expect(localStorage.getItem(KEY)).toBeTruthy();
  });

  it('未 dirty 时 beforeunload 不产生暂存', () => {
    track({ key: KEY, source: () => 'payload' });
    window.dispatchEvent(new Event('beforeunload'));
    expect(localStorage.getItem(KEY)).toBeNull();
  });

  it('组件卸载时未暂存的编辑同步落盘，保留恢复能力', () => {
    const item = mountStash({ key: KEY, source: () => 'payload' });
    item.controller.dirty.value = true;
    item.unmount();
    expect(localStorage.getItem(KEY)).toBeTruthy();
  });

  it('source 抛错时暂存失败但不清空 dirty，且不抛到上层', () => {
    const controller = track({ key: KEY, source: () => { throw new Error('serialize fail'); } });
    controller.dirty.value = true;
    expect(() => controller.stash()).not.toThrow();
    expect(localStorage.getItem(KEY)).toBeNull();
    expect(controller.dirty.value).toBe(true);
  });
});
