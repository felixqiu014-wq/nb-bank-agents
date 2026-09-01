<template>
  <div
    v-if="visible"
    class="ai-gate"
    :class="[`ai-gate-${mode}`, `is-${gate}`]"
    role="region"
    :aria-label="title || '确认门禁'"
  >
    <header v-if="title" class="ai-gate-head">
      <h3 class="ai-gate-title">{{ title }}</h3>
    </header>

    <!--
      安全边界（契约 §4.2）：description 一律按纯文本渲染（textContent 输出，不解析 HTML）；
      富文本仅允许经 trustedHtml / sanitizedHtml（互斥）显式传入——宿主已通过白名单清洗
      （如复用 sanitizeIntentHtml）并担保可信，组件不接收未清洗 HTML、不在内部执行清洗。
    -->
    <div class="ai-gate-desc">
      <p v-if="!trustedHtml && !sanitizedHtml" class="ai-gate-desc-text">{{ description }}</p>
      <!-- eslint-disable-next-line vue/no-v-html -- 宿主已清洗并担保可信（契约 §4.2），组件按 trustedHtml 渲染 -->
      <div v-else-if="trustedHtml" class="ai-gate-desc-html" v-html="trustedHtml" />
      <!-- eslint-disable-next-line vue/no-v-html -- 宿主已清洗的 HTML（契约 §4.2） -->
      <div v-else class="ai-gate-desc-html" v-html="sanitizedHtml" />
    </div>

    <!-- pending：待确认。revision 漂移（fail-closed）→ 引导 retry；review-min 不足 → 禁用确认并提示。 -->
    <div v-if="gate === 'pending'" class="ai-gate-body">
      <template v-if="stalePending">
        <p class="ai-gate-notice is-stale" role="status">
          数据已更新（revision 不匹配），请重新生成后确认
        </p>
        <div class="ai-gate-actions">
          <button class="soft-btn ai-gate-retry" type="button" @click="handleRetry">重新生成</button>
        </div>
      </template>
      <template v-else>
        <p v-if="needReviewCount > 0" class="ai-gate-notice" role="status">
          还需 {{ needReviewCount }} 条人工复核后才可确认
        </p>
        <div class="ai-gate-actions">
          <button
            class="primary-btn ai-gate-confirm"
            type="button"
            :disabled="!confirmable"
            @click="handleConfirm"
          >
            {{ confirmLabel }}
          </button>
          <button class="ghost-btn ai-gate-reject" type="button" @click="rejectOpen = true">
            {{ rejectLabel }}
          </button>
        </div>
        <div v-if="rejectOpen" class="ai-gate-reject-box">
          <textarea
            v-model="rejectReason"
            class="ai-gate-reject-reason"
            rows="2"
            :placeholder="`${rejectLabel}理由（可选）`"
          ></textarea>
          <div class="ai-gate-reject-actions">
            <button class="ghost-btn" type="button" @click="rejectOpen = false">取消</button>
            <button class="soft-btn" type="button" @click="handleReject">{{ rejectLabel }}</button>
          </div>
        </div>
      </template>
    </div>

    <!-- confirming：提交中，按钮 disabled + 防重复锁，pending 遮罩语义。 -->
    <div v-if="gate === 'confirming'" class="ai-gate-body is-busy" role="status" aria-live="polite">
      <span class="ai-gate-spinner" aria-hidden="true"></span>
      <span>确认提交中…</span>
    </div>

    <!-- confirmed：Gate 收起为「已确认」摘要 + 回滚入口。 -->
    <div v-if="gate === 'confirmed'" class="ai-gate-summary">
      <span class="ai-gate-tag is-confirmed" role="status">已确认</span>
      <button
        v-if="rollbackable"
        class="mini-btn ai-gate-rollback"
        type="button"
        @click="handleRollback"
      >
        回滚
      </button>
    </div>

    <!-- failed：确认失败，可重试确认（同 resultId，canConfirm 需重新通过）。 -->
    <div v-if="gate === 'failed'" class="ai-gate-body">
      <p class="ai-gate-error" role="alert">{{ failureReason }}</p>
      <div class="ai-gate-actions">
        <button
          class="primary-btn ai-gate-confirm"
          type="button"
          :disabled="!confirmable"
          @click="handleConfirm"
        >
          重试确认
        </button>
      </div>
    </div>

    <!-- stale：revision-guard 终态，仅可 retry 重建（新 resultId）。 -->
    <div v-if="gate === 'stale'" class="ai-gate-body">
      <p class="ai-gate-notice is-stale" role="status">
        数据已更新（revision 不匹配），请重新生成后确认
      </p>
      <div class="ai-gate-actions">
        <button class="soft-btn ai-gate-retry" type="button" @click="handleRetry">重新生成</button>
      </div>
    </div>

    <!-- rejected / rolled-back：终态摘要。 -->
    <div v-if="gate === 'rejected'" class="ai-gate-summary">
      <span class="ai-gate-tag is-rejected" role="status">已拒绝</span>
    </div>
    <div v-if="gate === 'rolled-back'" class="ai-gate-summary">
      <span class="ai-gate-tag is-rolled-back" role="status">已回滚</span>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import { canConfirm, reduceAiGate } from '../../ai/ai-gate';
