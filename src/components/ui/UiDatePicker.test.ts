import { mount } from '@vue/test-utils';
import { describe, expect, it } from 'vitest';
import UiDatePicker from './UiDatePicker.vue';

describe('UiDatePicker', () => {
  it('打开主题日期面板并选择日期后更新值', async () => {
    const wrapper = mount(UiDatePicker, {
      props: { modelValue: '2026-08-17', label: '起始日期' },
      attachTo: document.body
    });

    await wrapper.get('button[aria-haspopup="dialog"]').trigger('click');
    expect(document.querySelector('.ui-date-popover')).not.toBeNull();
    expect(document.querySelector('.ui-date-day.is-selected')?.textContent).toBe('17');

    await document.querySelector<HTMLButtonElement>('[aria-label="2026-08-18"]')?.click();
    expect(wrapper.emitted('update:modelValue')?.[0]).toEqual(['2026-08-18']);
    expect(document.querySelector('.ui-date-popover')).toBeNull();

    wrapper.unmount();
  });
});
