<!--
  SnapshotCapsule —— 快照区三态公共组件（scope-rails 公共层）
  职责：轨道右端常驻「数据从哪来、可信吗、存了吗」三态信号：
  编辑态（dirty + 自动暂存 + 恢复协议）、数据快照（来源/时间 + 版本列表对比回滚）、计算态（长任务进度）。
  形态升级自 ai-config `.save-status`（L49-57）雏形；替代各页 stage-pill / DataStateNotice / 散落 Toast 状态提示。
  规格依据：v3/docs/ux改造/scope-rails-spec.md §1.2。
  视觉 token 唯一来源 system.css；alpha 变体仅以规格给出的 rgba 常量为准，禁止硬编码其他 HEX。
-->
<template>
  <div class="snap-wrap">
    <!-- 胶囊：四态信号 + 有暂存草稿标记（不弹窗；撤回/恢复由顶部栏按钮触发） -->
    <button
      type="button"
      class="snap-capsule"
      :class="[
        `is-${status}`,
        { 'is-faded': faded, 'is-clickable': clickable, 'is-has-draft': hasDraft, 'is-with-progress': status === 'computing' }
      ]"
      role="status"
      aria-live="polite"
      :aria-label="capsuleAriaLabel"
      :aria-expanded="clickable ? versionsOpen : undefined"
      :disabled="busy"
      @click="onCapsuleClick"
    >
      <span class="snap-text">{{ text }}<em v-if="hasDraft" class="snap-draft-tag">· 有暂存草稿</em></span>
      <span v-if="detail" class="snap-detail">{{ detail }}</span>
      <span
        v-if="status === 'computing' && percent != null"
        class="snap-progress"
        role="progressbar"
        :aria-valuenow="percent"
        aria-valuemin="0"
        aria-valuemax="100"
        :aria-label="`计算进度 ${percent}%`"
      >
        <i :style="{ width: `${percent}%` }"></i>
      </span>
      <span v-if="clickable" class="snap-caret" aria-hidden="true">▾</span>
    </button>

    <!-- 版本列表浮层（数据快照对比回滚） -->
    <div
      v-if="versionsOpen"
      class="snap-pop"
      role="dialog"
      aria-label="数据快照版本列表"
    >
      <div class="snap-pop-head">
        <span class="snap-pop-title">数据快照版本</span>
        <button class="snap-close" type="button" aria-label="关闭版本列表" @click="versionsOpen = false">×</button>
      </div>
      <ul class="snap-versions">
        <li v-for="version in versions" :key="version.id" class="snap-version" :class="{ 'is-current': version.current }">
          <span class="snap-v-chip" :class="`is-${version.type}`">{{ typeLabel(version.type) }}</span>
          <span class="snap-v-label">{{ version.label }}</span>
          <span class="snap-v-time">{{ version.at }}</span>
          <span v-if="version.current" class="snap-v-current">✓ 当前</span>
          <button v-else class="mini-btn snap-v-revert" type="button" @click="onRevert(version)">回滚</button>
        </li>
      </ul>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';

export type SnapshotStatus = 'dirty' | 'saved' | 'computing' | 'info';

export interface SnapshotVersion {
  id: string;
  label: string;          // '底表版' | '演示数据版' | '人工覆盖版' | '本地配置版'
  at: string;             // 时间
  type: 'base' | 'demo' | 'override' | 'local';
  current?: boolean;
}

const props = withDefaults(defineProps<{
  /** 三态信号（页面业务驱动）：dirty / saved / computing / info */
  status?: SnapshotStatus;
  /** 主文案：'未保存修改' / '已保存' / '台账看板 · 业务数据' / 'AI 提取中' */
  text?: string;
  /** 数据快照次行：'2026-02 期 · 10:32 更新' */
  detail?: string;
  /** 计算态进度 0-100 */
  percent?: number;
  /** 数据快照版本列表（点开对比回滚） */
  versions?: SnapshotVersion[];
  /** 恢复浮层显隐（页面根据 stashedVersion !== currentVersion 驱动） */
  restoreVisible?: boolean;
  /** 导出/生成中按钮禁用 */
  busy?: boolean;
}>(), {
  status: 'info',
  text: '',
  detail: '',
  percent: undefined,
  versions: () => [],
  restoreVisible: false,
  busy: false
});

