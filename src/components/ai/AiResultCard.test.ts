/**
 * AiResultCard 组件测试（契约 §3）。
 *
 * 覆盖：card/band/field/report/chat/opinion 六种最小变体；idle/loading/streaming/done/error
 * 状态；真实来源徽标（rule/mock 禁止「AI」字样，防伪 §3.5）；ai/hybrid 无 evidence 显示
 * 「无依据」占位（§3.4）；证据跳转事件（onEvidenceJump，含「近似定位」标注）；retry 事件；
 * gate 状态只读标签；band 编辑提交；report 采纳=confirm 事件；真实 DOM 与 ARIA。
 *
 * 组件不直接写 Store：确认/重试/证据跳转均经事件回调上抛由宿主处理（契约 §3.1）。
 */

import { describe, expect, it, vi } from 'vitest';
import { mount, type VueWrapper } from '@vue/test-utils';
import AiResultCard from './AiResultCard.vue';
import type { AiConfirmPayload, AiEvidence, ResultOrigin } from '../../types/ai-result';

type CardWrapper = VueWrapper<InstanceType<typeof AiResultCard>>;

function mountCard(overrides: Record<string, unknown> = {}): CardWrapper {
  return mount(AiResultCard, {
    props: {
      componentKey: 'ai.auditReview',
      resultId: 'r-1',
      variant: 'card',
      stage: { kind: 'done', gate: 'none' },
      provenance: { origin: 'ai', streamed: false },
      ...overrides
    }
  });
}

const quoteEvidence: AiEvidence[] = [{ id: 'e1', kind: 'quote', text: '原文依据', refId: 'doc#p3' }];

/* ---------------- 六种最小变体（契约 §3.6） ---------------- */

