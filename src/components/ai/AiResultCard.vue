<template>
  <section
    class="ai-result-card"
    :class="[`arc-${variant}`, `arc-stage-${stage.kind}`]"
    :data-result-id="resultId"
    :data-component-key="componentKey"
  >
    <!-- idle：无内容（不渲染任何状态指示） -->
    <div v-if="stage.kind === 'idle'" class="arc-idle" aria-hidden="true"></div>

    <!-- loading：请求发出，无内容。防伪 §3.5.1：streamed=false 时禁止「流式/生成中」文案。 -->
    <div v-else-if="stage.kind === 'loading'" class="arc-loading" role="status">
      <span class="arc-spinner" aria-hidden="true"></span>
      <span class="arc-loading-text">{{ loadingText }}</span>
    </div>

    <!-- error：展示错误 + 重试入口（stage.retryable 或 props.retryable） -->
    <div v-else-if="stage.kind === 'error'" class="arc-error" role="alert">
      <p class="arc-error-msg">{{ stage.message || '生成失败' }}</p>
      <button
        v-if="stage.retryable || retryable"
        class="soft-btn arc-retry"
        type="button"
        @click="emitRetry"
      >
        重试
      </button>
    </div>

    <!-- streaming / done：内容渲染 -->
    <template v-else>
      <!-- 头部：标题（防伪 §3.5.3：origin=rule 时不得以「AI」开头）+ 来源徽标（§2.2） -->
      <header v-if="title || badgeInfo" class="arc-head">
        <h3 v-if="safeTitle" class="arc-title">{{ safeTitle }}</h3>
        <span
          v-if="badgeInfo"
          class="arc-badge"
          :class="`is-${badgeInfo.origin}`"
          :aria-label="badgeInfo.label"
          :title="badgeDetail || badgeInfo.label"
        >
          {{ badgeInfo.label }}
        </span>
      </header>

      <!-- 内容区（契约 §3.7.5）：
           未知 variant / 结构非法 → 「不支持的内容类型」占位（宁缺毋伪装，不崩溃）；
           done 空内容 → 「无内容」占位（P2）；标题/来源徽标/证据照常渲染。 -->
      <div v-if="resolvedKindInvalid" class="arc-invalid" role="alert">
        <p class="arc-invalid-msg">不支持的内容类型（数据来源异常）</p>
      </div>

      <div v-else-if="showEmptyPlaceholder" class="arc-empty" role="note">
        <p class="arc-empty-msg">无内容</p>
      </div>

      <template v-else-if="!contentEmpty">
      <!-- 内容（按变体渲染，§3.6） -->
      <div v-if="variant === 'card'" class="arc-card">
        <div v-if="verdict" class="arc-verdict" :class="`is-${verdict.tone}`">
          <span class="arc-verdict-status">{{ verdict.status }}</span>
          <span class="arc-verdict-label">{{ verdict.label }}</span>
        </div>
        <p v-if="summary" class="arc-summary">{{ summary }}</p>
        <ul v-if="items && items.length" class="arc-items">
          <li
            v-for="item in items"
            :key="item.id"
            class="arc-item"
            :class="`is-${item.level ?? 'info'}`"
          >
            <span class="arc-item-level">{{ itemLevelLabel(item.level) }}</span>
            <div class="arc-item-main">
              <h4 class="arc-item-title">{{ item.title }}</h4>
              <p class="arc-item-text">{{ item.text }}</p>
              <p v-if="item.action" class="arc-item-action">建议：{{ item.action }}</p>
              <p v-if="item.ref || item.quote" class="arc-item-ref">{{ item.ref || item.quote }}</p>
            </div>
          </li>
        </ul>
      </div>

      <div v-else-if="variant === 'band'" class="arc-band">
        <template v-if="!editing">
          <p class="arc-band-text">{{ summary }}</p>
          <div v-if="editable" class="arc-band-meta">
            <button class="mini-btn arc-band-edit-btn" type="button" @click="startEdit">编辑</button>
            <span class="arc-band-hint">编辑后需重新确认</span>
          </div>
        </template>
        <template v-else>
          <textarea v-model="editText" class="arc-band-edit" rows="2"></textarea>
          <div class="arc-band-actions">
            <button class="ghost-btn" type="button" @click="editing = false">取消</button>
            <button class="soft-btn" type="button" @click="commitEdit">保存</button>
          </div>
        </template>
      </div>

      <div v-else-if="variant === 'field'" class="arc-fields">
        <div
          v-for="field in fields"
          :key="field.fieldId"
          class="arc-field"
          :class="{ 'is-review': field.needsReview, 'is-low': isLowConfidence(field) }"
        >
          <div class="arc-field-top">
            <span class="arc-field-label">{{ field.label }}</span>
            <span v-if="field.needsReview" class="arc-field-badge is-review" role="status">待人工复核</span>
            <span v-if="isLowConfidence(field)" class="arc-field-badge is-low">低置信</span>
          </div>
          <div class="arc-field-value-row">
            <span class="arc-field-value">{{ field.value }}</span>
            <span
              v-if="field.normalizedValue && field.normalizedValue !== field.value"
              class="arc-field-normalized"
            >
              {{ field.normalizedValue }}
            </span>
            <span v-if="field.confidence != null" class="arc-field-confidence">
              {{ (field.confidence * 100).toFixed(0) }}%
            </span>
            <button
              v-if="field.editable"
              class="mini-btn arc-field-edit"
              type="button"
              @click="startFieldEdit(field)"
            >
              修订
            </button>
          </div>
          <!-- 字段级证据（契约 §3.4）：ai/hybrid 无证据 → 无依据占位 -->
          <ul v-if="field.evidence.length" class="arc-evidence arc-evidence-inline">
            <li v-for="ev in field.evidence" :key="ev.id" class="arc-evidence-item">
              <button
                v-if="ev.refId || ev.location"
                type="button"
                class="arc-evidence-jump"
                :class="{ 'is-approx': !ev.refId }"
                @click="jumpToEvidence(ev)"
              >
                <span class="arc-evidence-kind">{{ evidenceKindLabel(ev.kind) }}</span>
                <span class="arc-evidence-text">{{ ev.text }}</span>
                <span v-if="!ev.refId" class="arc-evidence-approx">近似定位</span>
              </button>
              <div v-else class="arc-evidence-static">
                <span class="arc-evidence-kind">{{ evidenceKindLabel(ev.kind) }}</span>
                <span class="arc-evidence-text">{{ ev.text }}</span>
              </div>
            </li>
          </ul>
          <p v-else-if="fieldNeedsEvidence(field)" class="arc-no-evidence" role="note">无依据</p>
          <!-- 字段人工修订（editable） -->
          <div v-if="fieldEditingId === field.fieldId" class="arc-field-editbox">
            <input v-model="fieldEditValue" class="arc-field-input" />
            <div class="arc-field-edit-actions">
              <button class="ghost-btn" type="button" @click="fieldEditingId = ''">取消</button>
              <button class="soft-btn" type="button" @click="commitFieldEdit">保存</button>
            </div>
          </div>
        </div>
      </div>

      <div v-else-if="variant === 'report' && report" class="arc-report">
        <p v-if="report.instruction" class="arc-report-instruction">要求：{{ report.instruction }}</p>
        <p v-if="report.diffSummary" class="arc-report-diff">{{ report.diffSummary }}</p>
        <div class="arc-report-cols">
          <div class="arc-report-col">
            <h4 class="arc-report-col-title">底稿</h4>
            <pre class="arc-report-pre">{{ report.baseText }}</pre>
          </div>
          <div class="arc-report-col is-draft">
            <h4 class="arc-report-col-title">草案</h4>
            <pre class="arc-report-pre">{{ report.draftText }}</pre>
          </div>
        </div>
        <!-- 报告草案：采纳 = confirm 事件；未采纳前不写 Store（契约 §3.6 report） -->
        <div class="arc-report-actions">
          <button class="ghost-btn" type="button" @click="rejectReport">拒绝</button>
          <button class="primary-btn" type="button" @click="acceptReport">采纳</button>
        </div>
      </div>

      <div v-else-if="variant === 'chat'" class="arc-chat">
        <p v-if="summary" class="arc-chat-text">{{ summary }}</p>
        <!-- 操作候选：确认由 AiConfirmationGate(bot-card) 承载，卡片内不重复按钮（§3.6 chat） -->
        <div v-if="chatAction" class="arc-chat-action">
          <span class="arc-chat-action-id">{{ chatAction.actionId }}</span>
          <p class="arc-chat-action-desc">{{ chatAction.description }}</p>
        </div>
      </div>

      <div v-else-if="variant === 'opinion'" class="arc-opinion">
        <span
          v-if="opinion"
          class="arc-opinion-type"
          :class="`is-${opinion.type}`"
        >
          {{ opinionTypeLabel(opinion.type) }}
        </span>
        <p class="arc-opinion-text">{{ opinion?.text ?? summary }}</p>
      </div>
      </template>

      <!-- 证据（非 field 变体；field 变体由字段级证据各自承载；非法 content 不渲染证据） -->
      <template v-if="variant !== 'field' && !resolvedKindInvalid">
        <ul v-if="evidenceList.length" class="arc-evidence" aria-label="证据列表">
          <li v-for="ev in evidenceList" :key="ev.id" class="arc-evidence-item">
            <button
              v-if="ev.refId || ev.location"
              type="button"
              class="arc-evidence-jump"
              :class="{ 'is-approx': !ev.refId }"
              @click="jumpToEvidence(ev)"
            >
              <span class="arc-evidence-kind">{{ evidenceKindLabel(ev.kind) }}</span>
              <span class="arc-evidence-text">{{ ev.text }}</span>
              <span v-if="ev.location" class="arc-evidence-loc">{{ ev.location }}</span>
              <span v-if="!ev.refId" class="arc-evidence-approx">近似定位</span>
            </button>
            <div v-else class="arc-evidence-static">
              <span class="arc-evidence-kind">{{ evidenceKindLabel(ev.kind) }}</span>
              <span class="arc-evidence-text">{{ ev.text }}</span>
            </div>
          </li>
        </ul>
        <!-- ai/hybrid 结论必须有 evidence：缺失时渲染「无依据」占位（契约 §3.4） -->
        <p v-else-if="noEvidence" class="arc-no-evidence" role="note">
          无依据（该结论暂无可定位的原文依据）
        </p>
      </template>

      <!-- streaming 指示器：防伪 §3.5.1——streamed=true 才可显示「流式生成」文案；
           streamed=false 仅纯视觉光标（打字机 ≠ 流式）。 -->
      <div
        v-if="stage.kind === 'streaming'"
        class="arc-streaming"
        :class="{ 'is-real': provenance.streamed }"
        role="status"
      >
        <span v-if="provenance.streamed" class="arc-streaming-text">流式生成中…</span>
        <span v-else class="arc-cursor" aria-hidden="true"></span>
      </div>

      <!-- gate 状态只读标签（done；§3.3/§4.3）。确认/拒绝/回滚交互由 AiConfirmationGate 承载，
           卡片内不重复按钮（契约 §3.6 chat 同语义）。 -->
      <div
        v-if="stage.kind === 'done' && stage.gate !== 'none'"
        class="arc-gate"
        :class="`is-${stage.gate}`"
        role="status"
      >
        {{ gateLabel(stage.gate) }}
      </div>
    </template>
  </section>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import {
  contentMatchesVariant,
  deriveDefaultProvenanceLabel,
  isAiResultContent,
  legacyPropsToContent
} from '../../types/ai-result';
import type {
  AiConfirmPayload,
  AiEvidence,
  AiFieldValue,
  AiGateState,
  AiResultCardProps,
  AiResultContent,
  AiResultItem,
  ResultOrigin
} from '../../types/ai-result';

