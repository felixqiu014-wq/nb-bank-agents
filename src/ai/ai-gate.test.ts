/**
 * AiConfirmationGate 纯函数层测试（契约 §4.3 迁移表 + §4.4 revision guard 语义）。
 *
 * 覆盖：
 * - canConfirm 前置守卫：required / review-min / revision-guard / revision-guard+review-min
 *   四种强度，revision 缺失按 fail-closed 处理；
 * - reduceAiGate 全部合法迁移 + 非法迁移不迁移（保持原状）；
 * - 防穿透：组件漏调 canConfirm 直接发 request 时，reducer 内部重复校验；
 * - retry 重建信号：任意态（含终态）→ pending，supersededResultId 仅作事件载荷，
 *   纯 reducer 不伪造审计；
 * - 纯函数性：同输入同输出。
 */

import { describe, expect, it } from 'vitest';
import { canConfirm, reduceAiGate } from './ai-gate';
import type { AiGateContext, AiGateState } from '../types/ai-result';

/** 便捷构造上下文：默认 required 强度，overrides 覆盖任意字段。 */
function ctx(overrides: Partial<AiGateContext> = {}): AiGateContext {
  return { strength: 'required', ...overrides };
}

/** revision-guard 上下文：based 与 current 一致时通过，不一致即漂移（fail-closed）。 */
function revCtx(
  based: string,
  current = based,
  overrides: Partial<AiGateContext> = {}
): AiGateContext {
  return ctx({
    strength: 'revision-guard',
    basedOnRevision: based,
    currentRevision: () => current,
    ...overrides
  });
}

const ALL_STATES: AiGateState[] = [
  'none',
  'pending',
  'confirming',
  'confirmed',
  'rejected',
  'stale',
  'failed',
  'rolled-back'
];

/* ---------------- canConfirm：确认前置守卫 ---------------- */

describe('canConfirm（确认前置守卫，契约 §4.3/§4.4）', () => {
  it('required：不做 revision/review 校验，直接通过', () => {
    expect(canConfirm(ctx())).toEqual({ ok: true });
    // 即使 basedOnRevision 缺失也不影响（未启用 revision-guard）。
    expect(canConfirm(ctx({ basedOnRevision: undefined }))).toEqual({ ok: true });
  });

  it('review-min：复核数不足 → insufficient-review；足够 → 通过', () => {
    const insufficient = ctx({ strength: 'review-min', minReviewCount: 2, reviewedCount: 1 });
    expect(canConfirm(insufficient)).toEqual({ ok: false, reason: 'insufficient-review' });

    const enough = ctx({ strength: 'review-min', minReviewCount: 2, reviewedCount: 2 });
    expect(canConfirm(enough)).toEqual({ ok: true });
  });

  it('review-min：minReviewCount 缺省默认 1', () => {
    // reviewedCount 缺省为 0，不足 1 → 拒绝。
    expect(canConfirm(ctx({ strength: 'review-min' }))).toEqual({
      ok: false,
      reason: 'insufficient-review'
    });
    expect(canConfirm(ctx({ strength: 'review-min', reviewedCount: 1 }))).toEqual({ ok: true });
  });

  it('revision-guard：basedOnRevision 与 currentRevision 一致 → 通过', () => {
    expect(canConfirm(revCtx('rev-7', 'rev-7'))).toEqual({ ok: true });
  });

  it('revision-guard：数据漂移（不一致）→ stale', () => {
    expect(canConfirm(revCtx('rev-7', 'rev-8'))).toEqual({ ok: false, reason: 'stale' });
  });

  it('revision-guard：basedOnRevision 缺失 → stale（fail-closed，拒绝无依据确认）', () => {
    const g = ctx({ strength: 'revision-guard', currentRevision: () => 'rev-8' });
    expect(canConfirm(g)).toEqual({ ok: false, reason: 'stale' });
  });

  it('revision-guard：currentRevision 缺失 → stale（fail-closed）', () => {
    const g = ctx({ strength: 'revision-guard', basedOnRevision: 'rev-7' });
    expect(canConfirm(g)).toEqual({ ok: false, reason: 'stale' });
  });

  it('revision-guard+review-min：全部通过才通过', () => {
    const ok = ctx({
      strength: 'revision-guard+review-min',
      basedOnRevision: 'rev-7',
      currentRevision: () => 'rev-7',
      minReviewCount: 2,
      reviewedCount: 2
    });
    expect(canConfirm(ok)).toEqual({ ok: true });
  });

  it('revision-guard+review-min：revision 优先于 review（stale 比 insufficient-review 更严重）', () => {
    // revision 漂移 + 复核不足 → 返回 stale（终态方向优先）。
    const drifted = ctx({
      strength: 'revision-guard+review-min',
      basedOnRevision: 'rev-7',
      currentRevision: () => 'rev-8',
      minReviewCount: 2,
      reviewedCount: 1
    });
    expect(canConfirm(drifted)).toEqual({ ok: false, reason: 'stale' });

    // revision 匹配但复核不足 → insufficient-review。
    const short = ctx({
      strength: 'revision-guard+review-min',
      basedOnRevision: 'rev-7',
      currentRevision: () => 'rev-7',
      minReviewCount: 2,
      reviewedCount: 1
    });
    expect(canConfirm(short)).toEqual({ ok: false, reason: 'insufficient-review' });
  });
});