describe('AiResultCard · 变体渲染（§3.6）', () => {
  it('card：verdict + summary + 结构化 items', () => {
    const wrapper = mountCard({
      title: '审核结论',
      verdict: { status: 'PASS', label: '通过', tone: 'pass' },
      summary: '综合判定通过',
      items: [{ id: 'i1', level: 'warn', title: '金额超限', text: '单笔金额超制度上限', action: '补充说明' }]
    });
    expect(wrapper.text()).toContain('审核结论');
    expect(wrapper.text()).toContain('PASS');
    expect(wrapper.text()).toContain('通过');
    expect(wrapper.text()).toContain('金额超限');
    expect(wrapper.text()).toContain('建议：补充说明');
    wrapper.unmount();
  });

  it('band：一句话结论带；editable 时提供编辑入口', async () => {
    const onEditCommit = vi.fn();
    const wrapper = mountCard({
      variant: 'band',
      summary: '整体风险可控',
      editable: true,
      onEditCommit
    });
    expect(wrapper.find('.arc-band-text').text()).toBe('整体风险可控');
    expect(wrapper.text()).toContain('编辑后需重新确认');

    await wrapper.find('.arc-band-edit-btn').trigger('click');
    await wrapper.find('.arc-band-edit').setValue('整体风险偏高');
    await wrapper.find('.arc-band-actions .soft-btn').trigger('click');
    expect(onEditCommit).toHaveBeenCalledWith('整体风险偏高');
    wrapper.unmount();
  });

  it('field：label + value + needsReview 徽标 + 低置信徽标 + 字段级证据', async () => {
    const onEvidenceJump = vi.fn();
    const wrapper = mountCard({
      variant: 'field',
      provenance: { origin: 'hybrid', streamed: false, detail: '字段抽取由 AI，阈值判定由规则' },
      fields: [
        {
          fieldId: 'f1',
          key: 'amount',
          label: '金额',
          value: '1,200,000',
          confidence: 0.45,
          needsReview: true,
          editable: true,
          evidence: [{ id: 'fe1', kind: 'source', text: '发票 P3', refId: 'doc#p3' }]
        }
      ],
      onEvidenceJump
    });
    expect(wrapper.text()).toContain('金额');
    expect(wrapper.text()).toContain('1,200,000');
    expect(wrapper.text()).toContain('待人工复核');
    expect(wrapper.text()).toContain('低置信');
    expect(wrapper.text()).toContain('45%');

    // 字段级证据跳转
    await wrapper.find('.arc-evidence-jump').trigger('click');
    expect(onEvidenceJump).toHaveBeenCalledTimes(1);
    wrapper.unmount();
  });

  it('report：底稿/草案对照 + 采纳/拒绝（采纳 = confirm 事件）', async () => {
    const onConfirm = vi.fn();
    const onReject = vi.fn();
    const wrapper = mountCard({
      variant: 'report',
      report: {
        draftId: 'd1',
        baseText: '底稿内容',
        draftText: '草案内容',
        diffSummary: '改写 3 处'
      },
      onConfirm,
      onReject
    });
    expect(wrapper.text()).toContain('底稿内容');
    expect(wrapper.text()).toContain('草案内容');
    expect(wrapper.text()).toContain('改写 3 处');

    await wrapper.find('.arc-report-actions .primary-btn').trigger('click');
    const payload = onConfirm.mock.calls[0][0] as AiConfirmPayload;
    expect(payload.resultId).toBe('r-1');
    expect(payload.confirmationId).toBeTruthy();
    expect(payload.before).toBe('底稿内容');
    expect(payload.after).toBe('草案内容');

    await wrapper.find('.arc-report-actions .ghost-btn').trigger('click');
    expect(onReject).toHaveBeenCalled();
    wrapper.unmount();
  });

  it('chat：summary + chatAction（确认由 Gate 承载，卡片内不重复按钮）', () => {
    const wrapper = mountCard({
      variant: 'chat',
      summary: '建议调整融资结构',
      chatAction: { actionId: 'adjust-mix', description: '调整融资比例' }
    });
    expect(wrapper.text()).toContain('建议调整融资结构');
    expect(wrapper.text()).toContain('adjust-mix');
    expect(wrapper.text()).toContain('调整融资比例');
    // 卡片内不渲染确认按钮
    expect(wrapper.find('button').exists()).toBe(false);
    wrapper.unmount();
  });

  it('opinion：建议动作三态 + 正文（rule 来源默认「规则判定」徽标）', () => {
    const wrapper = mountCard({
      variant: 'opinion',
      provenance: { origin: 'rule', streamed: false },
      opinion: { type: 'return', text: '退回补充三单匹配说明' }
    });
    expect(wrapper.text()).toContain('退回修改');
    expect(wrapper.text()).toContain('退回补充三单匹配说明');
    expect(wrapper.find('.arc-badge.is-rule').text()).toBe('规则判定');
    wrapper.unmount();
  });
});

/* ---------------- 生成侧状态机（契约 §3.3） ---------------- */