/**
 * AiResultCard（契约 §3）。
 *
 * 职责边界（§3.1）：渲染一份 AI/规则/混合结果的「单一展示单元」——结论、证据、来源、
 * 可编辑值（field 变体）、操作入口。确认/重试等操作通过事件上抛由宿主处理，组件不直接落库。
 *
 * 防伪（§2.2/§3.5）：来源由 provenance.origin 决定并强制展示；rule/mock 一律禁止「AI」字样
 * （含 aria-label/title）；打字机动画不得标记为流式。
 */

/** 合法来源枚举（契约 §2.1）：未知来源不渲染任何徽标（宁缺毋伪装，§2.2）。 */
const VALID_ORIGINS: readonly ResultOrigin[] = ['rule', 'mock', 'ai', 'hybrid', 'human'];

const props = withDefaults(defineProps<AiResultCardProps>(), {
  items: () => [],
  fields: () => [],
  evidence: () => [],
  lowConfidenceThreshold: 0.6,
  retryable: false,
  editable: false
});

/* =======================================================================
 * 统一内容消费（契约 §3.7）
 *
 * 优先级（§3.7.5/§3.7.6）：
 * 1. props.content 存在且经 isAiResultContent + contentMatchesVariant 校验通过 → 以 content 为准；
 *    同时提供 legacy 平铺字段 → console.warn（P2，提示宿主收敛）。
 * 2. content.variant !== props.variant（宿主 bug）→ 忽略 content + console.error，legacy 照常渲染。
 * 3. content 结构非法（未知 variant / 缺必填载体）→ 拒绝渲染 content + console.error，
 *    渲染「不支持的内容类型」占位（宁缺毋伪装，不崩溃）。
 * 4. content 缺失 → legacyPropsToContent 折叠 legacy 字段过渡（§3.7.6 向后兼容）。
 *
 * 组件只消费 AiResultContent，不感知任何业务模型（§3.7.4）；业务数据回流（确认/重试/证据跳转）
 * 仍经事件上抛由宿主处理，本层不改变。
 * ======================================================================= */

