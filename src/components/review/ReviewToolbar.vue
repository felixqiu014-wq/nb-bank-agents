<!--
  ReviewToolbar —— Review 可配置操作栏（规格：docs/审阅架构重构计划.md R1）
  职责：用参数控制元数据 / 添加文件 / 撤回 / 确认 / 进度 / 场景包导航等动作的显隐与状态。
  - 契约唯一来源 src/types/upload-review.ts（R0）：mode + features 全部使用 R0 类型与字段名。
  - 纯 props 驱动，不读取业务 Store；数据由场景宿主归一化后传入。
  - 能力显隐由 R0 features 控制（showAddFile/showMetadata/showUndo/showConfirm/showProgress）；
    场景包导航仅 page 模式可开启（showPackageNav，embedded/drawer/readonly 恒不渲染）。
  - 组件只发事件、不做业务：add-file / metadata-click / undo / confirm / package-prev / package-next。
  视觉 token 唯一来源 system.css，alpha 变体仅以规格给出的 rgba 常量为准。
-->
<template>
  <div class="review-toolbar" :data-mode="resolvedMode">
    <!-- 阅读进度条（showProgress；progress 0..1 → %） -->
    <div
      v-if="features.showProgress"
      class="rt-progress"
      role="progressbar"
      :aria-valuenow="percent"
      aria-valuemin="0"
      aria-valuemax="100"
      :aria-label="`审阅进度 ${percent}%`"
    >
      <i class="rt-progress-fill" :style="{ width: `${percent}%` }"></i>
    </div>

    <!-- 包导航行（仅 page 模式 + showPackageNav；packages 提供时渲染 ◀ 上一包 | 第 x/n 包 · 包名 | 下一包 ▶） -->
    <div v-if="showPackageNav" class="rt-track" role="tablist" aria-label="场景资料包导航">
      <button
        type="button"
        class="rt-seg"
        :disabled="packageIndex <= 0"
        aria-label="上一包"
        @click="$emit('package-prev')"
      >◀ 上一包</button>
      <div class="rt-seg rt-center" role="tab" aria-selected="true" aria-current="page">
        <span class="rt-count">第 {{ packageIndex + 1 }} / {{ packages.length }} 包</span>
        <span class="rt-name" :title="currentPackageLabel">{{ currentPackageLabel }}</span>
        <span class="rt-file-count">{{ currentPackageFileCount }} 份</span>
      </div>
      <button
        type="button"
        class="rt-seg"
        :disabled="packageIndex >= packages.length - 1"
        aria-label="下一包"
        @click="$emit('package-next')"
      >下一包 ▶</button>
    </div>

    <!-- 动作区：元数据 + 添加文件 + 撤回 + 完成度徽章 + 确认审阅 -->
    <div class="rt-actions">
      <button
        v-if="features.showMetadata && metadata"
        type="button"
        class="rt-metadata"
        :class="{ 'is-active': metadataActive }"
        :aria-pressed="metadataActive ? 'true' : 'false'"
        :aria-label="metadata.label || '元数据'"
        @click="$emit('metadata-click')"
      >{{ metadata.label || '元数据' }}</button>
      <button
        v-if="features.showAddFile && add"
        type="button"
        class="rt-add"
        :aria-label="add.label || '添加文件'"
        @click="$emit('add-file')"
      ><span class="rt-add-plus" aria-hidden="true">＋</span>{{ add.label || '添加文件' }}</button>
      <button
        v-if="features.showUndo && undo"
        type="button"
        class="rt-undo"
        :disabled="undo.disabled"
        :title="undo.title"
        :aria-label="undo.title || '撤回'"
        @click="$emit('undo', $event)"
      >↶ 撤回</button>
      <span v-if="showCountBadge && totalCount > 0" class="rt-badge rt-badge-done" role="status">✓ {{ doneCount }}/{{ totalCount }}</span>
      <span v-if="showCountBadge && pendingCount > 0" class="rt-badge rt-badge-pending" role="status">! {{ pendingCount }} 待确认</span>
      <button
        v-if="features.showConfirm && confirm"
        type="button"
        class="rt-confirm"
        :class="{ 'is-confirmed': confirmed }"
        :disabled="confirm.busy"
        @click="$emit('confirm', $event)"
      >{{ confirm.text }}</button>
      <div v-if="$slots.snapshot" class="rt-snapshot"><slot name="snapshot" /></div>
      <div v-if="$slots.actions" class="rt-actions-extra"><slot name="actions" /></div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, inject, type Ref } from 'vue';