describe('AiResultCard · 状态渲染（§3.3）', () => {
  it('idle：不渲染任何内容', () => {
    const wrapper = mountCard({ stage: { kind: 'idle' } });
    expect(wrapper.find('.arc-idle').exists()).toBe(true);
    expect(wrapper.text()).toBe('');
    wrapper.unmount();
  });

  it('loading：streamed=false 时无「流式/生成中」文案（防伪 §3.5.1）', () => {
    const wrapper = mountCard({ stage: { kind: 'loading' } });
    expect(wrapper.text()).toContain('加载中');
    expect(wrapper.text()).not.toContain('流式');
    expect(wrapper.text()).not.toContain('生成中');
    wrapper.unmount();
  });

  it('loading：streamed=true 时允许「流式生成」文案', () => {
    const wrapper = mountCard({
      stage: { kind: 'loading' },
      provenance: { origin: 'ai', streamed: true }
    });
    expect(wrapper.text()).toContain('流式生成');
    wrapper.unmount();
  });

  it('streaming + streamed=true：展示「流式生成中…」', () => {
    const wrapper = mountCard({
      stage: { kind: 'streaming' },
      provenance: { origin: 'ai', streamed: true },
      summary: '增量内容'
    });
    expect(wrapper.text()).toContain('增量内容');
    expect(wrapper.text()).toContain('流式生成中');
    wrapper.unmount();
  });

  it('streaming + streamed=false：仅纯视觉光标，无「流式/生成中」文案（打字机 ≠ 流式）', () => {
    const wrapper = mountCard({
      stage: { kind: 'streaming' },
      provenance: { origin: 'ai', streamed: false },
      summary: '增量内容'
    });
    expect(wrapper.find('.arc-cursor').exists()).toBe(true);
    expect(wrapper.text()).not.toContain('流式');
    expect(wrapper.text()).not.toContain('生成中');
    wrapper.unmount();
  });

  it('error：展示 message + retry 入口（retryable）；点击触发 onRetry', async () => {
    const onRetry = vi.fn();
    const wrapper = mountCard({
      stage: { kind: 'error', retryable: true, message: '引擎超时' },
      onRetry
    });
    expect(wrapper.find('.arc-error').attributes('role')).toBe('alert');
    expect(wrapper.text()).toContain('引擎超时');
    await wrapper.find('.arc-retry').trigger('click');
    expect(onRetry).toHaveBeenCalledTimes(1);
    wrapper.unmount();
  });

  it('error：retryable=false 时不渲染重试按钮', () => {
    const wrapper = mountCard({ stage: { kind: 'error', retryable: false, message: '失败' } });
    expect(wrapper.find('.arc-retry').exists()).toBe(false);
    wrapper.unmount();
  });

  it('done：渲染内容 + gate 状态只读标签', () => {
    const wrapper = mountCard({
      stage: { kind: 'done', gate: 'pending' },
      summary: '结论完成',
      provenance: { origin: 'rule', streamed: false }
    });
    expect(wrapper.text()).toContain('结论完成');
    expect(wrapper.find('.arc-gate.is-pending').text()).toBe('待确认');
    wrapper.unmount();
  });
});

/* ---------------- 统一 content 消费（契约 §3.7.5/§3.7.6） ---------------- */

