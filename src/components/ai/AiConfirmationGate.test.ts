/**
 * AiConfirmationGate 组件测试（契约 §4）。
 *
 * 覆盖：required / revision-guard / review-min 三种门禁强度；revision 缺失或漂移 → stale
 * （fail-closed）；review-min 不足保持 pending；confirming 防重复；confirm/reject/retry/rollback
 * 回调与审计事件（AiAuditEntry）；description 纯文本安全边界；trustedHtml/sanitizedHtml 互斥；
 * 真实 DOM 与 ARIA。
 *
 * 组件不直接写 Store：所有业务落库均经 onConfirm/onReject/onRetry/onRollback 回调上抛，
 * 审计经 onAudit 上报（by/at 由组件补全，落库由宿主实现）。
 */

import { describe, expect, it, vi } from 'vitest';
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import { nextTick } from 'vue';
import AiConfirmationGate from './AiConfirmationGate.vue';
import type { AiAuditEntry, AiConfirmPayload } from '../../types/ai-result';

type GateWrapper = VueWrapper<InstanceType<typeof AiConfirmationGate>>;

function mountGate(props: Record<string, unknown> = {}): GateWrapper {
  return mount(AiConfirmationGate, {
    props: {
      visible: true,
      mode: 'inline',
      strength: 'required',
      description: '确认将该结论写入业务快照？',
      ...props
    }
  });
}

/** 取 onAudit 收到的第 n 条审计（0-based）。 */
function auditAt(wrapper: GateWrapper, index: number): AiAuditEntry {
  const onAudit = wrapper.props('onAudit') as ReturnType<typeof vi.fn>;
  return onAudit.mock.calls[index][0] as AiAuditEntry;
}

/* ---------------- required：确认流转 + 审计 ---------------- */