/* ---------------- reduceAiGate：合法迁移 ---------------- */

describe('reduceAiGate（确认侧状态机，契约 §4.3 迁移表）', () => {
  it('pending + request（canConfirm 通过）→ confirming', () => {
    expect(reduceAiGate('pending', { type: 'request' }, ctx())).toBe('confirming');
  });

  it('pending + request（revision 漂移）→ stale，禁止进入 confirming', () => {
    const g = revCtx('rev-7', 'rev-8');
    expect(reduceAiGate('pending', { type: 'request' }, g)).toBe('stale');
  });

  it('pending + request（review-min 不足）→ pending（不迁移），禁止进入 confirming', () => {
    const g = ctx({ strength: 'review-min', minReviewCount: 2, reviewedCount: 1 });
    expect(reduceAiGate('pending', { type: 'request' }, g)).toBe('pending');
  });

  it('confirming + confirm-success → confirmed', () => {
    expect(
      reduceAiGate('confirming', { type: 'confirm-success', after: { status: 'snapshot' } }, ctx())
    ).toBe('confirmed');
  });

  it('confirming + confirm-failure → failed', () => {
    expect(
      reduceAiGate('confirming', { type: 'confirm-failure', reason: '服务超时' }, ctx())
    ).toBe('failed');
  });

  it('failed + request（canConfirm 通过）→ confirming（重试确认，同 resultId）', () => {
    expect(reduceAiGate('failed', { type: 'request' }, ctx())).toBe('confirming');
  });

  it('failed + request（revision 漂移）→ stale（防穿透：重试前发现数据已变）', () => {
    const g = revCtx('rev-7', 'rev-8');
    expect(reduceAiGate('failed', { type: 'request' }, g)).toBe('stale');
  });

  it('failed + request（review-min 不足）→ failed（保持，复核补齐后再重试）', () => {
    const g = ctx({ strength: 'review-min', minReviewCount: 2, reviewedCount: 1 });
    expect(reduceAiGate('failed', { type: 'request' }, g)).toBe('failed');
  });

  it('pending + reject → rejected（终态）', () => {
    expect(reduceAiGate('pending', { type: 'reject', reason: '人工判定不采纳' }, ctx())).toBe(
      'rejected'
    );
  });

  it('pending + invalidate-revision（revision 不匹配）→ stale', () => {
    const g = revCtx('rev-7', 'rev-8');
    expect(reduceAiGate('pending', { type: 'invalidate-revision' }, g)).toBe('stale');
  });

  it('pending + invalidate-revision（revision 匹配）→ pending（保持，防御性忽略）', () => {
    const g = revCtx('rev-7', 'rev-7');
    expect(reduceAiGate('pending', { type: 'invalidate-revision' }, g)).toBe('pending');
  });

  it('pending + invalidate-revision（非 revision-guard 强度）→ pending（不生效）', () => {
    // required / review-min 无 revision 语义，invalidate-revision 不迁移。
    expect(reduceAiGate('pending', { type: 'invalidate-revision' }, ctx())).toBe('pending');
    expect(
      reduceAiGate(
        'pending',
        { type: 'invalidate-revision' },
        ctx({ strength: 'review-min', minReviewCount: 1, reviewedCount: 1 })
      )
    ).toBe('pending');
  });

  it('revision-guard 挂载时：basedOnRevision 缺失（fail-closed）→ stale', () => {
    const g = ctx({ strength: 'revision-guard', currentRevision: () => 'rev-8' });
    expect(reduceAiGate('pending', { type: 'invalidate-revision' }, g)).toBe('stale');
    // 与直接发 request 的分支一致（防穿透兜底）。
    expect(reduceAiGate('pending', { type: 'request' }, g)).toBe('stale');
  });

  it('retry：任意态（含终态）→ pending（重建信号，supersededResultId 仅作事件载荷）', () => {
    for (const from of ALL_STATES) {
      const next = reduceAiGate(from, { type: 'retry', supersededResultId: 'old-1' }, ctx());
      expect(next).toBe('pending');
      // 纯 reducer 不伪造审计：不读取、不返回 supersededResultId，仅宿主消费。
    }
  });

  it('confirmed + rollback → rolled-back（终态，引用原 confirmationId 由宿主审计）', () => {
    expect(reduceAiGate('confirmed', { type: 'rollback', reason: '版本回退' }, ctx())).toBe(
      'rolled-back'
    );
  });
});