describe('AiResultCard · 统一 content 消费（§3.7）', () => {
  it('content 单对象：六变体按 content 渲染（card 示例），无需 legacy 平铺字段', () => {
    const wrapper = mountCard({
      content: {
        variant: 'card',
        title: 'AI 审核结论',
        summary: '综合判定通过',
        verdict: { status: 'PASS', label: '通过', tone: 'pass' },
        items: [{ id: 'i1', level: 'warn', title: '金额超限', text: '单笔金额超制度上限', action: '补充说明' }],
        evidence: quoteEvidence
      }
    });
    expect(wrapper.text()).toContain('AI 审核结论');
    expect(wrapper.text()).toContain('PASS');
    expect(wrapper.text()).toContain('通过');
    expect(wrapper.text()).toContain('金额超限');
    expect(wrapper.text()).toContain('建议：补充说明');
    expect(wrapper.text()).toContain('原文依据');
    expect(wrapper.find('.arc-no-evidence').exists()).toBe(false);
    wrapper.unmount();
  });

  it('content 与 legacy 同时提供 → 以 content 为准并 console.warn（§3.7.6 P2）', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const wrapper = mountCard({
      variant: 'band',
      content: { variant: 'band', title: 'content 标题', summary: 'content 结论' },
      title: 'legacy 标题',
      summary: 'legacy 结论'
    });
    // content 优先：legacy 文本不进入真实 DOM
    expect(wrapper.find('.arc-band-text').text()).toBe('content 结论');
    expect(wrapper.text()).not.toContain('legacy 结论');
    expect(wrapper.find('.arc-title').text()).toBe('content 标题');
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('以 content 为准'));
    warn.mockRestore();
    wrapper.unmount();
  });

  it('content 缺失 → legacy 平铺字段经 legacyPropsToContent 过渡渲染（向后兼容 §3.7.6）', () => {
    const wrapper = mountCard({ variant: 'band', title: 'legacy 标题', summary: 'legacy 结论' });
    expect(wrapper.find('.arc-band-text').text()).toBe('legacy 结论');
    expect(wrapper.find('.arc-title').text()).toBe('legacy 标题');
    wrapper.unmount();
  });

  it('不匹配内容：content.variant !== props.variant → 忽略 content + console.error + legacy 照常渲染（§3.7.5）', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const wrapper = mountCard({
      variant: 'card',
      content: { variant: 'band', summary: 'band 内容' },
      summary: 'legacy 卡结论'
    });
    // content 被忽略：band 内容不出现
    expect(wrapper.text()).not.toContain('band 内容');
    // legacy fallback 照常渲染
    expect(wrapper.find('.arc-card').exists()).toBe(true);
    expect(wrapper.find('.arc-summary').text()).toBe('legacy 卡结论');
    expect(error).toHaveBeenCalledWith(expect.stringContaining('不匹配'));
    error.mockRestore();
    wrapper.unmount();
  });

  it('非法内容：未知 variant → 渲染「不支持的内容类型」占位 + console.error，不崩溃（§3.7.5）', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const wrapper = mountCard({
      content: { variant: 'unknown' as never, summary: 'x' }
    });
    expect(wrapper.find('.arc-invalid').exists()).toBe(true);
    expect(wrapper.text()).toContain('不支持的内容类型');
    // 内容区不渲染（div.arc-card 为内容容器；根 section 恒带 arc-card 类，需用标签区分）
    expect(wrapper.find('div.arc-card').exists()).toBe(false);
    expect(error).toHaveBeenCalledWith(expect.stringContaining('结构非法'));
    error.mockRestore();
    wrapper.unmount();
  });

  it('done 空内容：无核心字段 → 「无内容」占位 + console.warn；标题/来源徽标照常（§3.7.5）', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const wrapper = mountCard({
      variant: 'band',
      title: '标题照常',
      provenance: { origin: 'rule', streamed: false }
    });
    const empty = wrapper.find('.arc-empty');
    expect(empty.exists()).toBe(true);
    expect(empty.text()).toBe('无内容');
    expect(wrapper.find('.arc-title').text()).toBe('标题照常');
    expect(wrapper.find('.arc-badge.is-rule').exists()).toBe(true);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('无内容'));
    warn.mockRestore();
    wrapper.unmount();
  });

  it('非 done（streaming）空内容 → 不渲染「无内容」占位，也不渲染空白内容区', () => {
    const wrapper = mountCard({
      stage: { kind: 'streaming' },
      provenance: { origin: 'ai', streamed: false }
    });
    expect(wrapper.find('.arc-empty').exists()).toBe(false);
    // 内容区不渲染（div.arc-card 为内容容器；根 section 恒带 arc-card 类，需用标签区分）
    expect(wrapper.find('div.arc-card').exists()).toBe(false);
    wrapper.unmount();
  });

  it('field 变体：content.fields 空载体 → 空内容占位；提供字段 → 正常渲染', () => {
    const empty = mountCard({
      variant: 'field',
      content: { variant: 'field', fields: [] }
    });
    expect(empty.find('.arc-empty').exists()).toBe(true);
    empty.unmount();

    const filled = mountCard({
      variant: 'field',
      content: {
        variant: 'field',
        fields: [
          { fieldId: 'f1', key: 'amount', label: '金额', value: '100', needsReview: false, editable: false, evidence: [] }
        ]
      }
    });
    expect(filled.find('.arc-field-label').text()).toBe('金额');
    filled.unmount();
  });

  it('content 场景下证据缺失：ai/hybrid 无 evidence → 「无依据」占位照常（§3.4 不因 content 迁移回归）', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const wrapper = mountCard({
      content: { variant: 'card', title: 'AI 结论', summary: '无证据结论' }
    });
    expect(wrapper.find('.arc-no-evidence').text()).toContain('无依据');
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('缺少 evidence'));
    warn.mockRestore();
    wrapper.unmount();
  });
});