type ResolvedContent =
  | { kind: 'content'; content: AiResultContent }
  | { kind: 'legacy'; content: AiResultContent | null }
  | { kind: 'invalid' };

/** legacy 平铺字段是否有实际内容（空数组视为未提供——withDefaults 默认值不触发告警）。 */
function hasLegacyContent(p: AiResultCardProps): boolean {
  return (
    p.title !== undefined ||
    p.summary !== undefined ||
    p.verdict !== undefined ||
    p.chatAction !== undefined ||
    p.opinion !== undefined ||
    p.report !== undefined ||
    (p.items?.length ?? 0) > 0 ||
    (p.fields?.length ?? 0) > 0 ||
    (p.evidence?.length ?? 0) > 0
  );
}

const resolved = computed<ResolvedContent>(() => {
  const provided = props.content;
  if (provided !== undefined) {
    // 运行时守卫：持久化/后端恢复数据容错（契约 §3.7.5「未知 variant」判定）。
    if (!isAiResultContent(provided)) {
      console.error(
        '[AiResultCard] content 结构非法（未知 variant / 缺必填载体），拒绝渲染（契约 §3.7.5）'
      );
      return { kind: 'invalid' };
    }
    // 内容判别与渲染形态一致性（契约 §3.7.5「不匹配内容」判定）。
    if (!contentMatchesVariant(provided, props.variant)) {
      console.error(
        `[AiResultCard] content.variant=${provided.variant} 与 props.variant=${props.variant} 不匹配，已忽略 content（契约 §3.7.5）`
      );
      return { kind: 'legacy', content: legacyPropsToContent(props.variant, props) };
    }
    // content 优先；同时提供 legacy → 告警提示宿主收敛（契约 §3.7.6 P2）。
    if (hasLegacyContent(props)) {
      console.warn(
        '[AiResultCard] 同时提供 content 与 legacy 平铺字段，以 content 为准（契约 §3.7.6 P2）'
      );
    }
    return { kind: 'content', content: provided };
  }
  // content 缺失 → legacy 过渡归一化（契约 §3.7.6）。
  return { kind: 'legacy', content: legacyPropsToContent(props.variant, props) };
});