import type {
  AiAuditEntry,
  AiConfirmationGateProps,
  AiConfirmPayload,
  AiGateContext,
  AiGateState
} from '../../types/ai-result';

/**
 * AiConfirmationGate（契约 §4）。
 *
 * 职责边界（§4.1）：确认前校验（revision / review-min）→ 确认动作（回调宿主落库）→ 审计记录。
 * 不负责结果展示（那是 AiResultCard），业务 Store 写入由宿主在 onConfirm 里完成。
 *
 * 状态机：gate 由 reduceAiGate 纯 reducer 驱动；组件在发出 request 前调用 canConfirm 预检，
 * reducer 内重复校验作为防穿透兜底（§4.3）。审计（AiAuditEntry）由组件构造上报、宿主落库。
 */

// 契约未决项 8：现状审计用户标识为 'local-user'，宿主接入业务鉴权后可替换。
const AUDIT_BY = 'local-user';

/** 生成全局唯一 confirmationId（每次确认生成；rollback 的目标，契约 §4.2/§4.5）。 */
let idSeq = 0;
function nextId(prefix: string): string {
  idSeq += 1;
  return `${prefix}-${Date.now().toString(36)}-${idSeq}`;
}

/** 当前 ISO 时间（审计 at 字段）。 */
function nowIso(): string {
  return new Date().toISOString();
}

/**
 * 属性契约：AiConfirmationGateProps + onRollback（契约 AiResultCardProps 的回滚语义在此落点：
 * confirmed 后回滚已确认结果，宿主恢复 before 快照并生成 rollback 审计）。
 */
const props = withDefaults(
  defineProps<
    AiConfirmationGateProps & {
      onRollback?: (confirmationId: string, reason?: string) => void;
    }
  >(),
  {
    resultId: '',
    title: '',
    confirmLabel: '确认',
    rejectLabel: '拒绝',
    minReviewCount: 1,
    reviewedCount: 0,
    onRollback: undefined
  }
);

/** 门禁状态：初始 pending（done 的初始态），挂载时按 strength 做 revision 校验（§4.4）。 */
const gate = ref<AiGateState>('pending');

/** 确认提交中防重复锁（与按钮 disabled 双保险，§4.3「confirming 期间防重复」）。 */
const confirmingLock = ref(false);

/** 拒绝理由输入（可选，供审计 reason）。 */
const rejectOpen = ref(false);
const rejectReason = ref('');

/** 确认失败原因展示（onConfirm reject / 抛错，非 revision 类）。 */
const failureReason = ref('');

/** 最近一次确认的 confirmationId（rollback 审计必须引用原 confirmationId，§4.5）。 */
const lastConfirmationId = ref('');

