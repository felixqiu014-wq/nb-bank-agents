import { describe, expect, it } from 'vitest';
import { mount } from '@vue/test-utils';
import GlossTooltip from './GlossTooltip.vue';

describe('GlossTooltip（规格 §1.3）', () => {
  it('用法 A：包文本渲染虚线底术语与气泡', () => {
    const wrapper = mount(GlossTooltip, {
      props: { term: 'LPR' },
      slots: { default: 'LPR' }
    });

    const tip = wrapper.find('.gloss-term');
    expect(tip.exists()).toBe(true);
    expect(tip.classes()).toContain('is-text');
    expect(tip.text()).toContain('LPR');

    const bubble = wrapper.find('[role="tooltip"]');
    expect(bubble.exists()).toBe(true);
    expect(bubble.text()).toContain('贷款市场报价利率');
    // aria-describedby 指向 role=tooltip 容器（a11y）
    expect(tip.attributes('aria-describedby')).toBe(bubble.attributes('id'));
    // 键盘可达（focus-visible 触发）
    expect(tip.attributes('tabindex')).toBe('0');
  });

  it('用法 B：icon 变体渲染 ⓘ 圆并驱动词典内容', () => {
    const wrapper = mount(GlossTooltip, {
      props: { term: '敞口', variant: 'icon' }
    });

    const tip = wrapper.find('.gloss-term');
    expect(tip.classes()).toContain('is-icon');
    expect(wrapper.find('.gloss-ico').text()).toBe('ⓘ');
    expect(wrapper.find('[role="tooltip"]').text()).toContain('风险暴露');
  });

  it('词典未收录的术语不渲染气泡（保持纯文本）', () => {
    const wrapper = mount(GlossTooltip, {
      props: { term: '完全不在词典' },
      slots: { default: '完全不在词典' }
    });

    expect(wrapper.find('.gloss-term').exists()).toBe(true);
    expect(wrapper.find('[role="tooltip"]').exists()).toBe(false);
    expect(wrapper.find('.gloss-term').attributes('tabindex')).toBeUndefined();
  });

  it('气泡为 role=tooltip 且 pointer-events 关闭（不拦截交互）', () => {
    const wrapper = mount(GlossTooltip, { props: { term: '贴现' } });
    const bubble = wrapper.find('[role="tooltip"]');
    expect(bubble.attributes('role')).toBe('tooltip');
    // 样式由全局 CSS 提供；这里验证类契约存在
    expect(bubble.classes()).toContain('gloss-bubble');
  });
});
