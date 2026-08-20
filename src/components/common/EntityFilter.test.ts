import { mount } from '@vue/test-utils';
import { nextTick } from 'vue';
import { describe, expect, it } from 'vitest';
import EntityFilter from './EntityFilter.vue';

const entities = [
  { id: 'a', name: '甲公司' },
  { id: 'b', name: '乙公司' }
];

describe('EntityFilter', () => {
  it('点击组件外部关闭弹层，点击组件内部保持打开', async () => {
    const wrapper = mount(EntityFilter, { props: { entities } });

    await wrapper.get('.ef-trigger').trigger('click');
    expect(wrapper.find('.ef-pop').exists()).toBe(true);

    await wrapper.get('.ef-option').trigger('pointerdown');
    expect(wrapper.find('.ef-pop').exists()).toBe(true);

    document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    await nextTick();
    expect(wrapper.find('.ef-pop').exists()).toBe(false);

    wrapper.unmount();
  });
});