/** 确认侧状态机上下文（只读输入，契约 §4.3）。 */
const gateCtx = computed<AiGateContext>(() => ({
  strength: props.strength,
  basedOnRevision: props.basedOnRevision,
  currentRevision: props.currentRevision,
  minReviewCount: props.minReviewCount,
  reviewedCount: props.reviewedCount
}));

/** 确认按钮可用性：仅 pending（初次）/ failed（重试，同 resultId）且 canConfirm 通过。 */
const confirmable = computed(() => {
  if (gate.value !== 'pending' && gate.value !== 'failed') return false;
  return canConfirm(gateCtx.value).ok;
});

/** pending 且 revision 漂移（fail-closed）→ 视觉等同 stale：禁用确认、引导 retry。 */
const stalePending = computed(() => {
  if (gate.value !== 'pending') return false;
  const verdict = canConfirm(gateCtx.value);
  return !verdict.ok && verdict.reason === 'stale';
});

/** review-min 不足时的提示数（「还需 N 条人工复核」），保持 pending 不迁移（§4.3）。 */
const needReviewCount = computed(() => {
  if (gate.value !== 'pending') return 0;
  const verdict = canConfirm(gateCtx.value);
  if (!verdict.ok && verdict.reason === 'insufficient-review') {
    return Math.max(0, (props.minReviewCount ?? 1) - (props.reviewedCount ?? 0));
  }
  return 0;
});

/** 回滚可用性：confirmed 且存在 confirmationId 且宿主提供 onRollback（契约迁移表前置条件）。 */
const rollbackable = computed(
  () => gate.value === 'confirmed' && !!lastConfirmationId.value && typeof props.onRollback === 'function'
);

/* ---------------- 审计（契约 §4.5） ----------------
 * 组件只负责「构造 + 上报」AiAuditEntry（by/at 由组件补全），落库由宿主 onAudit 实现；
 * retry 的新 resultId 由宿主在 onRetry 中分配后补全（组件以上报被取代的旧实例为准）。
 */
function emitAudit(entry: Omit<AiAuditEntry, 'by' | 'at'>): void {
  props.onAudit?.({ ...entry, by: AUDIT_BY, at: nowIso() });
}

/* ---------------- 交互（契约 §4.3 迁移表的事件侧落点） ---------------- */

/**
 * 确认：先 canConfirm 预检——stale → 迁移 stale（不执行 onConfirm）；insufficient-review →
 * 不迁移、仅提示（按钮已 disabled，防御性返回）。通过后 request → confirming，再调宿主 onConfirm；
 * resolve → confirm-success（confirmed + 审计 confirm）；reject/抛错 → confirm-failure（failed）。
 */
async function handleConfirm(): Promise<void> {
  if (gate.value !== 'pending' && gate.value !== 'failed') return;
  if (confirmingLock.value) return;

  const verdict = canConfirm(gateCtx.value);
  if (!verdict.ok) {
    // revision 漂移 → 等同 invalidate-revision，迁移 stale（禁用确认、提供 retry 入口）。
    if (verdict.reason === 'stale') {
      gate.value = reduceAiGate(gate.value, { type: 'invalidate-revision' }, gateCtx.value);
    }
    // insufficient-review：不迁移，禁止进入 confirming。
    return;
  }

  confirmingLock.value = true;
  gate.value = reduceAiGate(gate.value, { type: 'request' }, gateCtx.value);
  if (gate.value !== 'confirming') {
    confirmingLock.value = false;
    return;
  }

  const confirmationId = nextId('c');
  lastConfirmationId.value = confirmationId;
  const payload: AiConfirmPayload = {
    resultId: props.resultId,
    confirmationId,
    before: props.before,
    basedOnRevision: props.basedOnRevision
  };

  try {
    await props.onConfirm?.(payload);
    // 宿主可在 onConfirm 回调内回填 payload.after（确认后业务快照），组件据此写入审计。
    const after = payload.after;
    gate.value = reduceAiGate(gate.value, { type: 'confirm-success', after }, gateCtx.value);
    emitAudit({
      kind: 'confirm',
      resultId: props.resultId,
      confirmationId,
      before: props.before,
      after,
      basedOnRevision: props.basedOnRevision
    });
  } catch (err) {
    const reason = err instanceof Error ? err.message : String(err);
    failureReason.value = reason || '确认失败，请重试';
    gate.value = reduceAiGate(gate.value, { type: 'confirm-failure', reason }, gateCtx.value);
  } finally {
    confirmingLock.value = false;
  }
}