/** content 结构非法（未知 variant / 缺必填载体）→ 渲染「不支持的内容类型」占位。 */
const resolvedKindInvalid = computed(() => resolved.value.kind === 'invalid');

/** 合并后的有效内容（content 或 legacy 折叠；invalid 时为 null）。 */
const content = computed<AiResultContent | null>(() =>
  resolved.value.kind === 'invalid' ? null : resolved.value.content
);

/* ---------- 由合并内容派生各变体展示数据（§3.7.3 统一字段） ---------- */

// 跨 variant 公共字段（契约 §3.7.3）：title 仅 card/band/chat、summary 仅 card/band/chat/opinion、
// evidence 仅 card/band/chat（field/report/opinion 由各自字段承载，类型上无 Base 字段）。
// 用 in 窄化判别联合，避免对无该字段的变体（field/report/opinion）访问报错。
const title = computed(() => {
  const c = content.value;
  return c && 'title' in c ? (c.title ?? '') : '';
});
const summary = computed(() => {
  const c = content.value;
  return c && 'summary' in c ? c.summary : undefined;
});
const verdict = computed(() =>
  content.value?.variant === 'card' ? content.value.verdict : undefined
);
const items = computed<AiResultItem[]>(() =>
  content.value?.variant === 'card' ? (content.value.items ?? []) : []
);
const fields = computed<AiFieldValue[]>(() =>
  content.value?.variant === 'field' ? (content.value.fields ?? []) : []
);
const report = computed(() =>
  content.value?.variant === 'report' ? content.value.report : undefined
);
const chatAction = computed(() =>
  content.value?.variant === 'chat' ? content.value.chatAction : undefined
);
const opinion = computed(() =>
  content.value?.variant === 'opinion' ? content.value.opinion : undefined
);
const evidenceList = computed(() => {
  const c = content.value;
  return c && 'evidence' in c ? (c.evidence ?? []) : [];
});
const lowThreshold = computed(() =>
  content.value?.variant === 'field'
    ? (content.value.lowConfidenceThreshold ?? 0.6)
    : 0.6
);

/**
 * 空内容判定（契约 §3.7.5）：content 缺失，或其 variant 核心字段全空
 * （card 无 verdict/summary/items、band 无 summary、field 无 fields、report 无 report、
 *  chat 无 summary/chatAction、opinion 无 opinion/summary）。
 */
function isEmptyContent(c: AiResultContent | null): boolean {
  if (!c) return true;
  switch (c.variant) {
    case 'card':
      return !c.verdict && !c.summary && !(c.items && c.items.length > 0);
    case 'band':
      return !c.summary;
    case 'field':
      return !c.fields || c.fields.length === 0;
    case 'report':
      return !c.report;
    case 'chat':
      return !c.summary && !c.chatAction;
    case 'opinion':
      return !c.opinion && !c.summary;
  }
}

const contentEmpty = computed(() => isEmptyContent(content.value));

/** done 时空内容 → 渲染「无内容」占位（契约 §3.7.5）；idle/loading/streaming 不占位。 */
const showEmptyPlaceholder = computed(
  () => !resolvedKindInvalid.value && props.stage.kind === 'done' && contentEmpty.value
);

watch(
  showEmptyPlaceholder,
  (empty) => {
    if (empty) {
      console.warn(
        `[AiResultCard] ${props.resultId}: done 状态内容为空，渲染「无内容」占位（契约 §3.7.5 P2）`
      );
    }
  },
  { immediate: true }
);

/* ---------------- 来源徽标（契约 §2.2 防伪） ---------------- */

const badgeInfo = computed<{ origin: ResultOrigin; label: string } | null>(() => {
  const o = props.provenance.origin;
  if (!o || !(VALID_ORIGINS as readonly string[]).includes(o)) {
    console.warn('[AiResultCard] 未知来源 origin，不渲染任何徽标（宁缺毋伪装，契约 §2.2）');
    return null;
  }
  // 防伪 §3.5.2：rule/mock 的自定义 label 若含「AI」字样 → 一律回退安全默认标签
  // （宁缺毋伪装），不得渲染到 text/aria-label/title，同时保留开发告警。
  const custom = props.provenance.label;
  if ((o === 'rule' || o === 'mock') && custom && custom.includes('AI')) {
    console.warn(
      `[AiResultCard] origin=${o} 的自定义 label 含「AI」字样，已回退安全默认标签（契约 §3.5.2）`
    );
    return { origin: o, label: deriveDefaultProvenanceLabel(o) };
  }
  return { origin: o, label: custom ?? deriveDefaultProvenanceLabel(o) };
});

