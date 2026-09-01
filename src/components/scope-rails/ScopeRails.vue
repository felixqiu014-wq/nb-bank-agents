<template>
  <div class="scope-rails" :class="rootClasses">
    <!-- 层级区：每个 RailsLevel 一层（segment/chips/steps 三形态）；声明 parent 的子层仅在父层选中时渲染 -->
    <div class="sr-levels">
      <template v-for="level in levels" :key="level.key">
      <div
        v-if="levelVisible(activeMap, level)"
        class="sr-level"
        :class="[`sr-mode-${level.mode}`, { 'is-param': level.param }]"
      >
        <span v-if="level.label" class="sr-level-label">{{ level.label }}</span>

        <!-- segment：pill 滑动胶囊（kb-seg 泛化，N = items 数） -->
        <div
          v-if="level.mode === 'segment'"
          class="sr-seg"
          :style="segStyle(level)"
          role="tablist"
          :aria-label="level.label || ariaLabel"
        >
          <span class="sr-seg-pill" :style="pillStyle(level)" aria-hidden="true"></span>
          <button
            v-for="(item, index) in level.items"
            :key="item.key"
            type="button"
            role="tab"
            :class="itemClasses(level, item)"
            :aria-selected="isActive(level, item)"
            :aria-controls="controlId(level, index)"
            :disabled="item.disabled"
            :title="item.tooltip || (item.disabled ? '该项暂不可用' : item.label)"
            @click="onSelect(level, item)"
          >
            <span class="sr-item-label">{{ item.label }}<em v-if="item.count" class="sr-count">{{ item.count }}</em></span>
            <i
              v-if="item.badge"
              class="sr-badge"
              :class="[`tone-${item.badgeTone || 'risk'}`, { 'is-num': (item.badge ?? 0) > 1 }]"
              :aria-label="`有 ${item.badge} 项异常`"
            ></i>
            <span v-if="item.children?.length" class="sr-drill" aria-hidden="true">›</span>
          </button>
        </div>

        <!-- chips：多选参数胶囊 -->
        <div v-else-if="level.mode === 'chips'" class="sr-chips" role="group" :aria-label="level.label || '参数'">
          <button
            v-for="item in level.items"
            :key="item.key"
            type="button"
            class="sr-chip"
            :class="itemClasses(level, item)"
            :aria-pressed="isActive(level, item)"
            :disabled="item.disabled"
            :title="item.tooltip"
            @click="onToggle(level, item)"
          >{{ item.label }}<em v-if="item.count" class="sr-count">{{ item.count }}</em></button>
        </div>

        <!-- tabs：面板内局部 tab（ledger-tabs 轻量形态：30px 高 · 横滑 · 无滑动 pill；spec §3 第 8 项） -->
        <div v-else-if="level.mode === 'tabs'" class="sr-tabs" role="tablist" :aria-label="level.label || ariaLabel">
          <button
            v-for="(item, index) in level.items"
            :key="item.key"
            type="button"
            role="tab"
            class="sr-tab"
            :class="itemClasses(level, item)"
            :aria-selected="isActive(level, item)"
            :aria-controls="controlId(level, index)"
            :disabled="item.disabled"
            :title="item.tooltip"
            @click="onSelect(level, item)"
          >{{ item.label }}<em v-if="item.count" class="sr-count">{{ item.count }}</em></button>
        </div>

        <!-- steps：流程步骤条（StepFlow 子形态） -->
        <div v-else class="sr-steps" role="list" :aria-label="level.label || '流程'">
          <template v-for="(item, index) in level.items" :key="item.key">
            <span v-if="index > 0" class="sr-step-arrow" aria-hidden="true">→</span>
            <div
              class="sr-step"
              :class="`is-${item.state || 'todo'}`"
              role="listitem"
              :aria-current="item.state === 'active' ? 'step' : undefined"
            >
              <span class="sr-step-no">{{ item.state === 'done' ? '✓' : index + 1 }}</span>
              <span class="sr-step-label">{{ item.label }}</span>
              <i
                v-if="item.badge"
                class="sr-badge"
                :class="`tone-${item.badgeTone || 'risk'}`"
                :aria-label="`有 ${item.badge} 项异常`"
              ></i>
            </div>
          </template>
        </div>
      </div>
      </template>
    </div>

    <!-- 小工具区（每屏最多 1 个主按钮进此处） -->
    <div v-if="hasTools" class="sr-tools">
      <slot name="tool-extra" />
      <button v-if="tools?.search" type="button" class="sr-mini" aria-label="搜索" @click="emit('tool', 'search')">🔍</button>
      <div v-if="tools?.export" ref="exportWrap" class="sr-export">
        <button
          type="button"
          class="sr-mini"
          :class="{ 'is-busy': exportBusy }"
          :disabled="exportBusy"
          aria-haspopup="menu"
          :aria-expanded="exportOpen"
          @click="toggleExport"
        >{{ exportBusy ? '导出中…' : '导出 ▾' }}</button>
        <div v-if="exportOpen" class="sr-export-menu" role="menu">
          <p>格式</p>
          <div class="sr-export-opts">
            <button
              v-for="format in tools?.export?.formats ?? []"
              :key="format"
              type="button"
              class="sr-export-opt"
              :class="{ 'is-sel': exportSel.format === format }"
              @click="exportSel.format = format"
            >{{ format }}</button>
          </div>
          <p>范围</p>
          <div class="sr-export-opts">
            <button
              v-for="range in tools?.export?.ranges ?? []"
              :key="range"
              type="button"
              class="sr-export-opt"
              :class="{ 'is-sel': exportSel.range === range }"
              @click="exportSel.range = range"
            >{{ range }}</button>
          </div>
          <button type="button" class="sr-export-go" :disabled="!exportSel.format" @click="runExport">导出</button>
        </div>
      </div>
      <button v-if="tools?.help" type="button" class="sr-mini" aria-label="帮助" @click="emit('tool', 'help')">❓</button>
      <button v-if="tools?.backTop" type="button" class="sr-mini" aria-label="回到顶部" @click="scrollTop">↑</button>
    </div>

    <!-- 快照区插槽（SnapshotCapsule 等） -->
    <slot name="snapshot" />
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, useSlots, type CSSProperties } from 'vue';
import {
  applySelection,
  applyToggle,
  bindScrollspy,
  levelVisible,
  normalizeActive,
  type ScrollspyTarget
} from '../../composables/useScopeRails';
import type { ActiveMap, RailsChangePayload, RailsItem, RailsLevel, RailsTools } from './types';
import './rails.css';