/** 拒绝：pending → rejected（终态），reason 供审计。 */
function handleReject(): void {
  if (gate.value !== 'pending') return;
  const reason = rejectReason.value.trim() || undefined;
  gate.value = reduceAiGate(gate.value, { type: 'reject', reason }, gateCtx.value);
  emitAudit({ kind: 'reject', resultId: props.resultId, reason });
  props.onReject?.(reason);
  rejectOpen.value = false;
  rejectReason.value = '';
}

/** 重试/重建：任意态（含终态）→ pending；宿主在 onRetry 中分配新 resultId、重置 stage。 */
function handleRetry(): void {
  const superseded = props.resultId;
  gate.value = reduceAiGate(
    gate.value,
    { type: 'retry', supersededResultId: superseded },
    gateCtx.value
  );
  // 审计：新 resultId 由宿主在 onRetry 回调内分配后补全，组件以上报被取代的旧实例为准。
  emitAudit({ kind: 'retry', resultId: superseded, supersededResultId: superseded });
  props.onRetry?.();
}

/** 回滚：confirmed → rolled-back（终态），审计引用原 confirmationId。 */
function handleRollback(): void {
  if (gate.value !== 'confirmed' || !lastConfirmationId.value) return;
  gate.value = reduceAiGate(gate.value, { type: 'rollback' }, gateCtx.value);
  emitAudit({
    kind: 'rollback',
    resultId: props.resultId,
    confirmationId: lastConfirmationId.value,
    before: props.before
  });
  props.onRollback?.(lastConfirmationId.value);
}

/* ---------------- 挂载与安全边界 ---------------- */

/**
 * 新结果实例的重置（契约 §4.3 retry 语义的复用落点）：
 * 宿主复用同一组件实例更换 resultId，或 visible 从 false 重新变 true 时，
 * 一律视为「新结果」——gate 重置为初始 pending，再按 strength 执行 revision 挂载校验
 * （revision-guard 下 fail-closed：不匹配即迁移 stale），并清理 confirmingLock /
 * 拒绝输入 / 失败原因 / confirmationId，确保旧 confirmed/stale/rejected 不污染新结果。
 */
function resetForNewResult(): void {
  gate.value = 'pending';
  confirmingLock.value = false;
  rejectOpen.value = false;
  rejectReason.value = '';
  failureReason.value = '';
  lastConfirmationId.value = '';
  // 挂载校验（§4.4 第一步）：invalidate-revision 仅 revision-guard 且不匹配时迁移 stale。
  gate.value = reduceAiGate(gate.value, { type: 'invalidate-revision' }, gateCtx.value);
}

onMounted(() => {
  resetForNewResult();
});

/** 宿主复用实例更换 resultId → 新结果重置（旧 gate 态不残留）。 */
watch(() => props.resultId, () => {
  resetForNewResult();
});

/** visible 从 false 重新变 true → 视为重新挂载，重置为新结果初始态。 */
watch(() => props.visible, (visible) => {
  if (visible) resetForNewResult();
});

/** §4.2 安全边界：trustedHtml 与 sanitizedHtml 互斥，同时传入以 trustedHtml 为准并告警。 */
watch(
  () => [props.trustedHtml, props.sanitizedHtml] as const,
  ([trusted, sanitized]) => {
    if (trusted && sanitized) {
      console.warn('[AiConfirmationGate] trustedHtml 与 sanitizedHtml 互斥，已采用 trustedHtml 渲染');
    }
  },
  { immediate: true }
);
</script>

<style scoped>
/* ================= AiConfirmationGate：确认门禁（契约 §4） ================= */
.ai-gate {
  border: 1px solid var(--line);
  border-radius: var(--r-ctrl);
  background: var(--paper-1);
  color: var(--ink);
  font-size: 12px;
  line-height: 1.7;
}