/**
 * 安全标题（防伪 §3.5.3）：origin=rule/mock 时标题不得以「AI」开头，
 * 违规时去除前缀后再输出到真实 DOM（如「AI 复核意见」→「复核意见」），并保留开发告警。
 */
const safeTitle = computed(() => {
  const t = title.value;
  if (!t) return '';
  const o = props.provenance.origin;
  if ((o === 'rule' || o === 'mock') && /^AI/.test(t.trim())) {
    console.warn(
      '[AiResultCard] origin=rule/mock 时标题不得以「AI」开头，已去除前缀（契约 §3.5.3）'
    );
    return t.trim().replace(/^AI/, '').trim();
  }
  return t;
});

/** 徽标 title 提示：hybrid 来源构成 / rule、mock 的「非 AI 生成」说明（§2.1 detail）。 */
const badgeDetail = computed(() => props.provenance.detail);

/* ---------------- loading 文案（防伪 §3.5.1） ---------------- */

const loadingText = computed(() =>
  props.provenance.streamed ? '正在流式生成…' : '加载中…'
);

/* ---------------- 证据（契约 §3.4） ---------------- */

/**
 * ai/hybrid 结论必须有 evidence：缺失时渲染「无依据」占位并记 P1 警告。
 * field 变体由字段级 evidence 各自判定（见 fieldNeedsEvidence），不在此占位。
 */
const noEvidence = computed(() => {
  if (props.variant === 'field') return false;
  if (props.stage.kind !== 'done' && props.stage.kind !== 'streaming') return false;
  if (props.provenance.origin !== 'ai' && props.provenance.origin !== 'hybrid') return false;
  return evidenceList.value.length === 0;
});

/** field 变体：仅 ai/hybrid 来源且字段无证据 → 无依据占位。 */
function fieldNeedsEvidence(field: AiFieldValue): boolean {
  const o = props.provenance.origin;
  if (o !== 'ai' && o !== 'hybrid') return false;
  return field.evidence.length === 0;
}

/** 低置信判定（field 默认阈值 0.6，契约 §3.2 lowConfidenceThreshold）。 */
function isLowConfidence(field: AiFieldValue): boolean {
  return field.confidence != null && field.confidence < lowThreshold.value;
}

function evidenceKindLabel(kind: AiEvidence['kind']): string {
  const map: Record<AiEvidence['kind'], string> = {
    quote: '原文引用',
    ref: '条款引用',
    source: '数据来源',
    calculation: '计算依据',
    annotation: '批注'
  };
  return map[kind];
}

function itemLevelLabel(level: 'info' | 'warn' | 'error' | undefined): string {
  const map: Record<'info' | 'warn' | 'error', string> = { info: '提示', warn: '风险', error: '问题' };
  return level ? map[level] : map.info;
}

function opinionTypeLabel(type: 'approve' | 'adjust' | 'return'): string {
  const map: Record<'approve' | 'adjust' | 'return', string> = {
    approve: '建议通过',
    adjust: '建议调整',
    return: '退回修改'
  };
  return map[type];
}

/** gate 状态只读文案（§3.2 八态一一对应，无遗漏态）。 */
function gateLabel(gate: AiGateState): string {
  const map: Record<AiGateState, string> = {
    none: '',
    pending: '待确认',
    confirming: '确认中',
    confirmed: '已确认',
    rejected: '已拒绝',
    stale: '数据已更新，需重新生成',
    failed: '确认失败',
    'rolled-back': '已回滚'
  };
  return map[gate];
}

/* ---------------- 事件上抛（不直接落库，契约 §3.1） ---------------- */

function jumpToEvidence(ev: AiEvidence): void {
  props.onEvidenceJump?.(ev);
}

function emitRetry(): void {
  props.onRetry?.();
}

/* ---------------- band 编辑（editable；编辑后宿主置 gate=pending 重新确认） ---------------- */

const editing = ref(false);
const editText = ref('');

function startEdit(): void {
  editText.value = summary.value ?? '';
  editing.value = true;
}

function commitEdit(): void {
  props.onEditCommit?.(editText.value);
  editing.value = false;
}

/* ---------------- field 修订（editable 字段；保存后宿主更新值并重新确认） ---------------- */

const fieldEditingId = ref('');
const fieldEditValue = ref('');

function startFieldEdit(field: AiFieldValue): void {
  fieldEditingId.value = field.fieldId;
  fieldEditValue.value = field.value;
}

function commitFieldEdit(): void {
  props.onEditCommit?.(fieldEditValue.value);
  fieldEditingId.value = '';
}

/* ---------------- report 采纳/拒绝（契约 §3.6：采纳 = confirm 事件，未采纳前不写 Store） ---------------- */

let idSeq = 0;
function nextConfirmationId(prefix: string): string {
  idSeq += 1;
  return `${prefix}-${Date.now().toString(36)}-${idSeq}`;
}

