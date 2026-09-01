import { describe, expect, it, vi } from 'vitest';
import { mount } from '@vue/test-utils';
import { nextTick } from 'vue';
import ScopeRails from './ScopeRails.vue';
import type { ActiveMap, RailsChangePayload, RailsLevel } from './types';

// jsdom 无原生 scrollIntoView，打桩
Element.prototype.scrollIntoView = vi.fn();

const levels: RailsLevel[] = [
  {
    key: 'section',
    mode: 'segment',
    defaultItem: 'basic',
    anchors: ['sect-basic', 'sect-prompt', 'sect-kb'],
    items: [
      { key: 'basic', label: '01 基本资料' },
      { key: 'prompt', label: '02 Prompt 管理' },
      { key: 'kb', label: '03 知识库' }
    ]
  },
  {
    key: 'kb-tab',
    mode: 'segment',
    defaultItem: 'business',
    items: [
      { key: 'business', label: '业务知识' },
      { key: 'rule', label: '规则知识' },
      { key: 'mapping', label: '映射知识' }
    ]
  }
];

function mountRails(props: Record<string, unknown> = {}): ReturnType<typeof mount> {
  return mount(ScopeRails, {
    props: { levels, active: { section: 'basic', 'kb-tab': 'business' }, ...props }
  });
}

