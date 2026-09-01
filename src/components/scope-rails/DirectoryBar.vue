<!--
  DirectoryBar —— review 目录条变形公共组件（scope-rails 公共层）
  职责：upload-review 页专用形态（准则第六节 + 规格 §1.4）：
  文件上下份切换 + 顶部细进度条 + 章节关键帧 + 字段分组子胶囊 + 异常聚合 + 完成度徽章 + 确认 sticky footer。
  同源复用 ScopeRails 形态语言（99px 胶囊轨道 + pill + --line-gold 发丝线 + --elev-1）。
  页面只传数据、只响应事件（原则一）：本组件不感知 reviewFiles/upload-review 业务契约。
  视觉 token 唯一来源 system.css（禁止硬编码 HEX/rgba；alpha 变体仅以规格给出的 rgba 常量为准）。
  规格依据：v3/docs/ux改造/scope-rails-spec.md §1.4；动效时长见规格附录（评审 14）。
-->
<template>
  <div>
    <div class="directory-bar" :class="rootClasses">
      <!-- 顶部细进度条（3px 渐变填充 + 章节关键帧，规格 §1.4） -->
      <div
        class="db-progress"
        role="progressbar"
        :aria-valuenow="percent"
        aria-valuemin="0"
        aria-valuemax="100"
        :aria-label="`审阅进度 ${percent}%`"
      >
        <i class="db-progress-fill" :style="{ width: `${percent}%` }"></i>
        <button
          v-for="keyframe in keyframes"
          :key="keyframe.id"
          type="button"
          class="db-keyframe"
          :class="{ 'is-active': keyframe.id === activeKeyframe }"
          :style="{ left: `${clampAt(keyframe.at) * 100}%` }"
          :title="keyframe.label"
          :aria-label="`跳转到章节：${keyframe.label}`"
          @click="$emit('keyframe-click', keyframe.id)"
        >
          <i class="db-kf-dot" aria-hidden="true"></i>
          <span class="db-kf-label">{{ keyframe.label }}</span>
        </button>
      </div>

      <!-- 顶层行：包维度（packages 提供时按卡片包切换）或文件维度（◀上一份 | 第 x/n 份 · 文件名 | 下一份▶，胶囊形态同 kb-seg，pill 居中心列） -->
      <div class="db-track" role="tablist" :style="{ '--db-n': 3 }">
        <i class="db-track-pill" aria-hidden="true"></i>
        <button
          v-if="packageMode"
          type="button"
          class="db-seg db-prev"
          :disabled="packageIndex <= 0"
          aria-label="上一包"
          @click="$emit('package-prev')"
        >◀ 上一包</button>
        <button
          v-else
          type="button"
          class="db-seg db-prev"
          :disabled="index <= 0"
          aria-label="上一份"
          @click="$emit('prev')"
        >◀ 上一份</button>
        <div class="db-seg db-center" role="tab" aria-selected="true" aria-current="page">
          <template v-if="packageMode">
            <span class="db-files-count">第 {{ packageIndex + 1 }} / {{ packages.length }} 包</span>
            <span class="db-file-name" :title="currentPackageLabel">{{ currentPackageLabel }}</span>
            <span class="db-package-count">{{ currentPackageCount }} 份</span>
          </template>
          <template v-else>
            <span class="db-files-count">第 {{ index + 1 }} / {{ files.length }} 份</span>
            <span class="db-file-name" :title="currentName">{{ currentName }}</span>
            <button
              v-if="files.length > 1"
              type="button"
              class="db-close"
              aria-label="关闭当前文件"
              @click.stop="$emit('close', currentKey)"
            >×</button>
          </template>
        </div>
        <button
          v-if="packageMode"
          type="button"
          class="db-seg db-next"
          :disabled="packageIndex >= packages.length - 1"
          aria-label="下一包"
          @click="$emit('package-next')"
        >下一包 ▶</button>
        <button
          v-else
          type="button"
          class="db-seg db-next"
          :disabled="index >= files.length - 1"
          aria-label="下一份"
          @click="$emit('next')"
        >下一份 ▶</button>
      </div>

      <!-- 顶部行右端动作区：添加文件 + 撤回（回退快照）+ 完成度 + 确认审阅（收敛进顶部栏，不单开底部栏） -->
      <div class="db-actions">
        <button
          v-if="metadata"
          type="button"
          class="db-metadata-btn"
          :class="{ 'is-active': metadataActive }"
          :aria-pressed="metadataActive ? 'true' : 'false'"
          :aria-label="metadata.label || '元数据'"
          @click="$emit('metadata-click')"
        >{{ metadata.label || '元数据' }}</button>
        <button
          v-if="add"
          type="button"
          class="db-add-btn"
          :aria-label="add.label || '添加文件'"
          @click="$emit('add-file')"
        ><span class="db-add-plus" aria-hidden="true">＋</span>{{ add.label || '添加文件' }}</button>
        <button
          v-if="undo"
          type="button"
          class="db-undo-btn"
          :disabled="undo.disabled"
          :title="undo.title"
          :aria-label="undo.title"
          @click="$emit('undo', $event)"
        >↶ 撤回</button>
        <span v-if="totalCount > 0" class="db-badge db-badge-done" role="status">✓ {{ doneCount }}/{{ totalCount }}</span>
        <span v-if="pendingCount > 0" class="db-badge db-badge-pending" role="status">! {{ pendingCount }} 待确认</span>
        <button
          v-if="confirm"
          type="button"
          class="db-confirm-btn"
          :class="{ 'is-confirmed': confirmed }"
          :disabled="confirm.busy"
          @click="$emit('confirm', $event)"
        >{{ confirm.text }}</button>
        <div v-if="$slots.snapshot" class="db-snapshot"><slot name="snapshot" /></div>
      </div>

      <!-- 字段分组行（子层胶囊：编号徽章 + 异常组红点优先展开） -->
      <div v-if="groups.length" class="db-groups" role="group" :aria-label="'字段分组'">
        <button
          v-for="group in groups"
          :key="group.key"
          type="button"
          class="db-group"
          :class="groupClasses(group)"
          @click="$emit('group-click', group.key)"
        >
          <i class="db-group-no" aria-hidden="true">{{ noGlyph(group.no) }}</i>
          <span class="db-group-label">{{ group.label }}</span>
          <em v-if="group.count" class="db-group-count">{{ group.count }}</em>
          <i
            v-if="group.tone === 'risk'"
            class="db-group-dot"
            :aria-label="`有 ${group.count ?? 0} 项异常`"
          ></i>
        </button>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';