const props = withDefaults(
  defineProps<{
    /** 层级配置（规格 §1.1 RailsLevel[]） */
    levels: RailsLevel[];
    /** 'rails'（默认） | 'steps'：整轨流程形态标记；单层形态由 level.mode 驱动 */
    variant?: 'rails' | 'steps';
    /** flat 平面模式：取消 segment 卡片背景（border/底），仅保留当前项椭圆滑块（默认 false 保持卡片形态，不影响既有页面） */
    flat?: boolean;
    /** 吸顶 */
    sticky?: boolean;
    /** 吸顶时毛玻璃底（--glass-bg + --glass-blur） */
    glass?: boolean;
    /** 配合 levels[].anchors 的 scrollspy 高亮 */
    scrollspy?: boolean;
    /** 小工具区配置（搜索/导出/帮助/回顶） */
    tools?: RailsTools;
    /** 受控激活态（v-model:active） */
    active?: ActiveMap;
    /** scrollspy 命中偏移（px），默认 120（含吸顶轨道高度） */
    railsOffset?: number;
    /** 轨道 aria-label（层级语义描述） */
    ariaLabel?: string;
  }>(),
  {
    variant: 'rails',
    flat: false,
    sticky: false,
    glass: false,
    scrollspy: false,
    tools: () => ({}),
    active: () => ({}),
    railsOffset: 120,
    ariaLabel: '导航轨道'
  }
);

const emit = defineEmits<{
  'update:active': [value: ActiveMap];
  change: [payload: RailsChangePayload];
  drill: [item: RailsItem];
  tool: [name: string];
}>();

const slots = useSlots();

/** 归一化激活态：缺省层自动补齐 defaultItem/首项 */
const activeMap = computed(() => normalizeActive(props.levels, props.active));

const rootClasses = computed(() => ({
  'is-sticky': props.sticky,
  'is-glass': props.glass,
  [`is-${props.variant}`]: true,
  'is-flat': props.flat
}));

function isActive(level: RailsLevel, item: RailsItem): boolean {
  const current = activeMap.value[level.key];
  if (level.param) return Array.isArray(current) && current.includes(item.key);
  return current === item.key;
}

function activeIndex(level: RailsLevel): number {
  const index = level.items.findIndex(item => isActive(level, item));
  return index < 0 ? 0 : index;
}

function segStyle(level: RailsLevel): CSSProperties {
  return { '--sr-n': level.items.length } as CSSProperties;
}

function pillStyle(level: RailsLevel): CSSProperties {
  return { transform: `translateX(${activeIndex(level) * 100}%)` };
}

function itemClasses(level: RailsLevel, item: RailsItem): Record<string, boolean> {
  return { 'is-active': isActive(level, item), 'is-disabled': Boolean(item.disabled) };
}

/** aria-controls：指向对应锚点 id（无锚点时省略） */
function controlId(level: RailsLevel, index: number): string | undefined {
  return level.anchors?.[index];
}

