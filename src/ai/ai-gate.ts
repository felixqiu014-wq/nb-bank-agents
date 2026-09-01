/**
 * AiConfirmationGate 纯函数层（契约 §4.3 的「可直接实现的 TS 状态机契约」）。
 *
 * 对应文档：v3/docs/ai-result-components-contract.md §4.3/§4.4。
 *
 * 职责：
 * - `canConfirm(ctx)`：确认前置守卫。组件在发出 request 前调用预检；
 *   reducer 内重复执行同一校验作为防穿透兜底。
 * - `reduceAiGate(state, event, ctx)`：纯函数状态机 reducer，同输入同输出，可直接单测。
 *   只返回下一个 `AiGateState`，**不产生审计、不调用宿主回调**——
 *   审计（AiAuditEntry）与业务快照写入由宿主在事件处理时完成（契约 §4.5/§5）。
 *
 * 关键语义（契约 §4.3/§4.4）：
 * - revision-guard 是「生成后数据已变」的防护：`basedOnRevision !== currentRevision()`
 *   **或缺失**（fail-closed）→ 迁移 `stale`，禁用确认、仅可 retry 重建。
 * - review-min 不足：`reviewedCount < minReviewCount` → 保持 `pending`（不迁移），
 *   向用户返回 insufficient-review 提示，**禁止进入 confirming**。
 * - retry 是重建信号：任意态（含终态）→ `pending`；`supersededResultId` 语义保留在
 *   事件载荷中由宿主写入审计，reducer 不伪造审计。
 * - confirmed 后的旧结果禁止被新结果静默覆盖（宿主必须先显式回滚或再次确认）。
 */

import type {
  AiGateContext,
  AiGateEvent,
  AiGateState,
  AiGateStrength
} from '../types/ai-result';

/** 是否启用 revision-guard 校验（revision-guard / revision-guard+review-min）。 */
function usesRevisionGuard(strength: AiGateStrength): boolean {
  return strength === 'revision-guard' || strength === 'revision-guard+review-min';
}

/** 是否启用 review-min 校验（review-min / revision-guard+review-min）。 */
function usesReviewMin(strength: AiGateStrength): boolean {
  return strength === 'review-min' || strength === 'revision-guard+review-min';
}

/**
 * revision 匹配性校验（fail-closed）：
 * basedOnRevision 缺失、currentRevision 缺失、两者不一致 → 不匹配（stale）。
 * 缺失按不匹配处理，避免「无依据的确认」（契约 §4.4）。
 */
function revisionMatches(ctx: AiGateContext): boolean {
  return (
    ctx.basedOnRevision != null &&
    typeof ctx.currentRevision === 'function' &&
    ctx.currentRevision() === ctx.basedOnRevision
  );
}

/** review-min 是否满足：reviewedCount >= minReviewCount（minReviewCount 默认 1）。 */
function reviewSufficient(ctx: AiGateContext): boolean {
  const min = ctx.minReviewCount ?? 1;
  return (ctx.reviewedCount ?? 0) >= min;
}

/**
 * 确认前置守卫（契约 §4.3）。
 *
 * 返回：
 * - `{ ok: true }`：可确认（request 可发出，reducer 将迁移到 confirming）；
 * - `{ ok: false, reason: 'stale' }`：revision-guard 模式下 revision 缺失或不匹配
 *   （fail-closed），确认被禁用，应引导 retry 重建；
 * - `{ ok: false, reason: 'insufficient-review' }`：review-min 不足，
 *   保持 pending 并提示「还需 N 条人工复核」，禁止进入 confirming。
 *
 * 校验顺序：revision 优先（stale 是终态方向，比 insufficient-review 更严重）。
 */
export function canConfirm(
  ctx: AiGateContext
): { ok: true } | { ok: false; reason: 'stale' | 'insufficient-review' } {
  // 1. revision-guard：fail-closed（缺失即不匹配）
  if (usesRevisionGuard(ctx.strength) && !revisionMatches(ctx)) {
    return { ok: false, reason: 'stale' };
  }
  // 2. review-min：复核数不足
  if (usesReviewMin(ctx.strength) && !reviewSufficient(ctx)) {
    return { ok: false, reason: 'insufficient-review' };
  }
  return { ok: true };
}

