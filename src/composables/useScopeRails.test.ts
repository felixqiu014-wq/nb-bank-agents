import { describe, expect, it, vi } from 'vitest';
import {
  applySelection,
  applyToggle,
  bindScrollspy,
  defaultActiveFor,
  levelVisible,
  normalizeActive,
  pickHitAnchor,
  useScopeRails
} from './useScopeRails';
import type { RailsLevel } from '../components/scope-rails/types';

const levels: RailsLevel[] = [
  {
    key: 'section',
    mode: 'segment',
    defaultItem: 'basic',
    items: [{ key: 'basic', label: 'B' }, { key: 'prompt', label: 'P' }, { key: 'kb', label: 'K' }]
  },
  {
    key: 'kb-tab',
    mode: 'segment',
    defaultItem: 'business',
    items: [{ key: 'business', label: '业务' }, { key: 'rule', label: '规则' }]
  }
];

describe('useScopeRails（activeMap 派生）', () => {
  it('defaultActiveFor：segment 层取 defaultItem，param 层为数组', () => {
    const map = defaultActiveFor([
      ...levels,
      { key: 'gran', mode: 'chips', param: true, items: [{ key: 'm', label: '月' }, { key: 'q', label: '季' }] }
    ]);
    expect(map).toEqual({ section: 'basic', 'kb-tab': 'business', gran: ['m'] });
  });

  it('defaultActiveFor：未配 defaultItem 时取首项', () => {
    const map = defaultActiveFor([
      { key: 'a', mode: 'segment', items: [{ key: 'x', label: 'X' }, { key: 'y', label: 'Y' }] }
    ]);
    expect(map).toEqual({ a: 'x' });
  });

  it('normalizeActive：补齐缺省层、param 层强制数组、非字符串值回退默认', () => {
    const map = normalizeActive(levels, { section: 'prompt' });
    expect(map).toEqual({ section: 'prompt', 'kb-tab': 'business' });
    // 非字符串值（如数组）不是合法单项 → 回退默认
    const bad = normalizeActive(levels, { section: ['prompt'] as unknown as string });
    expect(bad.section).toBe('basic');
  });

  it('applySelection：父层切换 → 声明 parent 的子层复位 defaultItem', () => {
    const parentChild: RailsLevel[] = [
      { key: 'parent', mode: 'segment', defaultItem: 'p1', items: [{ key: 'p1', label: 'P1' }, { key: 'p2', label: 'P2' }] },
      {
        key: 'module',
        mode: 'segment',
        parent: { levelKey: 'parent', itemKey: 'p2' },
        defaultItem: 'm1',
        items: [{ key: 'm1', label: 'M1' }, { key: 'm2', label: 'M2' }]
      }
    ];
    const next = applySelection(parentChild, { parent: 'p1', module: 'm2' }, 'parent', 'p2');
    expect(next).toEqual({ parent: 'p2', module: 'm1' });
  });

  it('levelVisible：声明 parent 的子层仅在父层选中对应项时可见', () => {
    const child: RailsLevel = { key: 'kb', mode: 'segment', parent: { levelKey: 'sec', itemKey: 'kb' }, items: [{ key: 'a', label: 'A' }] };
    const plain: RailsLevel = { key: 'plain', mode: 'segment', items: [{ key: 'x', label: 'X' }] };
    // 父层选中对应项 → 可见；未选中 → 隐藏
    expect(levelVisible({ sec: 'kb' }, child)).toBe(true);
    expect(levelVisible({ sec: 'basic' }, child)).toBe(false);
    // 未声明 parent → 常驻可见
    expect(levelVisible({ plain: 'x' }, plain)).toBe(true);
  });

  it('applyToggle：param 层多选追加与取消', () => {
    const paramLevels: RailsLevel[] = [
      { key: 'gran', mode: 'chips', param: true, items: [{ key: 'm', label: '月' }, { key: 'q', label: '季' }] }
    ];
    expect(applyToggle(paramLevels, { gran: ['m'] }, 'gran', 'q')).toEqual({ gran: ['m', 'q'] });
    expect(applyToggle(paramLevels, { gran: ['m', 'q'] }, 'gran', 'm')).toEqual({ gran: ['q'] });
  });

  it('pickHitAnchor：取最后一个 top 在 (0, offset] 区间的锚点（已滚入视口顶部）', () => {
    expect(pickHitAnchor([{ key: 'a', top: 500 }, { key: 'b', top: 80 }], 120)).toBe('b');
    expect(pickHitAnchor([{ key: 'a', top: 500 }, { key: 'b', top: 300 }], 120)).toBeNull();
    // 多个命中取最后一个
    expect(pickHitAnchor([{ key: 'a', top: 60 }, { key: 'b', top: 80 }], 120)).toBe('b');
  });

  it('pickHitAnchor：负数 top（滚出视口顶部）不算命中，避免平滑滚动途中拉回激活态', () => {
    // 竞态场景：点击台账后滚动途中，概览已滚出视口（负数）→ 不命中，返回 null 保持点击选择
    expect(pickHitAnchor([{ key: 'a', top: -50 }, { key: 'b', top: 300 }], 120)).toBeNull();
    // 全部滚出视口 → null
    expect(pickHitAnchor([{ key: 'a', top: -50 }, { key: 'b', top: -300 }], 120)).toBeNull();
    // 负数被排除，只命中正数区间内的锚点
    expect(pickHitAnchor([{ key: 'a', top: -300 }, { key: 'b', top: 60 }], 120)).toBe('b');
    // top = 0（临界点，未真正滚入视口）也不命中
    expect(pickHitAnchor([{ key: 'a', top: 0 }, { key: 'b', top: -200 }], 120)).toBeNull();
  });

  it('useScopeRails：初始 active 生效，select/toggle 更新派生 activePath', () => {
    const { activeMap, activePath, select } = useScopeRails(levels, { section: 'prompt', 'kb-tab': 'rule' });
    expect(activeMap.value).toEqual({ section: 'prompt', 'kb-tab': 'rule' });
    select('section', 'kb');
    expect(activeMap.value).toEqual({ section: 'kb', 'kb-tab': 'rule' });
    expect(activePath.value[0].item?.label).toBe('K');
  });
});