const emit = defineEmits<{
  revert: [versionId: string];
  restore: [];
  discard: [];
  confirm: [];
}>();

const TYPE_LABELS: Record<SnapshotVersion['type'], string> = {
  base: '底表版',
  demo: '演示数据版',
  override: '人工覆盖版',
  local: '本地配置版'
};

function typeLabel(type: SnapshotVersion['type']): string {
  return TYPE_LABELS[type];
}

/** 版本列表可点开条件：处于快照态（saved/info）且存在版本数据 */
const clickable = computed(() => props.versions.length > 0 && (props.status === 'saved' || props.status === 'info'));

/** 有暂存草稿标记（不弹窗：恢复/放弃由顶部栏撤回按钮与页面逻辑处理） */
const hasDraft = computed(() => props.restoreVisible);

const capsuleAriaLabel = computed(() => {
  const base = `${props.text || '数据状态'}${props.detail ? `，${props.detail}` : ''}`;
  const draft = hasDraft.value ? '，有暂存草稿可撤回' : '';
  return props.status === 'computing' && props.percent != null ? `${base}，计算进度 ${props.percent}%` : base + draft;
});

/* ---------- 版本列表浮层 ---------- */
const versionsOpen = ref(false);

function onCapsuleClick(): void {
  if (!clickable.value) return;
  versionsOpen.value = !versionsOpen.value;
}

function onRevert(version: SnapshotVersion): void {
  emit('revert', version.id);
  versionsOpen.value = false;
}

/* ---------- dirty→saved 停留 3s 淡出（规格 §1.2 动效） ---------- */
const faded = ref(false);
let fadeTimer: number | null = null;

function clearFadeTimer(): void {
  if (fadeTimer !== null) {
    clearTimeout(fadeTimer);
    fadeTimer = null;
  }
}

watch(() => props.status, (next, previous) => {
  if (next === 'saved' && previous === 'dirty') {
    // dirty → saved：停留 3s 后 .3s 淡出（计划表 setTimeout(3000) 先例）
    clearFadeTimer();
    faded.value = false;
    fadeTimer = window.setTimeout(() => {
      fadeTimer = null;
      faded.value = true;
    }, 3000);
    return;
  }
  if (next === 'saved' && previous === 'info' && faded.value) {
    // 页面从 saved 淡出态切回 info 前保持透明，避免闪烁
    return;
  }
  clearFadeTimer();
  faded.value = false;
});

/* ---------- Esc 关闭浮层 = 放弃（a11y，规格 §1.2） ---------- */
function handleKeydown(event: KeyboardEvent): void {
  if (event.key !== 'Escape') return;
  if (props.restoreVisible) {
    emit('discard');
    return;
  }
  if (versionsOpen.value) versionsOpen.value = false;
}

onMounted(() => {
  document.addEventListener('keydown', handleKeydown);
});

onBeforeUnmount(() => {
  document.removeEventListener('keydown', handleKeydown);
  clearFadeTimer();
});
</script>

<style scoped>
/* 胶囊基座：28px · pill · 11px 小字（规格 §1.2 尺寸契约） */
.snap-capsule {
  position: relative;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-height: 28px;
  padding: 2px 12px;
  border: 1px solid transparent;
  border-radius: 999px;
  background: var(--paper-2);
  color: var(--ink-soft);
  font-size: 11px;
  letter-spacing: .08em;
  line-height: 1.5;
  white-space: nowrap;
  cursor: default;
  transition: color .25s var(--expo), background .25s var(--expo), border-color .25s var(--expo), opacity .3s var(--expo);
}
.snap-capsule.is-clickable { cursor: pointer; }
.snap-capsule:disabled { opacity: .55; cursor: not-allowed; }

/* 三态 + 信息态视觉（token 唯一来源 system.css） */
.snap-capsule.is-dirty {
  color: var(--down);
  background: rgba(242, 75, 68, .10);
  border-color: var(--line-gold);
}
.snap-capsule.is-saved {
  color: var(--up);
  background: rgba(14, 122, 79, .08);
  border-color: var(--line-gold);
}
.snap-capsule.is-info { color: var(--ink-soft); background: var(--paper-2); }
.snap-capsule.is-computing { color: var(--brand-deep); background: var(--brand-faint); }