import type { ReviewFeatures, ReviewMode, ReviewPackage } from '../../types/upload-review';
import { mergeReviewFeatures, REVIEW_FEATURES_KEY, type ReviewFeatureContext } from './review-context';

interface Props {
  /** 外壳模式（缺省继承 ReviewShell provide；独立使用时默认 embedded） */
  mode?: ReviewMode;
  /** 能力局部覆盖（缺省继承 ReviewShell provide 的 features） */
  features?: Partial<ReviewFeatures>;
  /** 场景资料包列表（仅 page 模式 + showPackageNav 且非空时渲染包导航行） */
  packages?: ReviewPackage[];
  /** 当前包下标（0-based） */
  packageIndex?: number;
  /** 「添加文件」入口（缺省不渲染；点击 emit add-file） */
  add?: { label?: string } | null;
  /** 「元数据」统一入口胶囊（缺省不渲染；点击 emit metadata-click） */
  metadata?: { label?: string } | null;
  /** 元数据视图打开态（胶囊高亮） */
  metadataActive?: boolean;
  /** 撤回按钮（回退快照语义，缺省不渲染） */
  undo?: { disabled?: boolean; title?: string } | null;
  /** 阅读进度 0..1（rAF 节流由宿主驱动） */
  progress?: number;
  /** 完成度徽章 ✓ doneCount/totalCount */
  doneCount?: number;
  totalCount?: number;
  /** 异常待确认数（红点徽章） */
  pendingCount?: number;
  /** 确认区配置（缺省不渲染） */
  confirm?: { text: string; busy?: boolean } | null;
  /** 已确认态（按钮样式切换） */
  confirmed?: boolean;
}

const props = withDefaults(defineProps<Props>(), {
  packages: () => [],
  packageIndex: 0,
  add: null,
  metadata: null,
  metadataActive: false,
  undo: null,
  progress: 0,
  doneCount: 0,
  totalCount: 0,
  pendingCount: 0,
  confirm: null,
  confirmed: false
});

defineEmits<{
  'package-prev': [];
  'package-next': [];
  'add-file': [];
  'metadata-click': [];
  undo: [event: MouseEvent];
  confirm: [event: MouseEvent];
}>();

/** 继承 ReviewShell provide 的上下文（显式 props 优先；Ref 保证响应式继承） */
const context = inject<Ref<ReviewFeatureContext | null> | null>(REVIEW_FEATURES_KEY, null);

const resolvedMode = computed<ReviewMode>(() => props.mode ?? context?.value?.mode ?? 'embedded');

/** 能力：显式 features 优先，否则用 Shell 上下文（已是合并结果），否则按 R0 模式预设 */
const features = computed<ReviewFeatures>(() => {
  const overrides = props.features ?? context?.value?.features;
  return mergeReviewFeatures(resolvedMode.value, overrides);
});

/** 包导航：仅 page 模式 + showPackageNav 且提供了包数据（embedded/drawer/readonly 恒不渲染） */
const showPackageNav = computed(
  () => resolvedMode.value === 'page' && features.value.showPackageNav && props.packages.length > 0
);

const currentPackage = computed<ReviewPackage | null>(() => props.packages[props.packageIndex] ?? null);
const currentPackageLabel = computed(() => currentPackage.value?.label ?? '');
const currentPackageFileCount = computed(() => currentPackage.value?.files.length ?? 0);

const percent = computed(() => Math.round(Math.max(0, Math.min(1, props.progress || 0)) * 100));

/** 完成度徽章归属进度能力（readonly 模式默认关掉 showProgress 即不显示） */
const showCountBadge = computed(() => features.value.showProgress);
</script>