/** 目录条文件项（页面从 reviewFiles 归一化传入） */
export interface DirectoryFile {
  key: string;
  name: string;
}

/** 目录条卡片包项（顶层行按包切换：packages 提供时优先包维度，规格 §1.4 包维度扩展） */
export interface DirectoryPackage {
  key: string;
  label: string;
  /** 包内文件数（页面按 slotId/slotLabel 分组统计） */
  fileCount: number;
}

/** 目录条字段分组项（规格 §1.4 ReviewGroup；页面从 tagGroupsForTable + 异常统计构建） */
export interface DirectoryGroup {
  key: string;
  label: string;
  /** 编号徽章 ①②③… */
  no: number;
  /** 异常数（异常组专用） */
  count?: number;
  tone?: 'risk' | 'normal';
  /** 异常组优先展开（准则六 / 评审 40） */
  priorityExpand?: boolean;
}

/** 章节关键帧（页面按 document.sections offsetTop 归一化） */
export interface DirectoryKeyframe {
  id: string;
  label: string;
  /** 0..1：进度条上的横向位置 */
  at: number;
}

/** 确认区配置 */
export interface DirectoryConfirm {
  text: string;
  busy?: boolean;
}

const props = withDefaults(defineProps<{
  /** 文件列表（顶层行第 x/n 份；未提供 packages 时文件维度） */
  files: DirectoryFile[];
  /** 当前第几份（0-based） */
  index: number;
  /** 卡片包列表（提供时顶层行按「第 x/n 包 · 包名」切换，包内文件由下方文件页签选择） */
  packages?: DirectoryPackage[];
  /** 当前包下标（0-based，包维度时有效） */
  packageIndex?: number;
  /** 「添加文件」入口（缺省不渲染；点击 emit add-file，页面走既有 openFileDialog 链路） */
  add?: { label?: string } | null;
  /** 「元数据」统一入口胶囊（缺省不渲染；点击 emit metadata-click） */
  metadata?: { label?: string } | null;
  /** 元数据视图打开态（胶囊高亮） */
  metadataActive?: boolean;
  /** 字段分组子胶囊 */
  groups?: DirectoryGroup[];
  /** 阅读进度 0..1（reviewBody 滚动驱动，rAF 节流） */
  progress?: number;
  /** 章节关键帧 */
  keyframes?: DirectoryKeyframe[];
  /** 当前命中的关键帧 id（scrollspy 同步高亮） */
  activeKeyframe?: string;
  /** 完成度徽章 ✓ doneCount/totalCount */
  doneCount?: number;
  totalCount?: number;
  /** 异常待确认数（红点徽章） */
  pendingCount?: number;
  /** 确认区配置（缺省不渲染；收敛进顶部栏，不单开底部栏） */
  confirm?: DirectoryConfirm | null;
  /** 已确认态（按钮样式切换） */
  confirmed?: boolean;
  /** 撤回按钮（回退快照语义，缺省不渲染） */
  undo?: { disabled?: boolean; title?: string } | null;
  /** 吸顶（页面按 document-mode 传入） */
  sticky?: boolean;
  /** 吸顶时毛玻璃底 */
  glass?: boolean;
}>(), {
  groups: () => [],
  packages: () => [],
  packageIndex: 0,
  add: null,
  metadata: null,
  metadataActive: false,
  progress: 0,
  keyframes: () => [],
  activeKeyframe: '',
  doneCount: 0,
  totalCount: 0,
  pendingCount: 0,
  confirm: null,
  undo: null,
  confirmed: false,
  sticky: false,
  glass: true
});

