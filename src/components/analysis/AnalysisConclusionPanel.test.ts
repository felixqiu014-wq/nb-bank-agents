/**
 * AnalysisConclusionPanel 组件测试：确认数据经规则计算后统一走 AiResultCard content 单对象。
 *
 * 覆盖：规则来源徽标、防伪文案、建议/风险完整渲染、复制/导出、空内容和待确认状态。
 * 测试 fixture 仅作为输入底表，不作为生产页面独立数据源。
 */
import { describe, expect, it, vi } from 'vitest';
import { mount, type VueWrapper } from '@vue/test-utils';
import AnalysisConclusionPanel from './AnalysisConclusionPanel.vue';
import AiResultCard from '../ai/AiResultCard.vue';
import fixture from '../../../public/data/fixtures/analysis/indicator-dataset.json';
import type { AiResultCardContent } from '../../types/ai-result';
import type { AnalysisIndicatorModel, AnalysisStore } from '../../types/business-analysis';

type PanelWrapper = VueWrapper<InstanceType<typeof AnalysisConclusionPanel>>;

const model = fixture.indicatorModel as unknown as AnalysisIndicatorModel;

/** 最小 AnalysisStore 替身：面板只读 getState().model，其余方法不参与渲染。 */
function makeStore(): AnalysisStore {
  return {
    getState: () => ({ model, scope: 'group', activeModule: 'finance', manualMetrics: {} }),
    subscribe: () => () => {},
    setScope: vi.fn(),
    setActiveModule: vi.fn(),
    applyManualMetric: vi.fn(() => ({ ok: false, message: '' })),
    getModule: vi.fn(),
    getCharts: vi.fn(),
    getAnomalies: vi.fn(() => []),
    getAnomaly: vi.fn(),
    refresh: vi.fn()
  } as unknown as AnalysisStore;
}

function mountPanel(): PanelWrapper {
  return mount(AnalysisConclusionPanel, { props: { store: makeStore(), tick: 1 } });
}

/** 以自定义 model 挂载面板（用于空结论等边界场景，避免污染共享 fixture）。 */
function mountPanelWithModel(m: AnalysisIndicatorModel): PanelWrapper {
  const store = {
    ...makeStore(),
    getState: () => ({ model: m, scope: 'group', activeModule: 'finance', manualMetrics: {} })
  };
  return mount(AnalysisConclusionPanel, { props: { store: store as AnalysisStore, tick: 1 } });
}

function buttonByText(wrapper: PanelWrapper, text: string): ReturnType<PanelWrapper['findAll']>[number] {
  const found = wrapper.findAll('button').find(button => button.text() === text);
  expect(found).toBeDefined();
  return found!;
}