/* ---------------- 来源徽标（契约 §2.2 防伪） ---------------- */

describe('AiResultCard · 来源徽标（§2.2 防伪）', () => {
  it.each<[ResultOrigin, string]>([
    ['rule', '规则判定'],
    ['mock', '演示数据'],
    ['ai', 'AI 生成'],
    ['hybrid', '规则 + AI'],
    ['human', '人工录入']
  ])('origin=%s → 徽标「%s」（aria-label 一致）', (origin, label) => {
    const wrapper = mountCard({ provenance: { origin, streamed: false } });
    const badge = wrapper.find('.arc-badge');
    expect(badge.exists()).toBe(true);
    expect(badge.text()).toBe(label);
    expect(badge.attributes('aria-label')).toBe(label);
    wrapper.unmount();
  });

  it('rule/mock 徽标不含「AI」字样（含 aria-label/title，防伪 §3.5.2）', () => {
    const rule = mountCard({ provenance: { origin: 'rule', streamed: false } });
    expect(rule.find('.arc-badge').text()).not.toContain('AI');
    expect(rule.find('.arc-badge').attributes('aria-label')).not.toContain('AI');
    rule.unmount();

    const mock = mountCard({ provenance: { origin: 'mock', streamed: false } });
    expect(mock.find('.arc-badge').text()).not.toContain('AI');
    expect(mock.find('.arc-badge').attributes('aria-label')).not.toContain('AI');
    mock.unmount();
  });

  it('自定义 label 生效（业务精确文案），rule 来源仍禁止「AI」', () => {
    const wrapper = mountCard({
      provenance: { origin: 'rule', label: '制度规则复核', streamed: false }
    });
    expect(wrapper.find('.arc-badge').text()).toBe('制度规则复核');
    wrapper.unmount();
  });

  it('未知来源 → 不渲染任何徽标（宁缺毋伪装）并 console.warn', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const wrapper = mountCard({ provenance: { origin: 'robot' as never, streamed: false } });
    expect(wrapper.find('.arc-badge').exists()).toBe(false);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('未知来源'));
    warn.mockRestore();
    wrapper.unmount();
  });

  it('rule/mock 自定义 label 含「AI」→ 回退安全默认标签，不渲染到 text/aria/title（§3.5.2）', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const wrapper = mountCard({
      provenance: { origin: 'rule', label: 'AI 复核意见', streamed: false }
    });
    const badge = wrapper.find('.arc-badge');
    // 真实 DOM：text / aria-label / title 均为安全默认「规则判定」，绝不出现「AI 复核意见」。
    expect(badge.exists()).toBe(true);
    expect(badge.text()).toBe('规则判定');
    expect(badge.text()).not.toContain('AI');
    expect(badge.attributes('aria-label')).toBe('规则判定');
    expect(badge.attributes('title')).toBe('规则判定');
    expect(wrapper.text()).not.toContain('AI 复核意见');
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('已回退安全默认标签'));
    warn.mockRestore();
    wrapper.unmount();
  });

  it('rule/mock 标题以「AI」开头 → 真实 DOM 去除前缀输出并 warn（§3.5.3）', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const wrapper = mountCard({
      title: 'AI 复核意见',
      provenance: { origin: 'rule', streamed: false }
    });
    const titleEl = wrapper.find('.arc-title');
    // 真实 DOM：标题不原样输出，去除「AI」前缀（如「AI 复核意见」→「复核意见」）。
    expect(titleEl.exists()).toBe(true);
    expect(titleEl.text()).toBe('复核意见');
    expect(titleEl.text()).not.toContain('AI');
    expect(wrapper.text()).not.toContain('AI 复核意见');
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('已去除前缀'));
    warn.mockRestore();
    wrapper.unmount();
  });
});

/* ---------------- 证据与无依据占位（契约 §3.4） ---------------- */