describe('AiConfirmationGate · required 强度（契约 §4.3）', () => {
  it('pending → 确认 → confirming → confirmed；onConfirm 收到 AiConfirmPayload', async () => {
    const onConfirm = vi.fn(async (payload: AiConfirmPayload) => {
      // 宿主在回调内回填 after（确认后业务快照），组件据此写入 confirm 审计。
      payload.after = { status: 'snapshot' };
    });
    const onAudit = vi.fn();
    const wrapper = mountGate({ resultId: 'r-1', before: { status: 'draft' }, onConfirm, onAudit });
    await nextTick();

    // pending：确认按钮可用（真实 button）
    const confirmBtn = wrapper.find('.ai-gate-confirm');
    expect(confirmBtn.element.tagName).toBe('BUTTON');
    expect((confirmBtn.element as HTMLButtonElement).disabled).toBe(false);

    await confirmBtn.trigger('click');
    await flushPromises();

    expect(onConfirm).toHaveBeenCalledTimes(1);
    const payload = onConfirm.mock.calls[0][0] as AiConfirmPayload;
    expect(payload.resultId).toBe('r-1');
    expect(payload.confirmationId).toBeTruthy();
    expect(payload.before).toEqual({ status: 'draft' });
    expect(payload.basedOnRevision).toBeUndefined();

    // confirmed：Gate 收起为「已确认」摘要
    expect(wrapper.find('.ai-gate-tag.is-confirmed').text()).toBe('已确认');

    // 审计 confirm（含 before/after/by/at）
    const audit = auditAt(wrapper, 0);
    expect(audit.kind).toBe('confirm');
    expect(audit.resultId).toBe('r-1');
    expect(audit.confirmationId).toBe(payload.confirmationId);
    expect(audit.before).toEqual({ status: 'draft' });
    expect(audit.after).toEqual({ status: 'snapshot' });
    expect(audit.by).toBe('local-user');
    expect(new Date(audit.at).toString()).not.toBe('Invalid Date');
    wrapper.unmount();
  });

  it('confirming 期间按钮移除（物理防重复）+ onConfirm 只调用一次', async () => {
    let resolveConfirm!: () => void;
    const onConfirm = vi.fn(
      () => new Promise<void>((resolve) => { resolveConfirm = resolve; })
    );
    const wrapper = mountGate({ onConfirm });
    await nextTick();

    await wrapper.find('.ai-gate-confirm').trigger('click');
    await nextTick();

    // confirming：提交中提示出现、确认/拒绝按钮从 DOM 移除 → 用户无法再次提交（防重复）。
    expect(wrapper.text()).toContain('确认提交中');
    expect(wrapper.find('.ai-gate-confirm').exists()).toBe(false);
    expect(wrapper.find('.ai-gate-reject').exists()).toBe(false);
    expect(onConfirm).toHaveBeenCalledTimes(1);

    resolveConfirm();
    await flushPromises();
    expect(wrapper.text()).toContain('已确认');
    wrapper.unmount();
  });

  it('确认失败（onConfirm reject / 抛错）→ failed + 可重试确认（同 resultId）', async () => {
    const onConfirm = vi.fn(async (): Promise<void> => { throw new Error('服务超时'); });
    const wrapper = mountGate({ resultId: 'r-1', onConfirm });
    await nextTick();

    await wrapper.find('.ai-gate-confirm').trigger('click');
    await flushPromises();

    expect(wrapper.find('.ai-gate-error').exists()).toBe(true);
    expect(wrapper.text()).toContain('服务超时');
    expect(wrapper.text()).toContain('重试确认');

    // 重试成功（同 resultId）
    onConfirm.mockImplementation(async () => {});
    await wrapper.find('.ai-gate-confirm').trigger('click');
    await flushPromises();
    expect(onConfirm).toHaveBeenCalledTimes(2);
    expect(wrapper.text()).toContain('已确认');
    wrapper.unmount();
  });

  it('拒绝 → rejected（终态）+ onReject(reason) + 审计 reject', async () => {
    const onReject = vi.fn();
    const onAudit = vi.fn();
    const wrapper = mountGate({ resultId: 'r-1', onReject, onAudit });
    await nextTick();

    await wrapper.find('.ai-gate-reject').trigger('click');
    await wrapper.find('.ai-gate-reject-reason').setValue('人工判定不采纳');
    await wrapper.find('.ai-gate-reject-actions .soft-btn').trigger('click');

    expect(onReject).toHaveBeenCalledWith('人工判定不采纳');
    expect(wrapper.find('.ai-gate-tag.is-rejected').text()).toBe('已拒绝');

    const audit = auditAt(wrapper, 0);
    expect(audit.kind).toBe('reject');
    expect(audit.resultId).toBe('r-1');
    expect(audit.reason).toBe('人工判定不采纳');
    wrapper.unmount();
  });
});

/* ---------------- revision-guard：stale（fail-closed）与确认时二次校验 ---------------- */