.ai-gate-head {
  padding: 10px 14px 6px;
  border-bottom: 1px solid var(--line);
}

.ai-gate-title {
  margin: 0;
  font-family: var(--serif);
  font-size: 14px;
  letter-spacing: .04em;
  color: var(--ink);
}

.ai-gate-desc {
  padding: 10px 14px 2px;
  color: var(--ink-2);
}

.ai-gate-desc-text {
  margin: 0;
  font-size: 12px;
}

/* 富文本（宿主已清洗）：跟随基线行高，不解析业务标签 */
.ai-gate-desc-html :deep(p) {
  margin: 0 0 6px;
}

.ai-gate-body {
  padding: 8px 14px 12px;
  display: grid;
  gap: 8px;
}

.ai-gate-actions {
  display: flex;
  align-items: center;
  gap: 8px;
}

.ai-gate-notice {
  margin: 0;
  font-size: 11px;
  color: var(--gold-deep);
  background: var(--brand-faint);
  border: 1px dashed var(--line-gold);
  border-radius: 2px;
  padding: 6px 8px;
}

.ai-gate-notice.is-stale {
  color: var(--risk);
  background: rgba(242, 75, 68, .06);
  border-color: rgba(242, 75, 68, .3);
}

/* 拒绝理由输入 */
.ai-gate-reject-box {
  display: grid;
  gap: 8px;
  padding: 8px;
  border: 1px solid var(--line);
  border-radius: 2px;
  background: var(--paper-2);
}

.ai-gate-reject-reason {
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

.ai-gate-reject-reason:focus {
  outline: none;
  border-color: var(--gold);
}

.ai-gate-reject-actions {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
}

/* confirming：提交中（防重复） */
.ai-gate-body.is-busy {
  display: flex;
  align-items: center;
  gap: 8px;
  color: var(--ink-mute);
}

.ai-gate-spinner {
  width: 12px;
  height: 12px;
  border: 2px solid var(--line);
  border-top-color: var(--brand);
  border-radius: 50%;
  animation: ai-gate-spin .7s linear infinite;
}

@keyframes ai-gate-spin {
  to { transform: rotate(360deg); }
}

/* 确认失败 */
.ai-gate-error {
  margin: 0;
  font-size: 11px;
  color: var(--risk);
}

/* 已确认 / 已拒绝 / 已回滚：终态摘要 */
.ai-gate-summary {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 14px 10px;
}

.ai-gate-tag {
  display: inline-flex;
  align-items: center;
  height: 20px;
  padding: 0 8px;
  border-radius: var(--r-pill);
  font-family: var(--mono);
  font-size: 10px;
  letter-spacing: .08em;
}

.ai-gate-tag.is-confirmed {
  color: var(--up);
  border: 1px solid rgba(14, 122, 79, .35);
  background: rgba(14, 122, 79, .06);
}

.ai-gate-tag.is-rejected {
  color: var(--risk);
  border: 1px solid rgba(242, 75, 68, .3);
  background: rgba(242, 75, 68, .06);
}

.ai-gate-tag.is-rolled-back {
  color: var(--ink-soft);
  border: 1px solid var(--line);
  background: var(--paper-2);
}

/* ================= mode 变体（契约 §4.2） ================= */
/* inline：内联块（默认） */
.ai-gate-inline {
  border-radius: var(--r-ctrl);
}

/* modal：浮层卡（无蒙版弹层约定，项目 page-shell.css 同语义） */
.ai-gate-modal {
  position: fixed;
  left: 50%;
  top: 50%;
  transform: translate(-50%, -50%);
  z-index: 90;
  width: min(440px, calc(100vw - 32px));
  box-shadow: var(--elev-3);
  border-color: var(--line-gold);
}

/* bot-card：机器人消息卡（Financing action_candidate 收口） */
.ai-gate-bot-card {
  border-radius: var(--r-card);
  background: var(--paper-1);
  box-shadow: var(--elev-1);
}
</style>
