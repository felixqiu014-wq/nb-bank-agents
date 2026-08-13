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

  it('业务数据时显示已确认上传来源', () => {
    const wrapper = mount(DataStateNotice, {
      props: { source: 'uploaded', target: 'financing' },
      global: { stubs: { RouterLink: { template: '<a><slot /></a>' } } }
    });

    expect(wrapper.text()).toContain('业务数据');
    expect(wrapper.text()).toContain('已确认上传数据');
  });
});