<style scoped>
/* ============ 容器：与既有 review 目录条同源形态语言 ============ */
.review-toolbar {
  display: grid;
  gap: 8px;
  padding: 10px clamp(12px, 2vw, 22px) 8px;
  border-bottom: 1px solid var(--line, #e4e1dc);
  background: var(--paper, #faf6ef);
}

/* ---------- 顶部细进度条（3px 渐变填充） ---------- */
.rt-progress {
  position: relative;
  height: 3px;
  border-radius: 99px;
  background: rgba(42, 36, 28, 0.1);
  overflow: hidden;
}
.rt-progress-fill {
  position: absolute;
  inset: 0 auto 0 0;
  border-radius: 99px;
  background: linear-gradient(90deg, var(--gold-soft, #ffb60a), var(--gold, #ff8503));
  transition: width 0.3s var(--expo, ease);
}

/* ---------- 包导航行（胶囊轨道） ---------- */
.rt-track {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr) auto;
  gap: 8px;
  align-items: center;
}
.rt-seg {
  height: var(--ctrl-h-md, 34px);
  padding: 0 12px;
  border: 1px solid var(--line, #e4e1dc);
  border-radius: 2px;
  background: transparent;
  color: var(--ink-soft, #57503f);
  font-size: 11px;
  cursor: pointer;
  transition: all 0.25s var(--expo, ease);
}
.rt-seg:hover:not(:disabled) {
  border-color: var(--gold, #ff8503);
  color: var(--gold, #ff8503);
}
.rt-seg:disabled {
  opacity: 0.4;
  cursor: not-allowed;
}
.rt-center {
  display: flex;
  align-items: center;
  gap: 10px;
  justify-content: center;
  min-width: 0;
  border: 0;
  background: transparent;
  cursor: default;
}
.rt-center:hover {
  border-color: transparent;
  color: var(--ink-soft, #57503f);
}
.rt-count {
  flex: 0 0 auto;
  color: var(--ink-mute, #707684);
  font-family: var(--mono, monospace);
  font-size: 10px;
}
.rt-name {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 12px;
  color: var(--ink, #222735);
  font-weight: 600;
}
.rt-file-count {
  flex: 0 0 auto;
  color: var(--ink-mute, #707684);
  font-size: 10px;
}

/* ---------- 动作区 ---------- */
.rt-actions {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
  justify-content: flex-end;
}
.rt-actions-extra {
  display: contents;
}
.rt-metadata,
.rt-add,
.rt-undo {
  height: var(--ctrl-h-md, 34px);
  padding: 0 12px;
  border: 1px solid var(--line, #e4e1dc);
  border-radius: 2px;
  background: transparent;
  color: var(--ink-soft, #57503f);
  font-size: 11px;
  cursor: pointer;
  transition: all 0.25s var(--expo, ease);
}
.rt-metadata:hover,
.rt-add:hover,
.rt-undo:hover:not(:disabled) {
  border-color: var(--gold, #ff8503);
  color: var(--gold, #ff8503);
}
.rt-metadata.is-active {
  border-color: var(--gold, #ff8503);
  background: var(--brand-faint, rgba(255, 133, 3, 0.08));
  color: var(--brand-deep, #b25e00);
}
.rt-add-plus {
  margin-right: 4px;
  font-size: 13px;
  font-weight: 700;
}
.rt-undo:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}

/* ---------- 完成度徽章 ---------- */
.rt-badge {
  font-size: 10px;
  padding: 3px 8px;
  border-radius: 99px;
  font-family: var(--mono, monospace);
}
.rt-badge-done {
  color: var(--up, #0e7a4f);
  border: 1px solid rgba(14, 122, 79, 0.35);
  background: rgba(14, 122, 79, 0.06);
}
.rt-badge-pending {
  color: var(--risk, #b42318);
  border: 1px solid rgba(180, 35, 24, 0.35);
  background: rgba(180, 35, 24, 0.06);
}

/* ---------- 确认审阅（主行动） ---------- */
.rt-confirm {
  height: var(--ctrl-h-md, 34px);
  padding: 0 16px;
  border: 1px solid var(--brand, #ff8503);
  border-radius: 2px;
  background: var(--brand, #ff8503);
  color: #fff;
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
  transition: all 0.25s var(--expo, ease);
}
.rt-confirm:hover:not(:disabled) {
  filter: brightness(1.08);
  transform: translateY(-1px);
  box-shadow: 0 10px 22px -14px rgba(255, 133, 3, 0.65);
}
.rt-confirm.is-confirmed {
  background: var(--up, #0e7a4f);
  border-color: var(--up, #0e7a4f);
}
.rt-confirm:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}
.rt-snapshot {
  margin-left: auto;
}
</style>