function emitActive(next: ActiveMap, levelKey: string, itemKey: string): void {
  emit('update:active', next);
  emit('change', { levelKey, itemKey, activeMap: next });
}

/** segment/steps 单项选择：父层切换自动复位子层（applySelection 内处理） */
function onSelect(level: RailsLevel, item: RailsItem): void {
  if (item.disabled) return;
  if (item.children?.length) emit('drill', item);
  const next = applySelection(props.levels, activeMap.value, level.key, item.key);
  emitActive(next, level.key, item.key);
  scrollToAnchor(level, item);
}

/** chips 多选 toggle */
function onToggle(level: RailsLevel, item: RailsItem): void {
  if (item.disabled) return;
  const next = applyToggle(props.levels, activeMap.value, level.key, item.key);
  emitActive(next, level.key, item.key);
}

/** 点击带锚点的项 → 平滑滚动到锚点（scroll-margin-top 由 bindScrollspy 统一补偿） */
function scrollToAnchor(level: RailsLevel, item: RailsItem): void {
  const index = level.items.findIndex(candidate => candidate.key === item.key);
  const anchor = level.anchors?.[index];
  if (!anchor) return;
  const el = document.getElementById(anchor);
  if (!el) return;
  // 竞态第二层：平滑滚动途中旧锚点 top 会落入命中区间，scrollspy 误判为"滚到了旧项"并覆盖点击选择。
  // 滚动期间抑制 scrollspy，滚动结束（scrollend 或 600ms 兜底）后恢复。
  suppressScrollspyUntilEnd();
  el.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

/* ---- scrollspy（useScopeRails 集成） ---- */

const scrollspyTargets = computed<ScrollspyTarget[]>(() =>
  props.levels
    .filter(level => level.mode === 'segment' && level.anchors?.length && levelVisible(activeMap.value, level))
    .map(level => ({
      levelKey: level.key,
      anchors: level.anchors as string[],
      itemKeys: level.items.map(item => item.key)
    }))
);

let cleanupScrollspy: (() => void) | null = null;

/** 点击锚点项平滑滚动期间抑制 scrollspy（竞态第二层开关）。 */
let suppressScrollspy = false;
let suppressTimer = 0;

/** 启动滚动期抑制：scrollend（现代浏览器）为主，setTimeout 600ms 兜底（jsdom/旧浏览器无 scrollend）。 */
function suppressScrollspyUntilEnd(): void {
  suppressScrollspy = true;
  window.clearTimeout(suppressTimer);
  const end = (): void => {
    suppressScrollspy = false;
    window.clearTimeout(suppressTimer);
  };
  window.addEventListener('scrollend', end, { once: true });
  suppressTimer = window.setTimeout(end, 600);
}

/* ---- 小工具区 ---- */

const exportWrap = ref<HTMLElement | null>(null);
const exportOpen = ref(false);
const exportBusy = ref(false);
const exportSel = reactive<{ format: string; range: string }>({ format: '', range: '' });

const hasTools = computed(
  () =>
    Boolean(props.tools?.search || props.tools?.export || props.tools?.help || props.tools?.backTop) ||
    Boolean(slots['tool-extra'])
);

function toggleExport(): void {
  if (exportBusy.value) return;
  exportOpen.value = !exportOpen.value;
}

async function runExport(): Promise<void> {
  if (!exportSel.format || exportBusy.value) return;
  exportBusy.value = true;
  try {
    await props.tools.export?.onExport?.({ format: exportSel.format, range: exportSel.range });
  } finally {
    exportBusy.value = false;
    exportOpen.value = false;
  }
}

function scrollTop(): void {
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function onDocClick(event: MouseEvent): void {
  if (exportOpen.value && exportWrap.value && !exportWrap.value.contains(event.target as Node)) {
    exportOpen.value = false;
  }
}

onMounted(async () => {
  document.addEventListener('click', onDocClick);
  // 等父组件整棵树渲染完成后再查找锚点 DOM（锚点位于组件之外的页面模板中）
  await nextTick();
  if (!props.scrollspy) return;
  cleanupScrollspy = bindScrollspy(scrollspyTargets.value, {
    offset: props.railsOffset,
    onHit: (levelKey, itemKey) => {
      // 点击锚点项平滑滚动期间：scrollspy 让位，不覆盖点击选择（竞态第二层）
      if (suppressScrollspy) return;
      const current = activeMap.value[levelKey];
      if (current === itemKey) return;
      emit('update:active', { ...activeMap.value, [levelKey]: itemKey });
    }
  });
});

onBeforeUnmount(() => {
  cleanupScrollspy?.();
  window.clearTimeout(suppressTimer);
  document.removeEventListener('click', onDocClick);
});
</script>
