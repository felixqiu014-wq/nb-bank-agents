<!--
  ReviewShell —— Review 公共外壳（规格：docs/审阅架构重构计划.md R1）
  职责：只负责容器 / 头部 / footer / ESC / 关闭事件 / 焦点 / 响应式宽度，不承载业务数据。
  - 契约唯一来源 src/types/upload-review.ts（R0）：mode + features 全部使用 R0 类型，无本地重复定义。
  - 头部由 mode 决定：page / drawer / readonly 渲染外壳头部（含标题与关闭）；embedded 不渲染
    （场景页 ScopeRails 作为唯一顶栏），不提供 header 能力开关。
  - features（showFileNav/showPackageNav/showMetadata/editableMetadata/showAddFile/showUndo/
    showConfirm/showProgress/contentEditable）通过 provide 暴露给 ReviewToolbar / ReviewFileNav
    （显式 props 优先，宿主可自由覆盖）。
  - slots：header（自定义头部）、header-actions（头部右侧补充操作）、toolbar（操作栏）、default（主体）、footer（底部）。
  - drawer/readonly 形态：ESC 关闭、点击外部关闭、打开时焦点移入、720px 以下全宽。
  - 数据边界：只接收当前 ReviewPackage（props），不读取全局 reviewFiles。
  视觉 token 唯一来源 system.css，alpha 变体仅以规格给出的 rgba 常量为准。
-->
<template>
  <!-- 抽屉形态：Teleport + Transition（无蒙版右侧面板，不阻挡背景交互） -->
  <Teleport v-if="isDrawerLike" to="body">
    <Transition name="review-drawer">
      <section
        v-if="drawerOpen"
        ref="rootEl"
        class="review-shell"
        :class="shellClasses"
        role="dialog"
        :aria-modal="false"
        :aria-label="shellAriaLabel"
        tabindex="-1"
        :style="shellStyle"
        :data-editable="features.contentEditable ? 'true' : 'false'"
        :data-editable-metadata="features.editableMetadata ? 'true' : 'false'"
      >
        <header v-if="renderHeader" class="review-shell__head">
          <slot name="header">
            <div class="review-shell__head-title">
              <strong>{{ title }}</strong>
              <span v-if="subtitle">{{ subtitle }}</span>
            </div>
            <div class="review-shell__head-actions">
              <slot name="header-actions" />
              <button
                v-if="closable"
                type="button"
                class="review-shell__close"
                :aria-label="closeLabel"
                @click="requestClose"
              >×</button>
            </div>
          </slot>
        </header>
        <div v-if="$slots.toolbar" class="review-shell__toolbar">
          <slot name="toolbar" />
        </div>
        <div class="review-shell__body">
          <slot />
        </div>
        <footer v-if="$slots.footer" class="review-shell__foot">
          <slot name="footer" />
        </footer>
      </section>
    </Transition>
  </Teleport>

  <!-- 页面 / 内嵌形态：普通块级容器 -->
  <section
    v-else
    ref="rootEl"
    class="review-shell"
    :class="shellClasses"
    :aria-label="shellAriaLabel"
    tabindex="-1"
    :data-editable="features.contentEditable ? 'true' : 'false'"
    :data-editable-metadata="features.editableMetadata ? 'true' : 'false'"
  >
    <header v-if="renderHeader" class="review-shell__head">
      <slot name="header">
        <div class="review-shell__head-title">
          <strong>{{ title }}</strong>
          <span v-if="subtitle">{{ subtitle }}</span>
        </div>
        <div class="review-shell__head-actions">
          <slot name="header-actions" />
        </div>
      </slot>
    </header>
    <div v-if="$slots.toolbar" class="review-shell__toolbar">
      <slot name="toolbar" />
    </div>
    <div class="review-shell__body">
      <slot />
    </div>
    <footer v-if="$slots.footer" class="review-shell__foot">
      <slot name="footer" />
    </footer>
  </section>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, provide, ref, watch } from 'vue';
