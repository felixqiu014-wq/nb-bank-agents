// AgentBackButton 返回链路：任务链路（mode=readonly）进入 → 返回「我的任务」；
// 其余入口 → 返回「我的 Agent」（首页）；显式传入 to 时以调用方为准。
import { describe, expect, it } from 'vitest';
import { mount } from '@vue/test-utils';
import { routeLocationKey, type RouteLocationRaw } from 'vue-router';
import AgentBackButton from './AgentBackButton.vue';

const RouterLinkStub = {
  props: ['to'],
  template: '<a class="router-link-stub" :data-to="JSON.stringify(to)"><slot /></a>'
};

function mountButton(options: { readonlyMode?: boolean; label?: string; to?: RouteLocationRaw }) {
  return mount(AgentBackButton, {
    props: { label: options.label, to: options.to },
    global: {
      provide: options.readonlyMode
        ? { [routeLocationKey as symbol]: { query: { mode: 'readonly' } } }
        : {},
      stubs: { RouterLink: RouterLinkStub }
    }
  });
}

describe('AgentBackButton · 返回链路区分', () => {
  it('任务链路（只读）进入：返回「我的任务」', () => {
    const wrapper = mountButton({ readonlyMode: true, label: '返回 Agent 列表' });

    const link = wrapper.find('.router-link-stub');
    expect(JSON.parse(link.attributes('data-to') || '')).toBe('/tasks');
    expect(wrapper.text()).toContain('返回我的任务');
  });

  it('我的 Agent 进入（无只读标记）：返回首页', () => {
    const wrapper = mountButton({ label: '返回 Agent 列表' });

    const link = wrapper.find('.router-link-stub');
    expect(JSON.parse(link.attributes('data-to') || '')).toBe('/');
    expect(wrapper.text()).toContain('返回 Agent 列表');
  });

  it('显式传入 to 时以调用方为准（如上传审阅页返回 Agent 页）', () => {
    const wrapper = mountButton({ readonlyMode: true, to: { name: 'financing' } });

    const link = wrapper.find('.router-link-stub');
    expect(JSON.parse(link.attributes('data-to') || '')).toEqual({ name: 'financing' });
  });
});