defineEmits<{
  prev: [];
  next: [];
  jump: [fileKey: string];
  close: [fileKey: string];
  'package-prev': [];
  'package-next': [];
  'add-file': [];
  'metadata-click': [];
  'group-click': [groupKey: string];
  'keyframe-click': [sectionId: string];
  confirm: [event: MouseEvent];
  undo: [event: MouseEvent];
}>();

const rootClasses = computed(() => ({
  'is-sticky': props.sticky,
  'is-glass': props.glass
}));

const percent = computed(() => Math.round(Math.max(0, Math.min(1, props.progress || 0)) * 100));

const currentFile = computed<DirectoryFile | null>(() => props.files[props.index] ?? null);
const currentName = computed(() => currentFile.value?.name || '');
const currentKey = computed(() => currentFile.value?.key || '');

/** 包维度模式：packages 提供且非空时顶层行按卡片包切换（兼容既有 files 文件维度） */
const packageMode = computed(() => props.packages.length > 0);
const currentPackage = computed<DirectoryPackage | null>(() => props.packages[props.packageIndex] ?? null);
const currentPackageLabel = computed(() => currentPackage.value?.label || '');
const currentPackageCount = computed(() => currentPackage.value?.fileCount ?? 0);

function groupClasses(group: DirectoryGroup): Record<string, boolean> {
  return {
    'is-risk': group.tone === 'risk',
    'is-priority': Boolean(group.priorityExpand)
  };
}

function clampAt(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0.01, Math.min(0.99, value));
}

/** 编号徽章字形：①-⑳，超出回退纯数字（28px 圆形 --brand 底白字） */
const CIRCLED = ['①', '②', '③', '④', '⑤', '⑥', '⑦', '⑧', '⑨', '⑩', '⑪', '⑫', '⑬', '⑭', '⑮', '⑯', '⑰', '⑱', '⑲', '⑳'];