describe('AiResultCard · 证据与无依据占位（§3.4）', () => {
  it('ai/hybrid 无 evidence → 渲染「无依据」占位并记 P1 警告', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const wrapper = mountCard({
      provenance: { origin: 'ai', streamed: false },
      summary: '结论'
    });
    expect(wrapper.find('.arc-no-evidence').text()).toContain('无依据');
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('缺少 evidence'));
    warn.mockRestore();
    wrapper.unmount();
  });

  it('ai 有 evidence → 渲染证据、无占位', () => {
    const wrapper = mountCard({ provenance: { origin: 'ai', streamed: false }, evidence: quoteEvidence });
    expect(wrapper.text()).toContain('原文依据');
    expect(wrapper.find('.arc-no-evidence').exists()).toBe(false);
    wrapper.unmount();
  });

  it('rule 无 evidence → 不显示「无依据」占位（规则结论的证据要求不强制占位）', () => {
    const wrapper = mountCard({ provenance: { origin: 'rule', streamed: false }, summary: '规则判定' });
    expect(wrapper.find('.arc-no-evidence').exists()).toBe(false);
    wrapper.unmount();
  });

  it('证据跳转：refId 存在 → 真实 button，click 触发 onEvidenceJump(evidence)', async () => {
    const onEvidenceJump = vi.fn();
    const wrapper = mountCard({ evidence: quoteEvidence, onEvidenceJump });
    const jump = wrapper.find('.arc-evidence-jump');
    // 原生 <button>：键盘可达（Enter/Space 由浏览器激活）
    expect(jump.element.tagName).toBe('BUTTON');
    await jump.trigger('click');
    expect(onEvidenceJump).toHaveBeenCalledWith(quoteEvidence[0]);
    wrapper.unmount();
  });

  it('证据无 refId 但有 location → 可跳转（弱定位）并标注「近似定位」', () => {
    const wrapper = mountCard({
      evidence: [{ id: 'e2', kind: 'source', text: '数据源', location: '表3' }]
    });
    const jump = wrapper.find('.arc-evidence-jump');
    expect(jump.exists()).toBe(true);
    expect(jump.classes()).toContain('is-approx');
    expect(wrapper.text()).toContain('近似定位');
    wrapper.unmount();
  });

  it('证据无 refId 无 location → 静态展示（不可跳转）', () => {
    const wrapper = mountCard({
      evidence: [{ id: 'e3', kind: 'annotation', text: '批注' }]
    });
    expect(wrapper.find('.arc-evidence-jump').exists()).toBe(false);
    expect(wrapper.find('.arc-evidence-static').exists()).toBe(true);
    wrapper.unmount();
  });
});

/* ---------------- ARIA 与安全 ---------------- */

describe('AiResultCard · ARIA 与安全', () => {
  it('根元素带 data-result-id / data-component-key（结果实例可定位）', () => {
    const wrapper = mountCard({ resultId: 'r-9', componentKey: 'ai.forecastAssertion' });
    expect(wrapper.find('.ai-result-card').attributes('data-result-id')).toBe('r-9');
    expect(wrapper.find('.ai-result-card').attributes('data-component-key')).toBe('ai.forecastAssertion');
    wrapper.unmount();
  });

  it('loading/streaming/gate 状态均以 role=status 表达（ARIA 实时提示）', () => {
    const loading = mountCard({ stage: { kind: 'loading' } });
    expect(loading.find('.arc-loading').attributes('role')).toBe('status');
    loading.unmount();

    const streaming = mountCard({
      stage: { kind: 'streaming' },
      provenance: { origin: 'ai', streamed: true }
    });
    expect(streaming.find('.arc-streaming').attributes('role')).toBe('status');
    streaming.unmount();

    const done = mountCard({ stage: { kind: 'done', gate: 'confirmed' } });
    expect(done.find('.arc-gate').attributes('role')).toBe('status');
    done.unmount();
  });
});