describe('AiConfirmationGate · revision-guard（契约 §4.3/§4.4）', () => {
  it('revision 匹配 → 挂载保持 pending，可正常确认', async () => {
    const onConfirm = vi.fn(async () => {});
    const wrapper = mountGate({
      strength: 'revision-guard',
      basedOnRevision: 'rev-7',
      currentRevision: () => 'rev-7',
      onConfirm
    });
    await nextTick();
    expect(wrapper.find('.ai-gate-confirm').exists()).toBe(true);
    expect((wrapper.find('.ai-gate-confirm').element as HTMLButtonElement).disabled).toBe(false);
    await wrapper.find('.ai-gate-confirm').trigger('click');
    await flushPromises();
    expect(onConfirm).toHaveBeenCalledTimes(1);
    wrapper.unmount();
  });

  it('revision 漂移 → 挂载即迁移 stale：禁用确认、提供 retry 入口', async () => {
    const onRetry = vi.fn();
    const wrapper = mountGate({
      strength: 'revision-guard',
      basedOnRevision: 'rev-7',
      currentRevision: () => 'rev-8',
      onRetry
    });
    await nextTick();
    expect(wrapper.text()).toContain('数据已更新');
    expect(wrapper.find('.ai-gate-confirm').exists()).toBe(false);
    const retryBtn = wrapper.find('.ai-gate-retry');
    expect(retryBtn.exists()).toBe(true);
    expect(retryBtn.element.tagName).toBe('BUTTON');
    wrapper.unmount();
  });

  it('basedOnRevision 缺失 → fail-closed 迁移 stale（拒绝无依据确认）', async () => {
    const wrapper = mountGate({
      strength: 'revision-guard',
      currentRevision: () => 'rev-8'
    });
    await nextTick();
    expect(wrapper.text()).toContain('数据已更新');
    expect(wrapper.find('.ai-gate-confirm').exists()).toBe(false);
    wrapper.unmount();
  });

  it('确认时二次校验：生成后数据漂移 → 不执行 onConfirm、迁移 stale（§4.4 第二步）', async () => {
    const onConfirm = vi.fn(async () => {});
    // currentRevision 为闭包函数：数据漂移不触发响应式重渲染，确认按钮仍在 DOM，
    // 点击时 handleConfirm 内 canConfirm 预检实时调用 currentRevision() → 发现漂移 → 迁移 stale。
    let current = 'rev-7';
    const wrapper = mountGate({
      strength: 'revision-guard',
      basedOnRevision: 'rev-7',
      currentRevision: () => current,
      onConfirm
    });
    await nextTick();
    expect(wrapper.find('.ai-gate-confirm').exists()).toBe(true);

    current = 'rev-8'; // 生成→确认之间数据漂移
    await wrapper.find('.ai-gate-confirm').trigger('click');
    await flushPromises();

    expect(onConfirm).not.toHaveBeenCalled();
    expect(wrapper.text()).toContain('数据已更新');
    expect(wrapper.find('.ai-gate-retry').exists()).toBe(true);
    wrapper.unmount();
  });

  it('pending 且 revision 运行时漂移（props 更新）→ 确认入口自动切换为 retry 引导', async () => {
    const wrapper = mountGate({
      strength: 'revision-guard',
      basedOnRevision: 'rev-7',
      currentRevision: () => 'rev-7'
    });
    await nextTick();
    expect(wrapper.find('.ai-gate-confirm').exists()).toBe(true);

    await wrapper.setProps({ currentRevision: () => 'rev-8' });
    // stalePending：禁用确认、引导 retry（不进入 confirming）。
    expect(wrapper.find('.ai-gate-confirm').exists()).toBe(false);
    expect(wrapper.find('.ai-gate-retry').exists()).toBe(true);
    wrapper.unmount();
  });

  it('stale 态 retry 重建 → gate 回 pending + onRetry + 审计 retry（supersededResultId）', async () => {
    const onRetry = vi.fn();
    const onAudit = vi.fn();
    const wrapper = mountGate({
      resultId: 'r-1',
      strength: 'revision-guard',
      basedOnRevision: 'rev-7',
      currentRevision: () => 'rev-8',
      onRetry,
      onAudit
    });
    await nextTick();
    await wrapper.find('.ai-gate-retry').trigger('click');

    expect(onRetry).toHaveBeenCalledTimes(1);
    const audit = auditAt(wrapper, 0);
    expect(audit.kind).toBe('retry');
    expect(audit.resultId).toBe('r-1');
    expect(audit.supersededResultId).toBe('r-1');
    // 重建后仍 pending（新实例初始态；revision 仍漂移 → 仍引导 retry）
    expect(wrapper.find('.ai-gate-retry').exists()).toBe(true);
    wrapper.unmount();
  });
});

/* ---------------- review-min：不足保持 pending，禁止进入 confirming ---------------- */

