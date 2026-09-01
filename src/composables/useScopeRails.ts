/**
 * useScopeRails —— ScopeRails 层级轨道的逻辑层（规格 §1.1）
 *
 * 职责：scrollspy（锚点命中判定 + 绑定）与 activeMap 派生
 * （默认值 / 归一化 / 选择 / 父层复位 / param 多选 toggle）。
 * 组件只负责 DOM 与事件转发，全部状态派生逻辑收敛在本文件，便于单测与跨场景复用。
 */
import { computed, ref, toValue, watch, type MaybeRefOrGetter, type Ref } from 'vue';
import type { ActiveMap, RailsItem, RailsLevel } from '../components/scope-rails/types';

/** 由 levels 派生默认激活态：segment/steps 层取 defaultItem 或首项；param 层为数组。 */
export function defaultActiveFor(levels: RailsLevel[]): ActiveMap {
  const map: ActiveMap = {};
  for (const level of levels) {
    if (level.param) {
      const first = level.defaultItem ?? level.items[0]?.key;
      map[level.key] = first ? [first] : [];
    } else {
      map[level.key] = level.defaultItem ?? level.items[0]?.key ?? '';
    }
  }
  return map;
}

/** 归一化 activeMap：补齐缺省层、param 层强制数组、非 param 层强制字符串。 */
export function normalizeActive(levels: RailsLevel[], active: ActiveMap): ActiveMap {
  const base = defaultActiveFor(levels);
  const merged: ActiveMap = { ...base, ...active };
  const map: ActiveMap = {};
  for (const level of levels) {
    const current = merged[level.key];
    if (level.param) {
      map[level.key] = Array.isArray(current) ? current : current ? [String(current)] : base[level.key];
    } else {
      map[level.key] = typeof current === 'string' ? current : base[level.key];
    }
  }
  return map;
}

/**
 * 层级可见性：声明 parent 的子层仅在父层选中对应项时可见（准则二「父层未选中的子层收缩置灰」）。
 */
export function levelVisible(active: ActiveMap, level: RailsLevel): boolean {
  if (!level.parent) return true;
  return active[level.parent.levelKey] === level.parent.itemKey;
}

/**
 * 单项选中：父层切换时，声明 parent 的子层复位到 defaultItem
 * （准则二「父层未选中的子层收缩置灰」，随 @change 一并下发）。
 */
export function applySelection(levels: RailsLevel[], active: ActiveMap, levelKey: string, itemKey: string): ActiveMap {
  const map = normalizeActive(levels, active);
  const next: ActiveMap = { ...map, [levelKey]: itemKey };
  for (const child of levels) {
    if (child.parent?.levelKey !== levelKey) continue;
    const first = child.defaultItem ?? child.items[0]?.key;
    next[child.key] = child.param ? (first ? [first] : []) : first ?? '';
  }
  return next;
}

/** param 层多选 toggle：点击已选项可取消（清空语义由页面决定）。 */
export function applyToggle(levels: RailsLevel[], active: ActiveMap, levelKey: string, itemKey: string): ActiveMap {
  const map = normalizeActive(levels, active);
  const current = Array.isArray(map[levelKey]) ? (map[levelKey] as string[]) : [];
  const nextArr = current.includes(itemKey) ? current.filter(key => key !== itemKey) : [...current, itemKey];
  return { ...map, [levelKey]: nextArr };
}

/**
 * scrollspy 命中判定：给定锚点 top 快照，返回最后一个 top 在 (0, offset] 区间（已滚入视口顶部、未滚出）的项 key。
 * 负数 top（锚点已滚出视口顶部）不算命中——否则平滑滚动途中已滚出的锚点会被当成唯一命中项，
 * 把激活态拉回旧项、覆盖点击选择（公共组件竞态 bug，影响 analysis/financing/forecast 等 scrollspy 页面）。
 */
export function pickHitAnchor(hits: Array<{ key: string; top: number }>, offset: number): string | null {
  let last: string | null = null;
  for (const hit of hits) {
    if (hit.top <= offset && hit.top > 0) last = hit.key;
  }
  return last;
}