function noGlyph(no: number): string {
  return CIRCLED[Number(no) - 1] ?? String(no);
}
</script>

<style scoped>
/* ============ 容器（sticky + 毛玻璃，规格 §1.4） ============ */
.directory-bar {
  display: grid;
  gap: 8px;
  padding: 10px clamp(12px, 2vw, 22px) 8px;
  border-bottom: 1px solid var(--line);
  background: var(--paper);
}
.directory-bar.is-sticky {
  position: sticky;
  top: 0;
  z-index: var(--z-sticky);
}
.directory-bar.is-glass {
  background: var(--glass-bg);
  backdrop-filter: var(--glass-blur);
  -webkit-backdrop-filter: var(--glass-blur);
}

/* ============ 顶部细进度条（3px 渐变 + 关键帧，规格 §1.4） ============ */
.db-progress {
  position: relative;
  height: 3px;
  border-radius: 2px;
  background: rgba(255, 133, 3, .14);
  overflow: visible;
}
.db-progress-fill {
  position: absolute;
  inset: 0 auto 0 0;
  width: 0;
  border-radius: 2px;
  background: linear-gradient(90deg, var(--brand-soft), var(--brand));
  transition: width .12s linear;
}
/* 章节关键帧：dot（3px×8px 圆角小柱）+ hover label；active 变高 11px + --brand（历史册先例） */
.db-keyframe {
  position: absolute;
  top: 50%;
  display: grid;
  place-items: center;
  padding: 0;
  border: 0;
  background: transparent;
  cursor: pointer;
  transform: translate(-50%, -50%);
  transition: transform .22s cubic-bezier(.2, .8, .2, 1);
}
.db-kf-dot {
  display: block;
  width: 3px;
  height: 8px;
  border-radius: 2px;
  background: var(--line-gold);
  transition: height .22s cubic-bezier(.2, .8, .2, 1), background .22s cubic-bezier(.2, .8, .2, 1);
}
.db-keyframe:hover .db-kf-dot,
.db-keyframe.is-active .db-kf-dot {
  height: 11px;
  background: var(--brand);
}
.db-kf-label {
  position: absolute;
  top: calc(100% + 4px);
  left: 50%;
  max-width: 120px;
  padding: 2px 6px;
  border-radius: 999px;
  background: var(--paper-1);
  border: 1px solid var(--line);
  box-shadow: var(--elev-1);
  color: var(--ink-soft);
  font-size: 9px;
  letter-spacing: .04em;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  opacity: 0;
  pointer-events: none;
  transform: translateX(-50%) translateY(-2px);
  transition: opacity .18s var(--expo), transform .18s var(--expo);
}
.db-keyframe:hover .db-kf-label,
.db-keyframe.is-active .db-kf-label {
  opacity: 1;
  transform: translateX(-50%) translateY(0);
}