/* dirty→saved 3s 停留后 .3s 淡出（仍占位，页面随后切回 info） */
.snap-capsule.is-faded { opacity: 0; }

.snap-text { font-weight: 600; }
.snap-detail {
  font-family: var(--mono);
  font-variant-numeric: tabular-nums;
  font-size: 10px;
  color: inherit;
  opacity: .78;
}
.snap-caret { font-size: 9px; opacity: .7; }

/* 计算态细进度条：轨道 rgba(255,133,3,.14) / 填充 --brand */
.snap-capsule.is-with-progress { padding-bottom: 9px; }
.snap-progress {
  position: absolute;
  left: 12px;
  right: 12px;
  bottom: 3px;
  height: 2px;
  border-radius: 1px;
  background: rgba(255, 133, 3, .14);
  overflow: hidden;
}
.snap-progress i {
  display: block;
  height: 100%;
  background: var(--brand);
  border-radius: 1px;
  transition: width .3s linear;
}

/* ---------- 版本列表浮层（--elev-2 / --r-card） ---------- */
.snap-wrap { position: relative; display: inline-flex; }
.snap-pop {
  position: absolute;
  top: calc(100% + 8px);
  right: 0;
  z-index: var(--z-popover);
  width: min(360px, calc(100vw - 32px));
  padding: 10px;
  background: var(--paper-1);
  border: 1px solid var(--line);
  border-radius: var(--r-card);
  box-shadow: var(--elev-2);
  animation: snapIn .3s var(--expo);
}
.snap-pop-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 2px 4px 8px;
}
.snap-pop-title { font-size: 12px; font-weight: 700; color: var(--ink); letter-spacing: .04em; }
.snap-close {
  width: 22px;
  height: 22px;
  border: 0;
  border-radius: 50%;
  background: transparent;
  color: var(--ink-mute);
  font-size: 14px;
  line-height: 1;
  cursor: pointer;
  transition: background .18s ease, color .18s ease;
}
.snap-close:hover { background: rgba(42, 36, 28, .06); color: var(--ink); }
.snap-versions {
  display: grid;
  gap: 4px;
  margin: 0;
  padding: 0;
  list-style: none;
  max-height: 240px;
  overflow-y: auto;
}
.snap-version {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr) auto auto;
  align-items: center;
  gap: 8px;
  padding: 8px;
  border: 1px solid transparent;
  border-radius: 6px;
  transition: background .18s ease, border-color .18s ease;
}
.snap-version:hover { background: var(--brand-faint); }
.snap-version.is-current { border-color: rgba(14, 122, 79, .22); }

/* 类型 chip：base/demo/override/local */
.snap-v-chip {
  padding: 1px 7px;
  border-radius: 999px;
  font-size: 9px;
  letter-spacing: .06em;
  white-space: nowrap;
}
.snap-v-chip.is-base { background: var(--paper-2); color: var(--ink-soft); }
.snap-v-chip.is-demo { background: var(--brand-faint); color: var(--brand-deep); }
.snap-v-chip.is-override { background: rgba(242, 75, 68, .10); color: var(--down); }
.snap-v-chip.is-local { background: rgba(14, 122, 79, .08); color: var(--up); }

.snap-v-label {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 11px;
  color: var(--ink-2);
}
.snap-v-time {
  font-family: var(--mono);
  font-variant-numeric: tabular-nums;
  font-size: 10px;
  color: var(--ink-mute);
  white-space: nowrap;
}
.snap-v-current { color: var(--up); font-size: 10px; font-weight: 700; white-space: nowrap; }
.snap-v-revert { height: 22px; padding: 0 8px; font-size: 10px; }

/* ---------- 有暂存草稿标记（不弹窗：撤回由顶部栏按钮触发） ---------- */
.snap-draft-tag {
  font-style: normal;
  font-size: 10px;
  font-weight: 400;
  letter-spacing: .02em;
  color: var(--down);
}
.snap-capsule.is-has-draft { border-color: rgba(242, 75, 68, .35); }
</style>