/**
 * 确认侧状态机纯 reducer（契约 §4.3 迁移表）。
 *
 * 迁移规则（前置条件全部满足才迁移；未列出的迁移一律不迁移——保持原状）：
 *
 * | from        | event                | 前置条件                                   | to         |
 * |-------------|----------------------|--------------------------------------------|------------|
 * | pending     | request              | canConfirm 通过                            | confirming |
 * | pending     | request              | canConfirm 返回 stale                      | stale      |
 * | pending     | request              | canConfirm 返回 insufficient-review        | pending(不迁移) |
 * | confirming  | confirm-success      | 宿主 onConfirm resolve                     | confirmed  |
 * | confirming  | confirm-failure      | 宿主 onConfirm reject/抛错（非 revision）  | failed     |
 * | failed      | request              | canConfirm 通过（同 pending→confirming）   | confirming |
 * | pending     | reject               | 无（可选 reason）                          | rejected   |
 * | pending     | invalidate-revision  | revision-guard 且 revision 不匹配          | stale      |
 * | 任意态      | retry                | 无（confirmed 时宿主须先显式处理旧结果）    | pending    |
 * | confirmed   | rollback             | 存在 confirmationId 且宿主可恢复 before    | rolled-back|
 *
 * 终态语义：stale / rejected / rolled-back 对本 resultId 为终态，唯一恢复路径是 retry 重建
 * （新 resultId；旧结果 confirmed 时禁止静默覆盖）。
 *
 * 注意：本函数是纯函数——`confirm-success` 的 `after`、`confirm-failure` 的 `reason`、
 * `reject` 的 `reason`、`rollback` 的 `reason`、`retry` 的 `supersededResultId` 均
 * 只作为事件载荷存在，由宿主在事件处理时写入 AiAuditEntry，这里不伪造审计记录。
 */
export function reduceAiGate(state: AiGateState, event: AiGateEvent, ctx: AiGateContext): AiGateState {
  switch (event.type) {
    case 'request':
      return reduceRequest(state, ctx);

    case 'confirm-success':
      // 仅 confirming 可确认成功；其余状态忽略（防非法迁移穿透）。
      return state === 'confirming' ? 'confirmed' : state;

    case 'confirm-failure':
      // 仅 confirming 可确认失败 → failed；其余状态忽略。
      return state === 'confirming' ? 'failed' : state;

    case 'reject':
      // 仅 pending 可拒绝 → rejected（终态）；confirming 中拒绝未在契约迁移表内，不迁移。
      return state === 'pending' ? 'rejected' : state;

    case 'invalidate-revision': {
      // 挂载时/确认前显式发现 revision 不匹配：仅 pending 且 revision-guard 模式下生效；
      // revision 匹配时保持原状（调用方不应在匹配时发出该事件，防御性忽略）。
      if (state !== 'pending' || !usesRevisionGuard(ctx.strength)) return state;
      return revisionMatches(ctx) ? state : 'stale';
    }

    case 'retry': {
      // 重建信号：任意态（含终态 stale/rejected/rolled-back/confirmed）→ pending。
      // supersededResultId 由宿主同步写入审计（AiAuditEntry.kind='retry'），reducer 不伪造。
      return 'pending';
    }

    case 'rollback':
      // 仅 confirmed 可回滚 → rolled-back（终态，引用原 confirmationId 由宿主审计）。
      return state === 'confirmed' ? 'rolled-back' : state;

    default:
      return state;
  }
}

/**
 * request 事件的分支处理（契约 §4.3 防穿透兜底）。
 *
 * request 只对 pending（初次确认）与 failed（重试确认，**同 resultId**）有效；
 * 其余状态（confirming 防重复点击、终态等）一律不迁移。
 *
 * 校验失败分支：
 * - canConfirm 返回 stale → 迁移 stale（等同 invalidate-revision，禁用确认、提供 retry 入口）；
 * - canConfirm 返回 insufficient-review → 不迁移：pending 保持 pending（提示还需复核），
 *   failed 保持 failed（复核补齐后再次 request 重试）。
 */
function reduceRequest(state: AiGateState, ctx: AiGateContext): AiGateState {
  if (state !== 'pending' && state !== 'failed') return state;

  const verdict = canConfirm(ctx);
  if (verdict.ok) return 'confirming';
  if (verdict.reason === 'stale') return 'stale';
  // insufficient-review：不迁移（禁止进入 confirming）。
  return state;
}