describe('AiConfirmationGate · review-min（契约 §4.3）', () => {
  it('复核不足 → 保持 pending + 提示「还需 N 条」+ 确认按钮禁用', async () => {
    const onConfirm = vi.fn(async () => {});
    const wrapper = mountGate({
      strength: 'review-min',
      minReviewCount: 2,
      reviewedCount: 1,
      onConfirm
    });
    await nextTick();

    expect(wrapper.text()).toContain('还需 1 条人工复核');
    const confirmBtn = wrapper.find('.ai-gate-confirm');
    expect((confirmBtn.element as HTMLButtonElement).disabled).toBe(true);

    // 禁用态触发不产生确认（防御性：不发 request，不进入 confirming）
    await confirmBtn.trigger('click');
    await flushPromises();
    expect(onConfirm).not.toHaveBeenCalled();
    expect(wrapper.find('.ai-gate-tag.is-confirmed').exists()).toBe(false);
    wrapper.unmount();
  });

  it('复核补齐 → 按钮恢复可用 → 确认成功', async () => {
    const onConfirm = vi.fn(async () => {});
    const wrapper = mountGate({
      strength: 'review-min',
      minReviewCount: 2,
      reviewedCount: 1,
      onConfirm
    });
    await nextTick();
    expect((wrapper.find('.ai-gate-confirm').element as HTMLButtonElement).disabled).toBe(true);

    await wrapper.setProps({ reviewedCount: 2 });
    expect((wrapper.find('.ai-gate-confirm').element as HTMLButtonElement).disabled).toBe(false);

    await wrapper.find('.ai-gate-confirm').trigger('click');
    await flushPromises();
    expect(onConfirm).toHaveBeenCalledTimes(1);
    expect(wrapper.text()).toContain('已确认');
    wrapper.unmount();
  });

  it('minReviewCount 缺省默认 1：reviewedCount=0 时不足', async () => {
    const wrapper = mountGate({ strength: 'review-min' });
    await nextTick();
    expect(wrapper.text()).toContain('还需 1 条人工复核');
    expect((wrapper.find('.ai-gate-confirm').element as HTMLButtonElement).disabled).toBe(true);
    wrapper.unmount();
  });
});

/* ---------------- confirmed → rollback ---------------- */

describe('AiConfirmationGate · rollback（契约 §4.5 回滚审计引用原 confirmationId）', () => {
  it('confirmed 后回滚 → rolled-back + onRollback(confirmationId) + 审计 rollback', async () => {
    const onConfirm = vi.fn(async () => {});
    const onRollback = vi.fn();
    const onAudit = vi.fn();
    const wrapper = mountGate({ resultId: 'r-1', onConfirm, onRollback, onAudit });
    await nextTick();

    await wrapper.find('.ai-gate-confirm').trigger('click');
    await flushPromises();
    expect(wrapper.text()).toContain('已确认');

    await wrapper.find('.ai-gate-rollback').trigger('click');
    expect(wrapper.find('.ai-gate-tag.is-rolled-back').text()).toBe('已回滚');

    // rollback 审计引用原 confirmationId（与 confirm 一致）
    const confirmAudit = auditAt(wrapper, 0);
    const rollbackAudit = auditAt(wrapper, 1);
    expect(rollbackAudit.kind).toBe('rollback');
    expect(rollbackAudit.resultId).toBe('r-1');
    expect(rollbackAudit.confirmationId).toBe(confirmAudit.confirmationId);
    expect(rollbackAudit.confirmationId).toBeTruthy();
    expect(onRollback).toHaveBeenCalledTimes(1);
    expect(onRollback.mock.calls[0][0]).toBe(confirmAudit.confirmationId);
    wrapper.unmount();
  });
});

/* ---------------- 安全边界：description 纯文本 / 富文本互斥（契约 §4.2） ---------------- */

describe('AiConfirmationGate · 描述安全边界（契约 §4.2）', () => {
  it('description 一律按纯文本渲染（textContent 输出，不解析 HTML）', () => {
    const wrapper = mountGate({ description: '<b>加粗</b>应原样输出' });
    // 组件不解析任何 HTML：<b> 不成为元素，文本原样输出。
    expect(wrapper.find('.ai-gate-desc-text b').exists()).toBe(false);
    expect(wrapper.find('b').exists()).toBe(false);
    expect(wrapper.text()).toContain('<b>加粗</b>应原样输出');
    wrapper.unmount();
  });

  it('trustedHtml 按富文本渲染（宿主已清洗并担保可信）', () => {
    const wrapper = mountGate({ description: 'plain', trustedHtml: '<b>可信富文本</b>' });
    expect(wrapper.find('.ai-gate-desc-html b').exists()).toBe(true);
    expect(wrapper.find('.ai-gate-desc-html').text()).toBe('可信富文本');
    wrapper.unmount();
  });

  it('sanitizedHtml 渲染（宿主已完成清洗的 HTML）', () => {
    const wrapper = mountGate({ description: 'plain', sanitizedHtml: '<i>已清洗</i>' });
    expect(wrapper.find('.ai-gate-desc-html i').exists()).toBe(true);
    wrapper.unmount();
  });

  it('trustedHtml 与 sanitizedHtml 互斥：同时传入以 trustedHtml 为准并 console.warn', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const wrapper = mountGate({ trustedHtml: '<b>A</b>', sanitizedHtml: '<i>B</i>' });
    expect(wrapper.find('.ai-gate-desc-html b').exists()).toBe(true);
    expect(wrapper.find('.ai-gate-desc-html i').exists()).toBe(false);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('互斥'));
    warn.mockRestore();
    wrapper.unmount();
  });
});