describe('ScopeRails（层级轨道公共组件）', () => {
  it('segment 层渲染 pill 滑动胶囊，pill 宽度按 items 数泛化（N 非硬编码）', () => {
    const wrapper = mountRails();
    const segs = wrapper.findAll('.sr-seg');
    expect(segs).toHaveLength(2);
    expect(segs[0].attributes('style')).toContain('--sr-n: 3');
    const pill = segs[0].find('.sr-seg-pill');
    expect(pill.exists()).toBe(true);
    expect(pill.attributes('style')).toContain('translateX(0%)');
  });

  it('a11y：role=tablist/tab + aria-selected + aria-controls（锚点 id）', () => {
    const wrapper = mountRails();
    const segs = wrapper.findAll('.sr-seg');
    expect(segs[0].attributes('role')).toBe('tablist');
    const tabs = segs[0].findAll('button[role="tab"]');
    expect(tabs).toHaveLength(3);
    expect(tabs[0].attributes('aria-selected')).toBe('true');
    expect(tabs[1].attributes('aria-selected')).toBe('false');
    expect(tabs[0].attributes('aria-controls')).toBe('sect-basic');
    expect(tabs[2].attributes('aria-controls')).toBe('sect-kb');
  });

  it('点击 segment 项 → update:active + change（含完整 activeMap）', async () => {
    const wrapper = mountRails();
    const ruleTab = wrapper.findAll('.sr-seg')[1].findAll('button')[1];
    await ruleTab.trigger('click');
    const updates = wrapper.emitted('update:active') as unknown as Array<[ActiveMap]>;
    expect(updates?.at(-1)?.[0]).toMatchObject({ section: 'basic', 'kb-tab': 'rule' });
    const changes = wrapper.emitted('change') as unknown as Array<[RailsChangePayload]>;
    expect(changes?.at(-1)?.[0]).toMatchObject({ levelKey: 'kb-tab', itemKey: 'rule' });
    expect(changes?.at(-1)?.[0].activeMap).toMatchObject({ 'kb-tab': 'rule' });
  });

  it('禁用项不可点击，不触发任何事件', async () => {
    const disabledLevels: RailsLevel[] = [
      { key: 'a', mode: 'segment', items: [{ key: 'x', label: 'X', disabled: true }, { key: 'y', label: 'Y' }] }
    ];
    const wrapper = mount(ScopeRails, { props: { levels: disabledLevels, active: { a: 'y' } } });
    const x = wrapper.find('button[disabled]');
    expect(x.exists()).toBe(true);
    await x.trigger('click');
    expect(wrapper.emitted('update:active')).toBeUndefined();
    expect(wrapper.emitted('change')).toBeUndefined();
  });

  it('param 层 chips 多选 toggle：返回数组，点击已选项取消', async () => {
    const chipsLevels: RailsLevel[] = [
      { key: 'param', mode: 'chips', param: true, items: [{ key: 'a', label: 'A' }, { key: 'b', label: 'B' }] }
    ];
    const wrapper = mount(ScopeRails, { props: { levels: chipsLevels, active: { param: ['a'] } } });
    const chips = wrapper.findAll('.sr-chip');
    expect(chips[0].attributes('aria-pressed')).toBe('true');
    await chips[1].trigger('click');
    expect(wrapper.emitted('update:active')?.at(-1)?.[0]).toEqual({ param: ['a', 'b'] });
    // 受控组件：父级 v-model 回写后才继续
    await wrapper.setProps({ active: { param: ['a', 'b'] } });
    await chips[0].trigger('click');
    expect(wrapper.emitted('update:active')?.at(-1)?.[0]).toEqual({ param: ['b'] });
  });

  it('父层切换 → 声明 parent 的子层自动复位 defaultItem（随 @change 一并下发）', async () => {
    const parentLevels: RailsLevel[] = [
      {
        key: 'parent',
        mode: 'segment',
        defaultItem: 'p1',
        items: [{ key: 'p1', label: 'P1' }, { key: 'p2', label: 'P2' }]
      },
      {
        key: 'module',
        mode: 'segment',
        parent: { levelKey: 'parent', itemKey: 'p2' },
        defaultItem: 'm1',
        items: [{ key: 'm1', label: 'M1' }, { key: 'm2', label: 'M2' }]
      }
    ];
    const wrapper = mount(ScopeRails, { props: { levels: parentLevels, active: { parent: 'p1', module: 'm2' } } });
    await wrapper.findAll('.sr-seg')[0].findAll('button')[1].trigger('click'); // 切到 P2
    expect(wrapper.emitted('update:active')?.at(-1)?.[0]).toEqual({ parent: 'p2', module: 'm1' });
  });

  it('声明 parent 的子层：父层未选中对应项时整层不渲染（层级修正）', async () => {
    const parentLevels: RailsLevel[] = [
      {
        key: 'parent',
        mode: 'segment',
        defaultItem: 'p1',
        items: [{ key: 'p1', label: 'P1' }, { key: 'p2', label: 'P2' }]
      },
      {
        key: 'module',
        mode: 'segment',
        parent: { levelKey: 'parent', itemKey: 'p2' },
        defaultItem: 'm1',
        items: [{ key: 'm1', label: 'M1' }, { key: 'm2', label: 'M2' }]
      }
    ];
    // 父层选中 p1 → 子层 module 不渲染（只有 1 条轨道）
    const hidden = mount(ScopeRails, { props: { levels: parentLevels, active: { parent: 'p1', module: 'm2' } } });
    expect(hidden.findAll('.sr-seg')).toHaveLength(1);
    // 受控组件：点击后外部需回写 active（update:active），回写后子层 module 渲染（2 条轨道）
    await hidden.findAll('.sr-seg')[0].findAll('button')[1].trigger('click');
    await hidden.setProps({ active: { parent: 'p2', module: 'm1' } });
    await nextTick();
    expect(hidden.findAll('.sr-seg')).toHaveLength(2);
    expect(hidden.findAll('.sr-seg')[1].findAll('button')).toHaveLength(2);
  });

  it('含 children 的父层项点击 → 额外触发 drill 下钻事件', async () => {
    const drillLevels: RailsLevel[] = [
      {
        key: 'a',
        mode: 'segment',
        items: [{ key: 'x', label: 'X', children: [{ key: 'x1', label: 'X1' }] }, { key: 'y', label: 'Y' }]
      }
    ];
    const wrapper = mount(ScopeRails, { props: { levels: drillLevels, active: { a: 'y' } } });
    await wrapper.find('button[role="tab"]').trigger('click');
    const drill = wrapper.emitted('drill');
    expect(drill?.[0]?.[0]).toMatchObject({ key: 'x', label: 'X' });
  });

  it('点击带锚点的 segment 项 → scrollIntoView 平滑滚动', async () => {
    document.body.innerHTML =
      '<div id="sect-basic"></div><div id="sect-prompt"></div><div id="sect-kb"></div>';
    const spy = vi.spyOn(Element.prototype, 'scrollIntoView');
    const wrapper = mountRails();
    await wrapper.findAll('.sr-seg')[0].findAll('button')[1].trigger('click'); // 02 Prompt 管理
    expect(spy).toHaveBeenCalledWith({ behavior: 'smooth', block: 'start' });
    spy.mockRestore();
  });

  it('点击锚点项平滑滚动期间 scrollspy 不覆盖 active（竞态第二层：命中抑制）', async () => {
    // 锚点 DOM：getBoundingClientRect().top 可控（jsdom 无布局，默认全 0）
    const rects: Record<string, number> = { 'sect-basic': 800, 'sect-prompt': 900, 'sect-kb': 1000 };
    vi.spyOn(document, 'getElementById').mockImplementation(id => {
      const key = String(id);
      if (!(key in rects)) return null;
      return {
        getBoundingClientRect: () => ({ top: rects[key] }),
        scrollIntoView: vi.fn(),
        style: {}
      } as unknown as HTMLElement;
    });

    const wrapper = mountRails({ scrollspy: true });
    // 首帧 measure：全部锚点未进入命中区（> offset 120）→ 无 scrollspy 高亮
    await new Promise(resolve => setTimeout(resolve, 30));
    expect(wrapper.emitted('update:active')).toBeUndefined();

    // 点击「02 Prompt 管理」→ 点击选择 emit；父级回写后 activeMap.section = prompt
    await wrapper.findAll('.sr-seg')[0].findAll('button')[1].trigger('click');
    expect(wrapper.emitted('update:active')).toHaveLength(1);
    await wrapper.setProps({ active: { section: 'prompt', 'kb-tab': 'business' } });

    // 滚动途中（点击目标滚动经过旧锚点）：overview(basic) top 落入命中区 (0,120] →
    // scrollspy 命中 basic 但被抑制 → 不覆盖点击选择
    rects['sect-basic'] = 60;
    window.dispatchEvent(new Event('scroll'));
    await new Promise(resolve => setTimeout(resolve, 30));
    expect(wrapper.emitted('update:active')).toHaveLength(1);

    // 滚动结束（scrollend）→ 抑制解除 → 手动滚动时 scrollspy 恢复高亮（命中 basic）
    window.dispatchEvent(new Event('scrollend'));
    window.dispatchEvent(new Event('scroll'));
    await new Promise(resolve => setTimeout(resolve, 30));
    expect(wrapper.emitted('update:active')).toHaveLength(2);
    expect((wrapper.emitted('update:active') as unknown as Array<[ActiveMap]>)[1][0]).toMatchObject({
      section: 'basic'
    });

    wrapper.unmount();
    vi.restoreAllMocks();
  });

  it('tools.export：展开菜单 → 选格式与范围 → 导出调用 onExport，busy 时按钮禁用', async () => {
    let resolveExport: (() => void) | undefined;
    const onExport = vi.fn(
      () =>
        new Promise<void>(resolve => {
          resolveExport = resolve;
        })
    );
    const wrapper = mount(ScopeRails, {
      props: {
        levels: [levels[0]],
        active: { section: 'basic' },
        tools: { export: { formats: ['JSON'], ranges: ['全部'], onExport } }
      }
    });
    await wrapper.get('.sr-mini').trigger('click'); // 展开菜单
    expect(wrapper.find('.sr-export-menu').exists()).toBe(true);
    await wrapper.findAll('.sr-export-opt')[0].trigger('click'); // JSON
    await wrapper.findAll('.sr-export-opt')[1].trigger('click'); // 全部
    await wrapper.get('.sr-export-go').trigger('click');
    await nextTick();
    expect(onExport).toHaveBeenCalledWith({ format: 'JSON', range: '全部' });
    expect(wrapper.get('.sr-mini').attributes('disabled')).toBeDefined(); // busy
    resolveExport?.();
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(wrapper.get('.sr-mini').attributes('disabled')).toBeUndefined(); // 完成恢复
    wrapper.unmount();
  });

  it('steps 形态：done/active/todo 状态 + aria-current="step"', () => {
    const stepsLevels: RailsLevel[] = [
      {
        key: 'flow',
        mode: 'steps',
        items: [
          { key: 's1', label: '材料接收', state: 'done' },
          { key: 's2', label: '要素提取', state: 'active' },
          { key: 's3', label: '规则校验', state: 'todo' }
        ]
      }
    ];
    const wrapper = mount(ScopeRails, { props: { levels: stepsLevels, active: {} } });
    const steps = wrapper.findAll('.sr-step');
    expect(steps).toHaveLength(3);
    expect(steps[0].classes()).toContain('is-done');
    expect(steps[1].classes()).toContain('is-active');
    expect(steps[1].attributes('aria-current')).toBe('step');
    expect(steps[0].find('.sr-step-no').text()).toBe('✓');
  });

  it('flat 平面模式：根类 is-flat，默认不启用（不影响既有页面）', () => {
    const defaultWrapper = mountRails();
    expect(defaultWrapper.find('.scope-rails').classes()).not.toContain('is-flat');
    const flat = mountRails({ flat: true });
    expect(flat.find('.scope-rails').classes()).toContain('is-flat');
    // flat 下仍保留 pill 椭圆滑块与 segment 结构（卡片背景仅由 CSS 取消）
    const seg = flat.find('.sr-seg');
    expect(seg.find('.sr-seg-pill').exists()).toBe(true);
    expect(seg.findAll('button[role="tab"]')).toHaveLength(3);
    // 选中态不受影响
    const tabs = seg.findAll('button[role="tab"]');
    expect(tabs[0].classes()).toContain('is-active');
  });
});