describe('bindScrollspy（scrollspy 绑定）', () => {
  it('首帧测量命中进入命中区的锚点，滚动途中负数锚点不触发 onHit，滚动到位后命中目标，并补偿锚点 scroll-margin-top', async () => {
    const rects: Record<string, number> = { 'sect-basic': 500, 'sect-prompt': 80, 'sect-kb': -300 };
    const styles: Record<string, { scrollMarginTop: string }> = {};
    vi.spyOn(document, 'getElementById').mockImplementation(id => {
      const key = String(id);
      if (!(key in rects)) return null;
      styles[key] = { scrollMarginTop: '' };
      return {
        getBoundingClientRect: () => ({ top: rects[key] }),
        style: styles[key]
      } as unknown as HTMLElement;
    });

    const onHit = vi.fn();
    const cleanup = bindScrollspy(
      [{ levelKey: 'section', anchors: ['sect-basic', 'sect-prompt', 'sect-kb'], itemKeys: ['basic', 'prompt', 'kb'] }],
      { offset: 120, onHit }
    );
    await new Promise(resolve => setTimeout(resolve, 30));
    // 初始：prompt(80) 在 (0,120] 内命中；kb(-300) 已滚出视口 → 排除
    expect(onHit).toHaveBeenCalledWith('section', 'prompt');
    expect(styles['sect-basic'].scrollMarginTop).toBe('128px');

    // 竞态模拟（点击台账后滚动途中）：所有锚点滚出命中区（负数/未进入）→ 不触发 onHit，保持点击选择
    onHit.mockClear();
    rects['sect-basic'] = -400;
    rects['sect-prompt'] = -150;
    rects['sect-kb'] = 350;
    window.dispatchEvent(new Event('scroll'));
    await new Promise(resolve => setTimeout(resolve, 30));
    expect(onHit).not.toHaveBeenCalled();

    // 滚动到位：kb 进入命中区 → 命中 kb
    onHit.mockClear();
    rects['sect-kb'] = 60;
    window.dispatchEvent(new Event('scroll'));
    await new Promise(resolve => setTimeout(resolve, 30));
    expect(onHit).toHaveBeenCalledWith('section', 'kb');

    cleanup();
    vi.restoreAllMocks();
  });
});