/* ---------------- 可见性与 ARIA ---------------- */

describe('AiConfirmationGate · 可见性与 ARIA', () => {
  it('visible=false 时不渲染任何内容', () => {
    const wrapper = mountGate({ visible: false });
    expect(wrapper.find('.ai-gate').exists()).toBe(false);
    wrapper.unmount();
  });

  it('ARIA：role=region + aria-label；状态提示用 role=status', async () => {
    let resolveConfirm!: () => void;
    const onConfirm = vi.fn(
      () => new Promise<void>((resolve) => { resolveConfirm = resolve; })
    );
    const wrapper = mountGate({ title: '结果确认', onConfirm });
    expect(wrapper.find('.ai-gate').attributes('role')).toBe('region');
    expect(wrapper.find('.ai-gate').attributes('aria-label')).toBe('结果确认');
    await wrapper.find('.ai-gate-confirm').trigger('click');
    await nextTick();
    expect(wrapper.find('.ai-gate-body.is-busy').attributes('role')).toBe('status');
    resolveConfirm();
    await flushPromises();
    wrapper.unmount();
  });

  it('确认/拒绝/重试均为真实 <button>（原生键盘可达）', async () => {
    const wrapper = mountGate({ strength: 'review-min', minReviewCount: 2, reviewedCount: 1 });
    await nextTick();
    expect(wrapper.find('.ai-gate-confirm').element.tagName).toBe('BUTTON');
    expect(wrapper.find('.ai-gate-reject').element.tagName).toBe('BUTTON');
    wrapper.unmount();
  });
});

/* ---------------- 实例复用重置（复用组件实例 / visible 重显，契约 §4.3 retry 语义） ---------------- */