/* ============ 顶层行：99px 胶囊轨道 + pill（kb-seg 同源） ============ */
.db-track {
  position: relative;
  display: grid;
  grid-template-columns: repeat(var(--db-n, 3), 1fr);
  border: 1px solid var(--line);
  border-radius: 99px;
  background: var(--paper-2);
  padding: 3px;
}
.db-track-pill {
  position: absolute;
  top: 3px;
  bottom: 3px;
  left: 3px;
  width: calc((100% - 6px) / var(--db-n, 3));
  border-radius: 99px;
  background: var(--paper-1);
  border: 1px solid var(--line-gold);
  box-shadow: var(--elev-1);
  transform: translateX(100%);
  transition: transform .45s var(--expo);
  pointer-events: none;
}
.db-seg {
  position: relative;
  z-index: 1;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  height: 32px;
  min-width: 0;
  padding: 0 14px;
  border: 0;
  border-radius: 99px;
  background: transparent;
  color: var(--ink-mute);
  font-size: 12px;
  letter-spacing: .06em;
  white-space: nowrap;
  cursor: pointer;
  transition: color .18s var(--expo), background .18s var(--expo);
}
.db-seg:hover:not(:disabled) { color: var(--ink); background: rgba(42, 36, 28, .04); }
.db-seg:disabled { opacity: .38; cursor: not-allowed; }
.db-center { cursor: default; justify-content: flex-start; padding: 0 18px; color: var(--ink); }
.db-center:hover { background: transparent; }
.db-files-count {
  font-family: var(--mono);
  font-variant-numeric: tabular-nums;
  font-size: 10px;
  letter-spacing: .08em;
  color: var(--ink-mute);
  flex: 0 0 auto;
}
.db-file-name {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  font-weight: 600;
  color: var(--ink);
}
.db-package-count {
  flex: 0 0 auto;
  color: var(--ink-mute);
  font-family: var(--mono);
  font-size: 10px;
  letter-spacing: .06em;
  white-space: nowrap;
}
.db-close {
  flex: 0 0 auto;
  display: grid;
  place-items: center;
  width: 18px;
  height: 18px;
  margin-left: 2px;
  padding: 0;
  border: 0;
  border-radius: 50%;
  background: transparent;
  color: var(--ink-mute);
  font-size: 13px;
  line-height: 1;
  cursor: pointer;
  transition: color .18s var(--expo), background .18s var(--expo);
}
.db-close:hover { color: var(--risk); background: rgba(242, 75, 68, .08); }

/* ============ 顶部行动作区：添加文件 + 撤回 + 确认审阅（收敛进顶部栏，不单开底部栏，右对齐） ============ */
.db-actions {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
  justify-content: flex-end;
}
/* 添加文件入口：并入顶部操作区（页面触发既有 openFileDialog 链路，不重复实现） */
.db-add-btn {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 28px;
  padding: 0 14px;
  border: 1px solid var(--line-gold);
  border-radius: 999px;
  background: var(--brand-faint);
  color: var(--brand-deep);
  font-size: 11px;
  font-weight: 600;
  letter-spacing: .04em;
  cursor: pointer;
  transition: border-color .18s var(--expo), background .18s var(--expo), color .18s var(--expo), box-shadow .18s var(--expo);
}
.db-add-btn:hover {
  border-color: var(--brand);
  background: rgba(255, 133, 3, .14);
  color: var(--ink);
}
.db-add-plus { font-size: 12px; line-height: 1; }
/* 元数据入口胶囊：统一元数据视图入口（顶部行动作区最左，规格 §1.4 红框位） */
.db-metadata-btn {
  display: inline-flex;
  align-items: center;
  height: 28px;
  padding: 0 14px;
  border: 1px solid var(--line-gold);
  border-radius: 999px;
  background: var(--brand-faint);
  color: var(--brand-deep);
  font-size: 11px;
  font-weight: 600;
  letter-spacing: .06em;
  cursor: pointer;
  transition: border-color .18s var(--expo), background .18s var(--expo), color .18s var(--expo), box-shadow .18s var(--expo);
}
.db-metadata-btn:hover { border-color: var(--brand); color: var(--ink); background: rgba(255, 133, 3, .14); }
.db-metadata-btn.is-active {
  border-color: var(--brand);
  background: var(--brand);
  color: var(--paper-1);
  box-shadow: var(--elev-1);
}
.db-undo-btn {
  display: inline-flex;
  align-items: center;
  height: 28px;
  padding: 0 12px;
  border: 1px solid var(--line);
  border-radius: 999px;
  background: var(--paper-1);
  color: var(--ink-soft);
  font-size: 11px;
  letter-spacing: .04em;
  cursor: pointer;
  transition: border-color .18s var(--expo), color .18s var(--expo), background .18s var(--expo);
}
.db-undo-btn:hover:not(:disabled) { border-color: var(--line-gold); color: var(--ink); background: var(--brand-faint); }
.db-undo-btn:disabled { opacity: .45; cursor: not-allowed; }
.db-badge {
  display: inline-flex;
  align-items: center;
  height: 22px;
  padding: 0 10px;
  border-radius: 999px;
  font-size: 10px;
  letter-spacing: .06em;
  font-variant-numeric: tabular-nums;
}
.db-badge-done {
  color: var(--up);
  background: rgba(14, 122, 79, .08);
  border: 1px solid var(--line-gold);
}
.db-badge-pending {
  color: var(--risk);
  background: rgba(242, 75, 68, .10);
  border: 1px solid var(--line-gold);
}
.db-confirm-btn {
  display: inline-flex;
  align-items: center;
  height: 30px;
  padding: 0 18px;
  border: 1px solid var(--brand);
  border-radius: 99px;
  background: var(--brand);
  color: var(--paper-1);
  font-size: 12px;
  font-weight: 600;
  letter-spacing: .08em;
  cursor: pointer;
  transition: filter .18s var(--expo), transform .18s var(--expo), box-shadow .18s var(--expo), background .25s var(--expo);
}
.db-confirm-btn.is-confirmed {
  background: transparent;
  color: var(--up);
  border-color: var(--up);
}
.db-confirm-btn:hover:not(:disabled) {
  filter: brightness(1.08);
  transform: translateY(-1px);
  box-shadow: 0 10px 22px -14px rgba(255, 133, 3, .65);
}
.db-confirm-btn:active:not(:disabled) { transform: translateY(0) scale(.97); box-shadow: none; }
.db-snapshot { margin-left: auto; }
.db-metadata-btn { margin-right: auto; }

