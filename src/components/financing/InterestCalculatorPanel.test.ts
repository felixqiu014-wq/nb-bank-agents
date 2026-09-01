// InterestCalculatorPanel 顶部栏受控回归：四种计息口径由 basisDays/headRule props 驱动。
import { nextTick } from 'vue';
import { describe, expect, it } from 'vitest';
import { mount } from '@vue/test-utils';
import InterestCalculatorPanel from './InterestCalculatorPanel.vue';

describe('InterestCalculatorPanel 顶部栏受控状态', () => {
  it('默认展示四组合对比，切换 props 后更新当前口径', async () => {
    const wrapper = mount(InterestCalculatorPanel, {
      props: { basisDays: '360', headRule: 'exclude-end' }
    });
    await nextTick();
    expect(wrapper.findAll('.cmc-item')).toHaveLength(4);
    expect(wrapper.find('.cmc-item.is-active .cmc-label').text()).toContain('360 天 · 算头不算尾');

    await wrapper.setProps({ basisDays: '365', headRule: 'exclude-end' });
    await nextTick();
    expect(wrapper.find('.cmc-item.is-active .cmc-label').text()).toContain('365 天 · 算头不算尾');
    expect(wrapper.find('.calc-modes').exists()).toBe(false);
    wrapper.unmount();
  });
});