describe('AiConfirmationGate · 实例复用重置（旧 gate 态不污染新结果）', () => {
  it('更换 resultId：旧 confirmed 不残留 → 重置 pending 需重新确认，审计使用新 resultId', async () => {
    const onConfirm = vi.fn(async () => {});
    const onAudit = vi.fn();
    const wrapper = mountGate({ resultId: 'r-1', onConfirm, onAudit });
    await nextTick();

    // 旧结果确认成功
    await wrapper.find('.ai-gate-confirm').trigger('click');
    await flushPromises();
    expect(wrapper.find('.ai-gate-tag.is-confirmed').text()).toBe('已确认');

    // 宿主复用同一实例承载新结果
    await wrapper.setProps({ resultId: 'r-2' });
    expect(wrapper.find('.ai-gate-tag.is-confirmed').exists()).toBe(false);
    expect(wrapper.find('.ai-gate-confirm').exists()).toBe(true);

    // 新结果重新确认 → 审计 resultId 为新实例（旧确认不污染）
    await wrapper.find('.ai-gate-confirm').trigger('click');
    await flushPromises();
    expect(onConfirm).toHaveBeenCalledTimes(2);
    const audit = auditAt(wrapper, 1);
    expect(audit.kind).toBe('confirm');
    expect(audit.resultId).toBe('r-2');
    wrapper.unmount();
  });

  it('更换 resultId：旧 stale 不残留（新结果 revision 匹配）→ 重置 pending 可确认', async () => {
    const onConfirm = vi.fn(async () => {});
    const wrapper = mountGate({
      strength: 'revision-guard',
      basedOnRevision: 'rev-7',
      currentRevision: () => 'rev-8',
      onConfirm
    });
    await nextTick();
    expect(wrapper.text()).toContain('数据已更新'); // 旧结果 stale

    // 新结果：basedOnRevision 与当前 revision 匹配 → 挂载校验通过，回到可确认的 pending
    await wrapper.setProps({ resultId: 'r-2', basedOnRevision: 'rev-9', currentRevision: () => 'rev-9' });
    expect(wrapper.text()).not.toContain('数据已更新');
    expect(wrapper.find('.ai-gate-confirm').exists()).toBe(true);
    await wrapper.find('.ai-gate-confirm').trigger('click');
    await flushPromises();
    expect(onConfirm).toHaveBeenCalledTimes(1);
    wrapper.unmount();
  });

  it('更换 resultId：旧 rejected 不残留 → 重置 pending，拒绝理由输入被清理', async () => {
    const onReject = vi.fn();
    const wrapper = mountGate({ resultId: 'r-1', onReject });
    await nextTick();

    await wrapper.find('.ai-gate-reject').trigger('click');
    await wrapper.find('.ai-gate-reject-reason').setValue('不采纳');
    await wrapper.find('.ai-gate-reject-actions .soft-btn').trigger('click');
    expect(wrapper.find('.ai-gate-tag.is-rejected').text()).toBe('已拒绝');

    await wrapper.setProps({ resultId: 'r-2' });
    expect(wrapper.find('.ai-gate-tag.is-rejected').exists()).toBe(false);
    expect(wrapper.find('.ai-gate-confirm').exists()).toBe(true);
    // 拒绝输入框与理由已清理（rejectOpen=false）
    expect(wrapper.find('.ai-gate-reject-box').exists()).toBe(false);
    wrapper.unmount();
  });

  it('visible false→true：confirming 挂起期间隐藏重显 → 清理 confirmingLock，新结果可重新确认', async () => {
    let resolveConfirm!: () => void;
    const onConfirm = vi.fn(
      () => new Promise<void>((resolve) => { resolveConfirm = resolve; })
    );
    const wrapper = mountGate({ onConfirm });
    await nextTick();

    await wrapper.find('.ai-gate-confirm').trigger('click');
    await nextTick();
    expect(wrapper.text()).toContain('确认提交中');

    // 宿主隐藏门禁（旧确认挂起中），旧流程完成
    await wrapper.setProps({ visible: false });
    resolveConfirm();
    await flushPromises();

    // 重新显示：重置为新结果初始 pending；confirmingLock 已清理 → 可再次确认
    await wrapper.setProps({ visible: true });
    expect(wrapper.find('.ai-gate-confirm').exists()).toBe(true);
    expect(wrapper.find('.ai-gate-tag.is-confirmed').exists()).toBe(false);
    await wrapper.find('.ai-gate-confirm').trigger('click');
    await flushPromises();
    expect(onConfirm).toHaveBeenCalledTimes(2);
    wrapper.unmount();
  });

  it('visible false→true：旧 confirmed 后重显 → 重置 pending 且 confirmationId 已清理（无回滚残留）', async () => {
    const onConfirm = vi.fn(async () => {});
    const onRollback = vi.fn();
    const wrapper = mountGate({ resultId: 'r-1', onConfirm, onRollback });
    await nextTick();

    await wrapper.find('.ai-gate-confirm').trigger('click');
    await flushPromises();
    expect(wrapper.text()).toContain('已确认');
    expect(wrapper.find('.ai-gate-rollback').exists()).toBe(true);

    // 隐藏 → 重新显示：confirmed 态与回滚入口一并清空，回到 pending
    await wrapper.setProps({ visible: false });
    await wrapper.setProps({ visible: true });
    expect(wrapper.find('.ai-gate-tag.is-confirmed').exists()).toBe(false);
    expect(wrapper.find('.ai-gate-rollback').exists()).toBe(false);
    expect(wrapper.find('.ai-gate-confirm').exists()).toBe(true);
    wrapper.unmount();
  });
});