/* ---------------- reduceAiGate：非法迁移不迁移（保持原状） ---------------- */

describe('reduceAiGate（非法迁移防穿透：不迁移保持原状）', () => {
  it('未进入 confirming 前，confirm-success / confirm-failure 无效', () => {
    expect(reduceAiGate('pending', { type: 'confirm-success' }, ctx())).toBe('pending');
    expect(reduceAiGate('pending', { type: 'confirm-failure' }, ctx())).toBe('pending');
    expect(reduceAiGate('none', { type: 'confirm-success' }, ctx())).toBe('none');
  });

  it('confirming 期间 request 无效（防重复提交由按钮 disabled 兜底，reducer 再防穿透）', () => {
    expect(reduceAiGate('confirming', { type: 'request' }, ctx())).toBe('confirming');
  });

  it('confirming 期间 reject / rollback 无效（契约未定义该迁移）', () => {
    expect(reduceAiGate('confirming', { type: 'reject' }, ctx())).toBe('confirming');
    expect(reduceAiGate('confirming', { type: 'rollback' }, ctx())).toBe('confirming');
  });

  it('终态（stale/rejected/rolled-back/none）不响应 request / reject / rollback', () => {
    expect(reduceAiGate('stale', { type: 'request' }, ctx())).toBe('stale');
    expect(reduceAiGate('rejected', { type: 'request' }, ctx())).toBe('rejected');
    expect(reduceAiGate('rolled-back', { type: 'request' }, ctx())).toBe('rolled-back');
    expect(reduceAiGate('none', { type: 'request' }, ctx())).toBe('none');
    expect(reduceAiGate('rejected', { type: 'reject' }, ctx())).toBe('rejected');
    expect(reduceAiGate('stale', { type: 'rollback' }, ctx())).toBe('stale');
    expect(reduceAiGate('rolled-back', { type: 'rollback' }, ctx())).toBe('rolled-back');
  });

  it('confirmed 不响应 reject / invalidate-revision / request（恢复路径唯一为 retry）', () => {
    expect(reduceAiGate('confirmed', { type: 'reject' }, ctx())).toBe('confirmed');
    const g = revCtx('rev-7', 'rev-8');
    expect(reduceAiGate('confirmed', { type: 'invalidate-revision' }, g)).toBe('confirmed');
    expect(reduceAiGate('confirmed', { type: 'request' }, g)).toBe('confirmed');
  });

  it('rejected / rolled-back 不响应 invalidate-revision（终态无出向迁移）', () => {
    const g = revCtx('rev-7', 'rev-8');
    expect(reduceAiGate('rejected', { type: 'invalidate-revision' }, g)).toBe('rejected');
    expect(reduceAiGate('rolled-back', { type: 'invalidate-revision' }, g)).toBe('rolled-back');
  });
});

/* ---------------- 纯函数性与防穿透兜底 ---------------- */

describe('纯函数性与防穿透', () => {
  it('防穿透：组件漏调 canConfirm 直接发 request，reducer 内部仍执行同一校验', () => {
    // revision 漂移 → stale（即使不先调 canConfirm）。
    const drifted = revCtx('rev-7', 'rev-8');
    expect(reduceAiGate('pending', { type: 'request' }, drifted)).toBe('stale');
    // review-min 不足 → pending（禁止进入 confirming）。
    const short = ctx({ strength: 'review-min', minReviewCount: 2, reviewedCount: 1 });
    expect(reduceAiGate('pending', { type: 'request' }, short)).toBe('pending');
  });

  it('纯函数：同输入同输出，多次调用结果一致且不改动 ctx', () => {
    const g = revCtx('rev-7', 'rev-7');
    const first = reduceAiGate('pending', { type: 'request' }, g);
    const second = reduceAiGate('pending', { type: 'request' }, g);
    expect(first).toBe('confirming');
    expect(second).toBe(first);
    // ctx 只读，不因调用被改写。
    expect(g.basedOnRevision).toBe('rev-7');
    expect(g.currentRevision?.()).toBe('rev-7');
  });

  it('canConfirm 纯函数：同一上下文重复调用结果一致', () => {
    const g = revCtx('rev-7', 'rev-7');
    expect(canConfirm(g)).toEqual({ ok: true });
    expect(canConfirm(g)).toEqual({ ok: true });
  });
});