function acceptReport(): void {
  const r = report.value;
  if (!r) return;
  const payload: AiConfirmPayload = {
    resultId: props.resultId,
    confirmationId: nextConfirmationId('arc'),
    before: r.baseText,
    after: r.draftText,
    basedOnRevision: props.provenance.basedOnRevision
  };
  props.onConfirm?.(payload);
}

function rejectReport(): void {
  props.onReject?.('报告草案不采纳');
}

/* ---------------- 事件上抛（不直接落库，契约 §3.1） ---------------- */

watch(
  noEvidence,
  (missing) => {
    if (missing) {
      console.warn(`[AiResultCard] ${props.resultId}: ai/hybrid 结论缺少 evidence（契约 §3.4 P1）`);
    }
  },
  { immediate: true }
);
</script>

<style scoped>
/* ================= AiResultCard：结果展示单元（契约 §3） ================= */
.ai-result-card {
  border: 1px solid var(--line);
  border-radius: var(--r-ctrl);
  background: var(--paper-1);
  color: var(--ink);
  font-size: 12px;
  line-height: 1.7;
}

.arc-head {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 10px 14px 6px;
}

.arc-title {
  margin: 0;
  font-family: var(--serif);
  font-size: 14px;
  letter-spacing: .04em;
}

/* 来源徽标（契约 §2.2 视觉基调） */
.arc-badge {
  flex: 0 0 auto;
  display: inline-flex;
  align-items: center;
  height: 20px;
  padding: 0 8px;
  border-radius: var(--r-pill);
  font-family: var(--mono);
  font-size: 10px;
  letter-spacing: .08em;
}

.arc-badge.is-rule {
  color: var(--ink-soft);
  border: 1px solid var(--line);
  background: var(--paper-2);
}

.arc-badge.is-mock {
  color: var(--ink-mute);
  border: 1px dashed var(--line-strong);
  background: transparent;
}

.arc-badge.is-ai {
  color: #fff;
  border: 1px solid var(--brand);
  background: linear-gradient(135deg, var(--brand-soft), var(--brand));
}

.arc-badge.is-hybrid {
  color: var(--brand-deep);
  border: 1px solid var(--line-gold);
  background: linear-gradient(135deg, rgba(255, 182, 10, .18), rgba(255, 133, 3, .12));
}

.arc-badge.is-human {
  color: var(--ink-soft);
  border: 1px solid var(--line-strong);
  background: var(--paper-2);
}

/* ---------------- 状态：loading / error / idle ---------------- */
.arc-loading {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 12px 14px;
  color: var(--ink-mute);
}

.arc-spinner {
  width: 12px;
  height: 12px;
  border: 2px solid var(--line);
  border-top-color: var(--brand);
  border-radius: 50%;
  animation: arc-spin .7s linear infinite;
}

@keyframes arc-spin {
  to { transform: rotate(360deg); }
}

.arc-error {
  display: grid;
  gap: 8px;
  padding: 12px 14px;
}

.arc-error-msg {
  margin: 0;
  font-size: 12px;
  color: var(--risk);
}

.arc-idle {
  min-height: 24px;
}

/* ---------------- 内容：card ---------------- */
.arc-card {
  padding: 6px 14px 10px;
  display: grid;
  gap: 8px;
}

.arc-verdict {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  align-self: flex-start;
  padding: 4px 10px;
  border-radius: 2px;
  font-size: 12px;
  font-weight: 600;
}

.arc-verdict.is-pass { color: var(--up); background: rgba(14, 122, 79, .08); }
.arc-verdict.is-warn { color: var(--brand-deep); background: var(--brand-faint); }
.arc-verdict.is-reject { color: var(--risk); background: rgba(242, 75, 68, .08); }
.arc-verdict.is-neutral { color: var(--ink-soft); background: var(--paper-2); }

.arc-verdict-status {
  font-family: var(--mono);
  font-size: 10px;
  letter-spacing: .08em;
}

.arc-summary {
  margin: 0;
  color: var(--ink-2);
  font-size: 12.5px;
  line-height: 1.8;
}

.arc-items {
  margin: 0;
  padding: 0;
  list-style: none;
  display: grid;
  gap: 6px;
}

.arc-item {
  display: flex;
  gap: 8px;
  padding: 8px 10px;
  border: 1px solid var(--line);
  border-radius: 2px;
  background: var(--paper-1);
}

.arc-item.is-warn { border-color: var(--line-gold); }
.arc-item.is-error { border-color: rgba(242, 75, 68, .35); }

.arc-item-level {
  flex: 0 0 auto;
  height: 18px;
  padding: 0 6px;
  border-radius: 2px;
  font-family: var(--mono);
  font-size: 9px;
  line-height: 18px;
  letter-spacing: .08em;
}