import type { ReviewFeatures, ReviewMode } from '../../types/upload-review';
import { mergeReviewFeatures, REVIEW_FEATURES_KEY, type ReviewFeatureContext } from './review-context';

interface Props {
  /** 外壳模式（缺省 embedded：纯内容容器，由场景负责顶栏） */
  mode?: ReviewMode;
  /** 能力局部覆盖（未提供的字段沿用 R0 模式预设） */
  features?: Partial<ReviewFeatures>;
  /** drawer/readonly 形态：是否打开（page/embedded 忽略） */
  open?: boolean;
  /** 头部标题 */
  title?: string;
  /** 头部副标题 */
  subtitle?: string;
  /** 抽屉形态是否可关闭（ESC / 外部点击 / 关闭按钮） */
  closable?: boolean;
  /** 关闭按钮 aria-label */
  closeLabel?: string;
  /** 抽屉形态宽度（CSS 值；720px 以下强制全宽） */
  width?: string;
  /** 容器 aria-label */
  ariaLabel?: string;
  /** 点击抽屉外部是否自动收起（默认开） */
  clickOutside?: boolean;
}

const props = withDefaults(defineProps<Props>(), {
  mode: 'embedded',
  features: undefined,
  open: true,
  title: '',
  subtitle: '',
  closable: true,
  closeLabel: '关闭',
  width: 'min(920px, calc(100vw - 38px))',
  ariaLabel: '',
  clickOutside: true
});

const emit = defineEmits<{
  /** 关闭请求（关闭按钮 / ESC / 外部点击；drawer 形态） */
  close: [];
  /** 抽屉形态打开态同步（宿主 v-model:open） */
  'update:open': [value: boolean];
}>();

const rootEl = ref<HTMLElement | null>(null);

/** drawer/readonly 为抽屉形态；page/embedded 为块级容器 */
const isDrawerLike = computed(() => props.mode === 'drawer' || props.mode === 'readonly');
const drawerOpen = computed(() => isDrawerLike.value && props.open);

/**
 * 能力 = R0 模式预设 + features 局部覆盖。
 * header 无能力开关：由 mode 决定（embedded 由场景负责顶栏，其余模式渲染外壳头部）。
 */
const features = computed<ReviewFeatures>(() => mergeReviewFeatures(props.mode, props.features));

const renderHeader = computed(() => props.mode !== 'embedded');

/** 容器 aria-label：显式传入优先，否则用标题（均缺省时省略属性） */
const shellAriaLabel = computed(() => props.ariaLabel || props.title || undefined);

const shellClasses = computed(() => ({
  [`review-shell--${props.mode}`]: true,
  'is-drawer': isDrawerLike.value,
  'is-readonly': props.mode === 'readonly'
}));

const shellStyle = computed(() =>
  isDrawerLike.value ? { '--review-shell-width': props.width } : undefined
);

/** 响应式上下文：宿主后续修改 features 时 Toolbar / FileNav 自动继承最新能力。 */
const featureContext = computed<ReviewFeatureContext>(() => ({
  mode: props.mode,
  features: features.value
}));
provide(REVIEW_FEATURES_KEY, featureContext);

/* ---------- 关闭请求 ---------- */
function requestClose(): void {
  emit('close');
  emit('update:open', false);
}

/* ---------- ESC 关闭（drawer 形态） ---------- */
function onKeydown(event: KeyboardEvent): void {
  if (event.key === 'Escape' && drawerOpen.value && props.closable) requestClose();
}

/* ---------- 点击抽屉外部自动收起（与既有抽屉同构；宿主切换单据竞态保护） ---------- */
function onGlobalPointerDown(event: PointerEvent): void {
  if (!props.clickOutside || !drawerOpen.value || !props.closable) return;
  const target = event.target as Node | null;
  const root = rootEl.value;
  if (!root || !target) return;
  // 清单内「支付记录」链接：点击由宿主切换到对应单据，不视为「点击外部收起」，
  // 否则 pointerdown 先关闭、click 再重开，造成闪烁/竞态。
  if (target instanceof Element && typeof target.closest === 'function' && target.closest('.cc-payment-link')) return;
  if (!root.contains(target)) requestClose();
}

