<!--
  ReviewFileNav —— 当前包内文件导航（规格：docs/审阅架构重构计划.md R1）
  职责：仅显示当前 ReviewPackage.files（数据边界：不跨包、不读取全局 reviewFiles）。
  - 契约唯一来源 src/types/upload-review.ts（R0）：files 使用 R0 ReviewPackageFile（fileId/fileName）。
  - 页签结构禁止 button 嵌套 button：外层 div.rfn-tab（状态容器），内部
    选择按钮 .rfn-select 与关闭按钮 .rfn-close 为同级元素。
  - 只发事件、不做业务：select(fileId) / close(fileId)。
  - 能力由 R0 features.showFileNav 控制（组件不渲染时输出空容器）。
  视觉 token 唯一来源 system.css，alpha 变体仅以规格给出的 rgba 常量为准。
-->
<template>
  <nav v-if="features.showFileNav" class="review-file-nav" aria-label="当前资料包内文件">
    <template v-if="files.length">
      <div
        v-for="file in files"
        :key="file.fileId"
        class="rfn-tab"
        :class="tabClasses(file)"
        role="tab"
        :aria-selected="file.fileId === activeFileId ? 'true' : 'false'"
        :aria-label="tabAriaLabel(file)"
      >
        <button
          type="button"
          class="rfn-select"
          :title="file.fileName"
          @click="$emit('select', file.fileId)"
        >
          <span class="rfn-name">{{ file.fileName }}</span>
          <i v-if="fileStatus(file) === 'parsing'" class="rfn-dot rfn-dot-parsing" aria-hidden="true" title="解析中"></i>
          <i v-if="fileStatus(file) === 'error'" class="rfn-dot rfn-dot-error" aria-hidden="true" title="解析失败"></i>
        </button>
        <button
          v-if="closable"
          type="button"
          class="rfn-close"
          :aria-label="`关闭 ${file.fileName}`"
          @click="$emit('close', file.fileId)"
        >×</button>
      </div>
    </template>
    <span v-else class="rfn-empty">当前资料包暂无文件</span>
  </nav>
</template>

<script setup lang="ts">
import { computed, inject, type Ref } from 'vue';
import type { ReviewFeatures, ReviewMode, ReviewPackageFile } from '../../types/upload-review';
import { mergeReviewFeatures, REVIEW_FEATURES_KEY, type ReviewFeatureContext } from './review-context';

interface Props {
  /** 当前包内文件列表（数据边界：仅当前包） */
  files?: ReviewPackageFile[];
  /** 当前文件 fileId（无选中时为空字符串） */
  activeFileId?: string | null;
  /** 是否提供关闭当前文件入口（页签 ×） */
  closable?: boolean;
  /** 外壳模式（缺省继承 ReviewShell provide） */
  mode?: ReviewMode;
  /** 能力局部覆盖（缺省继承 ReviewShell provide 的 features） */
  features?: Partial<ReviewFeatures>;
}

const props = withDefaults(defineProps<Props>(), {
  files: () => [],
  activeFileId: '',
  closable: false
});

defineEmits<{
  select: [fileId: string];
  close: [fileId: string];
}>();

/** 继承 ReviewShell provide 的上下文（显式 props 优先；Ref 保证响应式继承） */
const context = inject<Ref<ReviewFeatureContext | null> | null>(REVIEW_FEATURES_KEY, null);

const resolvedMode = computed<ReviewMode>(() => props.mode ?? context?.value?.mode ?? 'embedded');
const features = computed<ReviewFeatures>(() => {
  const overrides = props.features ?? context?.value?.features;
  return mergeReviewFeatures(resolvedMode.value, overrides);
});

/** 扩展状态字段经 R0 index signature 读取（收窄为字符串；非 R0 必需字段） */
function fileStatus(file: ReviewPackageFile): string | undefined {
  const status = file.status;
  return typeof status === 'string' ? status : undefined;
}

function tabClasses(file: ReviewPackageFile): Record<string, boolean> {
  const status = fileStatus(file);
  return {
    'is-active': file.fileId === props.activeFileId,
    'is-parsing': status === 'parsing',
    'is-error': status === 'error'
  };
}

function tabAriaLabel(file: ReviewPackageFile): string {
  const status = fileStatus(file);
  if (status === 'parsing') return `${file.fileName}（解析中）`;
  if (status === 'error') return `${file.fileName}（解析失败）`;
  return file.fileName;
}
</script>

<style scoped>
/* ============ 包内文件页签（横向滚动条） ============ */
.review-file-nav {
  display: flex;
  gap: 6px;
  align-items: center;
  padding: 8px clamp(12px, 2vw, 22px);
  border-bottom: 1px solid var(--line, #e4e1dc);
  background: var(--paper-1, #fffdf9);
  overflow-x: auto;
  scrollbar-width: thin;
}
.rfn-tab {
  position: relative;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  flex: 0 0 auto;
  max-width: 232px;
  height: var(--ctrl-h-sm, 28px);
  padding: 0 4px 0 0;
  border: 1px solid var(--line, #e4e1dc);
  border-radius: 3px;
  background: transparent;
  color: var(--ink-soft, #57503f);
  transition: all 0.25s var(--expo, ease);
}
.rfn-tab:hover {
  border-color: var(--gold, #ff8503);
}
.rfn-tab.is-active {
  border-color: var(--gold, #ff8503);
  background: var(--brand-faint, rgba(255, 133, 3, 0.08));
  box-shadow: inset 0 0 0 1px rgba(255, 133, 3, 0.35);
}
.rfn-select {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
  height: 100%;
  padding: 0 8px;
  border: 0;
  background: transparent;
  color: inherit;
  font-size: 11px;
  cursor: pointer;
}
.rfn-select:hover {
  color: var(--gold, #ff8503);
}
.rfn-tab.is-active .rfn-select {
  color: var(--brand-deep, #b25e00);
  font-weight: 600;
}
.rfn-name {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

/* 状态徽标（小圆点） */
.rfn-dot {
  width: 6px;
  height: 6px;
  border-radius: 99px;
  flex: 0 0 auto;
}
.rfn-dot-parsing {
  background: var(--gold, #ff8503);
  animation: rfn-pulse 1.2s ease-in-out infinite;
}
.rfn-dot-error {
  background: var(--risk, #b42318);
}
@keyframes rfn-pulse {
  0%,
  100% {
    opacity: 1;
  }
  50% {
    opacity: 0.35;
  }
}

/* 关闭当前文件（与选择按钮同级，禁止 button 嵌套 button） */
.rfn-close {
  flex: 0 0 auto;
  width: 18px;
  height: 18px;
  padding: 0;
  border: 0;
  border-radius: 2px;
  background: transparent;
  color: var(--ink-placeholder, #b8b0a0);
  font-size: 13px;
  line-height: 1;
  cursor: pointer;
}
.rfn-close:hover {
  color: var(--risk, #b42318);
  background: rgba(180, 35, 24, 0.08);
}

/* 空态 */
.rfn-empty {
  padding: 4px 2px;
  color: var(--ink-placeholder, #b8b0a0);
  font-size: 11px;
}
</style>