describe('AnalysisConclusionPanel · AiResultCard 接入（规则来源）', () => {
  it('来源标签：规则分析 → 真实 DOM「规则分析」徽标，不伪装 AI 来源', () => {
    const wrapper = mountPanel();
    const badge = wrapper.find('.arc-badge.is-rule');
    expect(badge.exists()).toBe(true);
    expect(badge.text()).toBe('规则分析');
    expect(badge.attributes('aria-label')).toBe('规则分析');
    expect(badge.attributes('title')).toContain('当前确认数据和经营分析规则计算');
    expect(badge.attributes('title')).not.toContain('由 AI');
    // 防伪 §3.5.2：徽标 text/aria-label 均不含「AI」字样
    expect(badge.text()).not.toContain('AI');
    expect(badge.attributes('aria-label')).not.toContain('AI');
    // 标题不以「AI」开头（防伪 §3.5.3）
    expect(wrapper.find('.arc-title').text()).toBe('结论概览');
    expect(wrapper.find('.arc-title').text()).not.toContain('AI');
    wrapper.unmount();
  });

  it('防伪文案：不再展示 AI 生成误导文案，副标题明确当前确认数据与规则来源', () => {
    const wrapper = mountPanel();
    const text = wrapper.text();
    expect(text).not.toContain('由 AI 基于已确认数据');
    expect(text).not.toContain('AI 基于');
    expect(text).not.toContain('AI 生成');
    expect(text).toContain('基于当前确认数据与规则计算');
    wrapper.unmount();
  });

  it('避免重复渲染：仅渲染一个 AiResultCard（单一来源徽标 + 单一 summary）', () => {
    const wrapper = mountPanel();
    expect(wrapper.findAll('.ai-result-card')).toHaveLength(1);
    expect(wrapper.findAll('.arc-badge')).toHaveLength(1);
    expect(wrapper.findAll('.arc-summary')).toHaveLength(1);
    // 综合结论内容只出现一次
    const firstParagraph = model.conclusions.overall[0].slice(0, 16);
    expect(wrapper.text()).toContain(firstParagraph);
    wrapper.unmount();
  });

  it('综合结论：多段 overall 完整进入 summary（信息完整性）', () => {
    const wrapper = mountPanel();
    model.conclusions.overall.forEach(paragraph => {
      expect(wrapper.text()).toContain(paragraph.slice(0, 12));
    });
    wrapper.unmount();
  });

  it('优化建议：全部建议完整渲染（编号 title + 建议正文）', () => {
    const wrapper = mountPanel();
    const text = wrapper.text();
    model.conclusions.suggestions.forEach(suggestion => {
      expect(text).toContain(`优化建议 ${suggestion.priority}`);
      expect(text).toContain(suggestion.text.slice(0, 12));
    });
    wrapper.unmount();
  });

  it('潜在风险：等级/标题/触发事实/建议关注动作完整渲染', () => {
    const wrapper = mountPanel();
    const text = wrapper.text();
    model.conclusions.risks.forEach(risk => {
      expect(text).toContain(`【${risk.level}】${risk.title}`);
      expect(text).toContain(risk.fact.slice(0, 12));
      expect(text).toContain(`建议：${risk.action.slice(0, 8)}`);
    });
    wrapper.unmount();
  });

  it('content 单对象：AiResultCard 收到 content，不再透传 legacy 平铺字段（§3.7.6 迁移基线）', () => {
    const wrapper = mountPanel();
    const card = wrapper.findComponent(AiResultCard);
    expect(card.exists()).toBe(true);
    const content = card.props('content') as AiResultCardContent | undefined;
    expect(content).toBeDefined();
    expect(content!.variant).toBe('card');
    expect(content!.title).toBe('结论概览');
    // content 内数据完整：summary 含综合结论段落，items 含优化建议与风险
    expect(content!.summary).toContain(model.conclusions.overall[0].slice(0, 12));
    expect(content!.items?.some(item => item.title.includes('优化建议'))).toBe(true);
    expect(content!.items?.some(item => item.title.includes('【高】'))).toBe(true);
    // legacy 平铺字段不再透传（迁移完成标志，AiResultCard 侧同时提供会告警）。
    // 无默认值的字段为 undefined；items/fields/evidence 因组件内 withDefaults 默认值为 []，
    // 若面板仍显式传 :items 会得到实际数组（此处为 [] 即证明未透传）。
    expect(card.props('title')).toBeUndefined();
    expect(card.props('summary')).toBeUndefined();
    expect(card.props('verdict')).toBeUndefined();
    expect(card.props('items')).toEqual([]);
    expect(card.props('fields')).toEqual([]);
    wrapper.unmount();
  });

  it('运行时消费：规则结论经 content 渲染到真实 DOM（summary + items），无「无内容」占位', () => {
    const wrapper = mountPanel();
    expect(wrapper.find('.arc-summary').exists()).toBe(true);
    expect(wrapper.find('.arc-summary').text()).toContain(model.conclusions.overall[0].slice(0, 12));
    expect(wrapper.findAll('.arc-item').length).toBeGreaterThan(0);
    expect(wrapper.find('.arc-empty').exists()).toBe(false);
    expect(wrapper.find('.arc-invalid').exists()).toBe(false);
    wrapper.unmount();
  });

  it('done 空内容：结论数据缺失时渲染「无内容」占位，标题/来源徽标照常（§3.7.5）', () => {
    const wrapper = mountPanelWithModel({
      ...model,
      conclusions: { overall: [], suggestions: [], risks: [] }
    });
    const empty = wrapper.find('.arc-empty');
    expect(empty.exists()).toBe(true);
    expect(empty.text()).toBe('无内容');
    // 标题与来源徽标不随空内容消失
    expect(wrapper.find('.arc-title').text()).toBe('结论概览');
    expect(wrapper.find('.arc-badge.is-rule').exists()).toBe(true);
    expect(wrapper.find('.arc-summary').exists()).toBe(false);
    wrapper.unmount();
  });

  it('stage gate：仅只读「待确认」标签，不渲染可落库的确认动作', () => {
    const wrapper = mountPanel();
    const gate = wrapper.find('.arc-gate.is-pending');
    expect(gate.exists()).toBe(true);
    expect(gate.text()).toBe('待确认');
    expect(gate.attributes('role')).toBe('status');
    // 面板内所有按钮都不含「确认/拒绝」语义（不接人工确认、不落库）
    const buttonTexts = wrapper.findAll('button').map(button => button.text());
    expect(buttonTexts.some(text => text.includes('确认') || text.includes('拒绝'))).toBe(false);
    wrapper.unmount();
  });

  it('导出按钮：复制全文写入剪贴板（内容带规则数据来源标注）', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });

    const wrapper = mountPanel();
    expect(buttonByText(wrapper, '复制全文').exists()).toBe(true);

    await buttonByText(wrapper, '复制全文').trigger('click');
    expect(writeText).toHaveBeenCalledTimes(1);
    const copied = writeText.mock.calls[0][0] as string;
    expect(copied).toContain('经营分析报告');
    expect(copied).toContain('当前确认数据 + 经营分析规则');
    expect(wrapper.emitted('toast')?.[0]).toEqual(['分析结论已复制到剪贴板']);
    wrapper.unmount();
  });

  it('导出报告口径：包含当前确认数据与规则说明，不含虚构数据源表述', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });

    const wrapper = mountPanel();
    await buttonByText(wrapper, '复制全文').trigger('click');
    const copied = writeText.mock.calls[0][0] as string;
    expect(copied).toContain('当前确认数据 + 经营分析规则');
    expect(copied).toContain('本报告基于当前确认数据生成');
    // 不再出现真实数据源表述（防止与固定 mock 口径冲突）
    expect(copied).not.toContain('基于已上传财务报表');
    expect(copied).not.toContain('银行流水');
    expect(copied).not.toContain('总账/明细账');
    expect(copied).not.toContain('可回溯至对应的公式');
    wrapper.unmount();
  });

  it('导出按钮：一键导出 Word 报告触发下载与 toast', async () => {
    const createObjectURL = vi.fn(() => 'blob:mock-word');
    const revokeObjectURL = vi.fn();
    // jsdom 未实现 URL.createObjectURL / revokeObjectURL，测试环境补齐。
    Object.defineProperty(URL, 'createObjectURL', { value: createObjectURL, configurable: true, writable: true });
    Object.defineProperty(URL, 'revokeObjectURL', { value: revokeObjectURL, configurable: true, writable: true });
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});

    const wrapper = mountPanel();
    expect(buttonByText(wrapper, '一键导出 Word 报告').exists()).toBe(true);

    await buttonByText(wrapper, '一键导出 Word 报告').trigger('click');
    expect(createObjectURL).toHaveBeenCalledTimes(1);
    expect(clickSpy).toHaveBeenCalledTimes(1);
    expect(revokeObjectURL).toHaveBeenCalledTimes(1);
    expect(wrapper.emitted('toast')?.[0]).toEqual(['经营分析报告已导出 Word']);
    clickSpy.mockRestore();
    wrapper.unmount();
  });
});