/* ---------- 打开后焦点移入（focus 管理，不抢滚动位置） ---------- */
function focusRoot(): void {
  const root = rootEl.value;
  if (!root || typeof root.focus !== 'function') return;
  root.focus({ preventScroll: true });
}

watch(drawerOpen, open => {
  if (open) {
    document.addEventListener('keydown', onKeydown);
    // 打开后下一个 tick 再挂 pointerdown，避免触发本次打开点击。
    requestAnimationFrame(() => document.addEventListener('pointerdown', onGlobalPointerDown, true));
    void nextTick(focusRoot);
  } else {
    document.removeEventListener('keydown', onKeydown);
    document.removeEventListener('pointerdown', onGlobalPointerDown, true);
  }
});

onMounted(() => {
  if (drawerOpen.value) {
    document.addEventListener('keydown', onKeydown);
    document.addEventListener('pointerdown', onGlobalPointerDown, true);
    void nextTick(focusRoot);
  }
});

onBeforeUnmount(() => {
  document.removeEventListener('keydown', onKeydown);
  document.removeEventListener('pointerdown', onGlobalPointerDown, true);
});
</script>

<style scoped>
/* ============ 公共容器 ============ */
.review-shell {
  display: flex;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
  background: var(--paper);
  color: var(--ink);
  outline: none;
}

/* ============ 抽屉形态（无蒙版右侧面板） ============ */
.review-drawer-enter-active,
.review-drawer-leave-active {
  transition: transform 0.38s var(--expo, ease), opacity 0.3s var(--expo, ease);
}
.review-drawer-enter-from,
.review-drawer-leave-to {
  transform: translateX(56px);
  opacity: 0;
}
.review-shell.is-drawer {
  position: fixed;
  top: 0;
  right: 0;
  z-index: var(--z-drawer);
  width: var(--review-shell-width);
  height: 100%;
  overflow: hidden;
  background: var(--glass-bg-strong, rgba(255, 253, 248, 0.98));
  border-left: 1px solid var(--line-strong, #d9d6d0);
  box-shadow: -22px 0 60px -34px rgba(42, 36, 28, 0.55);
}

/* ============ 头部 ============ */
.review-shell__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 14px;
  min-height: 58px;
  padding: 0 18px;
  border-bottom: 1px solid var(--line, #e4e1dc);
  background: transparent;
  flex: 0 0 auto;
}
.review-shell__head-title {
  min-width: 0;
}
.review-shell__head-title strong {
  display: block;
  color: var(--ink, #222735);
  font-family: var(--serif, serif);
  font-size: 17px;
  line-height: 1.2;
}
.review-shell__head-title span {
  display: block;
  margin-top: 3px;
  color: var(--ink-mute, #707684);
  font-size: 10px;
}
.review-shell__head-actions {
  display: flex;
  align-items: center;
  gap: 8px;
  flex: 0 0 auto;
}
.review-shell__close {
  width: 32px;
  height: 32px;
  border: 1px solid var(--line, #e4e1dc);
  border-radius: 2px;
  background: transparent;
  color: var(--ink-mute, #707684);
  font-size: 20px;
  line-height: 1;
  cursor: pointer;
}
.review-shell__close:hover {
  color: var(--risk, #f24b44);
  border-color: rgba(242, 75, 68, 0.4);
}

/* ============ 工具栏 / 主体 / footer ============ */
.review-shell__toolbar {
  flex: 0 0 auto;
}
.review-shell__body {
  min-height: 0;
  flex: 1;
  overflow: auto;
}
.review-shell__foot {
  flex: 0 0 auto;
  border-top: 1px solid var(--line, #e4e1dc);
}

/* ============ 响应式：720px 以下抽屉全宽 ============ */
@media (max-width: 720px) {
  .review-shell.is-drawer {
    width: 100vw;
  }
  .review-shell__head {
    padding: 0 12px;
  }
  .review-shell__head-title strong {
    font-size: 15px;
  }
}
</style>