/* ============ 字段分组行（子层胶囊） ============ */
.db-groups {
  display: flex;
  gap: 6px;
  overflow-x: auto;
  scrollbar-width: thin;
  padding: 2px 0;
}
.db-group {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 28px;
  padding: 0 12px 0 8px;
  border: 1px solid var(--line);
  border-radius: 999px;
  background: var(--paper-1);
  color: var(--ink-soft);
  font-size: 11px;
  letter-spacing: .04em;
  white-space: nowrap;
  cursor: pointer;
  transition: border-color .18s var(--expo), background .18s var(--expo), color .18s var(--expo);
}
.db-group:hover { border-color: var(--line-gold); color: var(--ink); background: var(--brand-faint); }
.db-group.is-risk { border-color: rgba(242, 75, 68, .35); }
.db-group.is-priority { background: rgba(242, 75, 68, .06); }
.db-group-no {
  display: grid;
  place-items: center;
  width: 20px;
  height: 20px;
  border-radius: 50%;
  background: var(--brand);
  color: var(--paper-1);
  font-size: 11px;
  font-style: normal;
  line-height: 1;
}
.db-group-count {
  font-style: normal;
  font-variant-numeric: tabular-nums;
  font-size: 10px;
  color: var(--ink-mute);
}
.db-group.is-risk .db-group-count { color: var(--risk); }
/* 异常组红点（准则六 / 评审 40） */
.db-group-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--risk);
  flex: 0 0 auto;
}

/* ============ 确认区已收敛进顶部栏（db-actions 内），无独立 footer ============ */
.db-confirm-btn:disabled { opacity: .48; cursor: not-allowed; transform: none; }
.db-confirm-btn.is-confirmed {
  background: var(--paper-1);
  color: var(--brand-deep);
  border-color: var(--line-gold);
}

/* ============ 窄屏降级（规格 §1.4 / 评审 104：顶层与分组各自横滑） ============ */
@media (max-width: 900px) {
  .directory-bar { padding: 8px 10px 6px; }
  .db-track { overflow-x: auto; grid-template-columns: none; grid-auto-flow: column; }
  .db-track-pill { display: none; }
  .db-seg { flex: 0 0 auto; }
  .db-extra { gap: 6px; }
  .db-snapshot { margin-left: 0; }
}
</style>
