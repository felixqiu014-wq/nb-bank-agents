import { describe, expect, it } from 'vitest';
import { mount } from '@vue/test-utils';
import DataStateNotice from './DataStateNotice.vue';

describe('DataStateNotice', () => {
  it('空数据时明确要求上传，不显示演示数据入口', () => {
    const wrapper = mount(DataStateNotice, {
      props: { source: 'empty', target: 'financing' },
      global: { stubs: { RouterLink: { template: '<a><slot /></a>' } } }
    });

    expect(wrapper.text()).toContain('暂无可用业务数据');
    expect(wrapper.text()).toContain('请先完成资料上传与审阅');
    expect(wrapper.text()).not.toContain('演示');
  });

  it('业务数据（uploaded）时不再渲染重复 banner：数据来源提示由 SnapshotCapsule 统一表达（R4 去重）', () => {
    const wrapper = mount(DataStateNotice, {
      props: { source: 'uploaded', target: 'financing' },
      global: { stubs: { RouterLink: { template: '<a><slot /></a>' } } }
    });

    // 空态上传入口不出现
    expect(wrapper.find('.data-state-action').exists()).toBe(false);
    // 与 SnapshotCapsule 重复的「业务数据/已确认上传数据」banner 不再渲染
    expect(wrapper.text()).not.toContain('业务数据');
    expect(wrapper.text()).not.toContain('已确认上传数据');
    expect(wrapper.text()).toBe('');
  });

  it('只读模式（任务链路进入）：隐藏上传入口，仅保留空态说明', () => {
    const wrapper = mount(DataStateNotice, {
      props: { source: 'empty', target: 'financing', readonly: true },
      global: { stubs: { RouterLink: { template: '<a><slot /></a>' } } }
    });

    expect(wrapper.text()).toContain('暂无可用业务数据');
    expect(wrapper.find('.data-state-action').exists()).toBe(false);
    expect(wrapper.text()).not.toContain('上传资料');
  });
});