export interface ScrollspyTarget {
  levelKey: string;
  /** 与 items 一一对应的锚点 id */
  anchors: string[];
  /** 与 anchors 一一对应的 item key */
  itemKeys: string[];
}

export interface ScrollspyOptions {
  /** 命中偏移：锚点进入视口顶部多少 px 内算命中（默认 120，含吸顶轨道高度） */
  offset?: number;
  onHit: (levelKey: string, itemKey: string) => void;
}

/**
 * 绑定 scrollspy：监听窗口滚动/缩放（rAF 节流），锚点命中时回调；返回清理函数。
 * 同时为锚点统一设置 scroll-margin-top（吸顶轨道遮挡补偿，规格 §3 第 6 项）。
 */
export function bindScrollspy(targets: ScrollspyTarget[], options: ScrollspyOptions): () => void {
  const offset = options.offset ?? 120;
  let raf = 0;

  const measure = (): void => {
    for (const target of targets) {
      const hits: Array<{ key: string; top: number }> = [];
      target.anchors.forEach((id, index) => {
        const el = document.getElementById(id);
        if (!el) return;
        el.style.scrollMarginTop = `${offset + 8}px`;
        hits.push({ key: target.itemKeys[index], top: el.getBoundingClientRect().top });
      });
      const hit = pickHitAnchor(hits, offset);
      if (hit) options.onHit(target.levelKey, hit);
    }
  };

  const onScroll = (): void => {
    cancelAnimationFrame(raf);
    raf = requestAnimationFrame(measure);
  };

  window.addEventListener('scroll', onScroll, { passive: true });
  window.addEventListener('resize', onScroll, { passive: true });
  raf = requestAnimationFrame(measure);

  return () => {
    cancelAnimationFrame(raf);
    window.removeEventListener('scroll', onScroll);
    window.removeEventListener('resize', onScroll);
  };
}

export interface ActivePathEntry {
  levelKey: string;
  /** param 层为数组，其余为字符串 */
  itemKey: string | string[];
  item: RailsItem | undefined;
  param: boolean;
}

/** 组装式 composable：页面自管激活态时使用；组件内部受控走 v-model（不强制依赖）。 */
export function useScopeRails(
  levels: MaybeRefOrGetter<RailsLevel[]>,
  initial?: MaybeRefOrGetter<ActiveMap>
): {
  activeMap: Ref<ActiveMap>;
  activePath: Ref<ActivePathEntry[]>;
  select: (levelKey: string, itemKey: string) => void;
  toggle: (levelKey: string, itemKey: string) => void;
  resetLevel: (levelKey: string) => void;
} {
  const levelsValue = computed(() => toValue(levels));
  const initialValue = computed(() => (initial ? toValue(initial) : undefined));
  const activeMap = ref<ActiveMap>({});
  let initialApplied = false;

  watch(
    [levelsValue, initialValue],
    ([currentLevels, currentInitial]) => {
      if (!initialApplied && currentInitial) {
        activeMap.value = normalizeActive(currentLevels, currentInitial);
        initialApplied = true;
      } else {
        activeMap.value = normalizeActive(currentLevels, activeMap.value);
      }
    },
    { immediate: true }
  );

  const activePath = computed<ActivePathEntry[]>(() => {
    const map = normalizeActive(levelsValue.value, activeMap.value);
    return levelsValue.value.map(level => {
      const current = map[level.key];
      const single = Array.isArray(current) ? (current[0] ?? '') : current;
      return {
        levelKey: level.key,
        itemKey: current,
        item: level.items.find(item => item.key === single),
        param: Boolean(level.param)
      };
    });
  });

  function select(levelKey: string, itemKey: string): void {
    activeMap.value = applySelection(levelsValue.value, activeMap.value, levelKey, itemKey);
  }

  function toggle(levelKey: string, itemKey: string): void {
    activeMap.value = applyToggle(levelsValue.value, activeMap.value, levelKey, itemKey);
  }

  function resetLevel(levelKey: string): void {
    const level = levelsValue.value.find(candidate => candidate.key === levelKey);
    if (!level) return;
    const first = level.defaultItem ?? level.items[0]?.key ?? '';
    activeMap.value = { ...activeMap.value, [levelKey]: first };
  }

  return { activeMap, activePath, select, toggle, resetLevel };
}
