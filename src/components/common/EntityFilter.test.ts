// EntityFilter 质量门禁回归（任务 3）：
// 覆盖真正 v-model（update:modelValue）、外部 props 同步、defaultSelectAll 初始行为。
import { describe, expect, it } from 'vitest';
import { mount } from '@vue/test-utils';
import EntityFilter from './EntityFilter.vue';

const entities = [
  { id: 'a', name: '主体A' },
  { id: 'b', name: '主体B' },
  { id: 'c', name: '主体C' }
];

function mountFilter(props: Record<string, unknown> = {}) {
  return mount(EntityFilter, {
    props: { entities, ...props }
  });
}

/** 打开面板后返回当前勾选的选项 label 数。 */
async function checkedCount(wrapper: ReturnType<typeof mount>) {
  await wrapper.find('.ef-trigger').trigger('click');
  return wrapper
    .findAll('.ef-option input')
    .filter(input => (input.element as HTMLInputElement).checked).length;
}

describe('EntityFilter · v-model 契约与默认行为（任务 3）', () => {
  it('defaultSelectAll=true（默认）且外部未给值时，初始勾选全部主体', async () => {
    const wrapper = mountFilter();
    expect(await checkedCount(wrapper)).toBe(3);
    wrapper.unmount();
  });

  it('defaultSelectAll=false 且外部未给值时，初始为空（不默认全选）', async () => {
    const wrapper = mountFilter({ defaultSelectAll: false });
    expect(await checkedCount(wrapper)).toBe(0);
    wrapper.unmount();
  });

  it('确定后同时 emit update:modelValue（真正 v-model）与 change（兼容旧接入）', async () => {
    const wrapper = mountFilter();
    await wrapper.find('.ef-trigger').trigger('click');
    // 取消主体A → 暂存为 [b, c]
    await wrapper.findAll('.ef-option')[0].trigger('click');
    await wrapper.find('.ef-pop-foot .primary-btn').trigger('click');

    const updates = wrapper.emitted('update:modelValue');
    const changes = wrapper.emitted('change');
    expect(updates).toHaveLength(1);
    expect(changes).toHaveLength(1);
    expect(updates![0][0]).toEqual(['b', 'c']);
    expect(changes![0][0]).toEqual(['b', 'c']);
    wrapper.unmount();
  });

  it('外部 props.modelValue 变化同步到面板暂存（打开时即反映最新外部值）', async () => {
    const wrapper = mountFilter({ modelValue: ['a'] });
    await wrapper.setProps({ modelValue: ['a', 'b'] });
    expect(await checkedCount(wrapper)).toBe(2);
    wrapper.unmount();
  });
});