.arc-item.is-info .arc-item-level { color: var(--ink-soft); background: var(--paper-2); }
.arc-item.is-warn .arc-item-level { color: var(--brand-deep); background: var(--brand-faint); }
.arc-item.is-error .arc-item-level { color: #fff; background: var(--risk); }

.arc-item-main { min-width: 0; }

.arc-item-title {
  margin: 0;
  font-size: 12px;
  font-weight: 600;
  color: var(--ink);
}

.arc-item-text {
  margin: 2px 0 0;
  font-size: 12px;
  color: var(--ink-2);
}

.arc-item-action {
  margin: 4px 0 0;
  font-size: 11px;
  color: var(--brand-deep);
}

.arc-item-ref {
  margin: 4px 0 0;
  font-size: 11px;
  color: var(--ink-mute);
  font-family: var(--mono);
}

/* ---------------- 内容：band ---------------- */
.arc-band {
  padding: 8px 14px 10px;
  display: grid;
  gap: 8px;
}

.arc-band-text {
  margin: 0;
  font-size: 13px;
  color: var(--ink);
  line-height: 1.8;
}

.arc-band-meta {
  display: flex;
  align-items: center;
  gap: 8px;
}

.arc-band-hint {
  font-size: 10px;
  color: var(--ink-mute);
}

.arc-band-edit {
  width: 100%;
  box-sizing: border-box;
  padding: 6px 8px;
  border: 1px solid var(--line);
  border-radius: 2px;
  background: var(--paper-1);
  color: var(--ink);
  font-size: 12px;
  resize: vertical;
}

.arc-band-edit:focus {
  outline: none;
  border-color: var(--gold);
}

.arc-band-actions {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
}

/* ---------------- 内容：field ---------------- */
.arc-fields {
  padding: 6px 14px 10px;
  display: grid;
  gap: 8px;
}

.arc-field {
  display: grid;
  gap: 4px;
  padding: 8px 10px;
  border: 1px solid var(--line);
  border-radius: 2px;
}

.arc-field.is-review { border-color: var(--line-gold); background: rgba(255, 133, 3, .04); }
.arc-field.is-low { border-color: rgba(242, 75, 68, .3); }

.arc-field-top {
  display: flex;
  align-items: center;
  gap: 6px;
}

.arc-field-label {
  font-size: 11px;
  color: var(--ink-mute);
}

.arc-field-badge {
  height: 16px;
  padding: 0 6px;
  border-radius: var(--r-pill);
  font-family: var(--mono);
  font-size: 9px;
  line-height: 16px;
  letter-spacing: .06em;
}

.arc-field-badge.is-review {
  color: var(--brand-deep);
  border: 1px solid var(--line-gold);
  background: var(--brand-faint);
}

.arc-field-badge.is-low {
  color: var(--risk);
  border: 1px solid rgba(242, 75, 68, .3);
  background: rgba(242, 75, 68, .06);
}

.arc-field-value-row {
  display: flex;
  align-items: center;
  gap: 8px;
}

.arc-field-value {
  font-size: 13px;
  font-weight: 600;
  color: var(--ink);
}

.arc-field-normalized {
  font-size: 11px;
  color: var(--ink-mute);
  font-family: var(--mono);
}

.arc-field-confidence {
  font-size: 10px;
  color: var(--ink-mute);
  font-family: var(--mono);
}

.arc-field-editbox {
  display: grid;
  gap: 6px;
}

.arc-field-input {
  width: 100%;
  box-sizing: border-box;
  padding: 6px 8px;
  border: 1px solid var(--line);
  border-radius: 2px;
  background: var(--paper-1);
  color: var(--ink);
  font-size: 12px;
}

.arc-field-input:focus {
  outline: none;
  border-color: var(--gold);
}

.arc-field-edit-actions {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
}

/* ---------------- 内容：report ---------------- */
.arc-report {
  padding: 6px 14px 10px;
  display: grid;
  gap: 8px;
}

.arc-report-instruction,
.arc-report-diff {
  margin: 0;
  font-size: 11px;
  color: var(--brand-deep);
  background: var(--brand-faint);
  border: 1px dashed var(--line-gold);
  border-radius: 2px;
  padding: 6px 8px;
}

.arc-report-cols {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 8px;
}

.arc-report-col {
  border: 1px solid var(--line);
  border-radius: 2px;
  padding: 8px;
  min-width: 0;
}

.arc-report-col.is-draft {
  border-color: var(--line-gold);
  background: rgba(255, 133, 3, .04);
}

.arc-report-col-title {
  margin: 0 0 4px;
  font-size: 10px;
  letter-spacing: .1em;
  color: var(--ink-mute);
}

.arc-report-pre {
  margin: 0;
  white-space: pre-wrap;
  word-break: break-word;
  font-family: var(--mono);
  font-size: 11.5px;
  line-height: 1.8;
  color: var(--ink-2);
}

.arc-report-actions {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
}

/* ---------------- 内容：chat / opinion ---------------- */
.arc-chat,
.arc-opinion {
  padding: 6px 14px 10px;
  display: grid;
  gap: 6px;
}

.arc-chat-text,
.arc-opinion-text {
  margin: 0;
  font-size: 12.5px;
  color: var(--ink-2);
  line-height: 1.8;
}

.arc-chat-action {
  padding: 8px 10px;
  border: 1px dashed var(--line-gold);
  border-radius: 2px;
  background: var(--brand-faint);
}

.arc-chat-action-id {
  display: inline-block;
  font-family: var(--mono);
  font-size: 9px;
  letter-spacing: .1em;
  color: var(--brand-deep);
  background: rgba(255, 182, 10, .2);
  padding: 1px 6px;
  border-radius: 2px;
}

.arc-chat-action-desc {
  margin: 4px 0 0;
  font-size: 11.5px;
  color: var(--ink-2);
}

.arc-opinion-type {
  justify-self: start;
  height: 20px;
  padding: 0 8px;
  border-radius: var(--r-pill);
  font-family: var(--mono);
  font-size: 10px;
  line-height: 20px;
  letter-spacing: .08em;
}

.arc-opinion-type.is-approve { color: var(--up); border: 1px solid rgba(14, 122, 79, .35); background: rgba(14, 122, 79, .06); }
.arc-opinion-type.is-adjust { color: var(--brand-deep); border: 1px solid var(--line-gold); background: var(--brand-faint); }
.arc-opinion-type.is-return { color: var(--risk); border: 1px solid rgba(242, 75, 68, .3); background: rgba(242, 75, 68, .06); }

/* ---------------- 证据（契约 §3.4） ---------------- */
.arc-evidence {
  margin: 0;
  padding: 0 14px 10px;
  list-style: none;
  display: grid;
  gap: 6px;
}

.arc-evidence-inline {
  padding: 0;
}

.arc-evidence-jump,
.arc-evidence-static {
  width: 100%;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 8px;
  border: 1px dashed var(--line);
  border-radius: 2px;
  background: var(--paper-2);
  text-align: left;
  box-sizing: border-box;
}

.arc-evidence-jump {
  cursor: pointer;
  transition: border-color .2s ease, background .2s ease;
}

.arc-evidence-jump:hover {
  border-color: var(--line-gold);
  background: var(--brand-faint);
}

.arc-evidence-jump:focus-visible {
  outline: 2px solid var(--gold);
  outline-offset: 1px;
}

.arc-evidence-kind {
  flex: 0 0 auto;
  font-family: var(--mono);
  font-size: 9px;
  letter-spacing: .06em;
  color: var(--brand-deep);
  background: rgba(255, 182, 10, .18);
  padding: 1px 6px;
  border-radius: 2px;
}

.arc-evidence-text {
  flex: 1;
  min-width: 0;
  font-size: 11.5px;
  color: var(--ink-2);
}

.arc-evidence-loc {
  flex: 0 0 auto;
  font-family: var(--mono);
  font-size: 10px;
  color: var(--ink-mute);
}

.arc-evidence-approx {
  flex: 0 0 auto;
  font-size: 9px;
  color: var(--gold-deep);
}

.arc-no-evidence {
  margin: 0 14px 10px;
  padding: 6px 8px;
  font-size: 11px;
  color: var(--ink-mute);
  border: 1px dashed var(--line-strong);
  border-radius: 2px;
}

.arc-field .arc-no-evidence {
  margin: 0;
}

/* ---------------- 空内容 / 非法内容占位（契约 §3.7.5） ---------------- */
.arc-empty {
  margin: 0 14px 10px;
  padding: 6px 8px;
  font-size: 11px;
  color: var(--ink-mute);
  border: 1px dashed var(--line-strong);
  border-radius: 2px;
  background: var(--paper-2);
}

.arc-empty-msg,
.arc-invalid-msg {
  margin: 0;
}

.arc-invalid {
  margin: 0 14px 10px;
  padding: 8px 10px;
  font-size: 11px;
  color: var(--risk);
  border: 1px dashed rgba(242, 75, 68, .3);
  border-radius: 2px;
  background: rgba(242, 75, 68, .06);
}

/* ---------------- streaming 指示器（防伪 §3.5.1） ---------------- */
.arc-streaming {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 0 14px 10px;
  color: var(--brand-deep);
  font-size: 11px;
}

.arc-cursor {
  display: inline-block;
  width: 7px;
  height: 14px;
  background: var(--gold);
  animation: arc-blink 1s steps(2) infinite;
}

@keyframes arc-blink {
  to { opacity: 0; }
}

/* ---------------- gate 状态标签（§3.3/§4.3 只读摘要） ---------------- */
.arc-gate {
  margin: 0 14px 10px;
  padding: 6px 8px;
  border-radius: 2px;
  font-size: 11px;
  border: 1px dashed var(--line);
  color: var(--ink-mute);
}

.arc-gate.is-pending { color: var(--brand-deep); border-color: var(--line-gold); background: var(--brand-faint); }
.arc-gate.is-confirmed { color: var(--up); border-color: rgba(14, 122, 79, .35); background: rgba(14, 122, 79, .06); }
.arc-gate.is-rejected { color: var(--risk); border-color: rgba(242, 75, 68, .3); background: rgba(242, 75, 68, .06); }
.arc-gate.is-stale { color: var(--risk); border-color: rgba(242, 75, 68, .3); background: rgba(242, 75, 68, .06); }
.arc-gate.is-failed { color: var(--risk); border-color: rgba(242, 75, 68, .3); }
.arc-gate.is-rolled-back { color: var(--ink-soft); border-color: var(--line); background: var(--paper-2); }
</style>
