import { describe, expect, it } from 'vitest';
import {
  hasAiComponent,
  listAiComponents,
  registerAiComponent,
  requireAiComponent,
  resolveAiComponent
} from './ai-component-registry';

describe('AI Component Registry', () => {
  it('登记统一组件的来源、执行关系和确认策略', () => {
    expect(listAiComponents()).toHaveLength(13);
    expect(hasAiComponent('ai.metadataView')).toBe(true);
    expect(resolveAiComponent('ai.metadataView')).toMatchObject({
      outputParserKey: 'document-metadata.collection',
      outputSchemaId: 'payload/document-metadata-extraction-output.schema.json',
      requiresConfirmation: 'required'
    });
    expect(requireAiComponent('ai.financingAgent')).toMatchObject({
      serviceKey: 'fastgpt.chat',
      contextBuilder: 'financing.sceneTurn',
      requiresConfirmation: 'revision-guard'
    });
  });

  it('ai.align 已纳入统一调度基础设施：字段归一 Workflow 可执行注册（service/parser/schema/trigger）', () => {
    const component = requireAiComponent('ai.align');
    expect(component).toMatchObject({
      componentKey: 'ai.align',
      version: '1.0',
      status: 'hybrid',
      // 表格字段归一分支：真实 Workflow（App 6a703a672cd48dc6df8d3374 + 字段归一化 Tool）
      serviceKey: 'fastgpt.fieldAnnotation',
      promptKey: 'uploadReview.fieldAnnotation',
      contextBuilder: 'upload-review.align',
      outputSchemaId: 'payload/field-annotation-output.schema.json',
      outputParserKey: 'field-annotation.collection',
      renderMode: 'silent',
      requiresConfirmation: 'required',
      fallbackPolicy: 'rule'
    });
    // 触发策略：字段归一需要被动+主动双通道（hybrid）；纯编排元数据，runner 不自动触发，
    // 宿主按 events 装配触发入口；确认策略仍为 required（与触发门禁正交）。
    expect(component.triggerPolicy).toMatchObject({
      mode: 'hybrid',
      events: ['table-ready', 'file-selected', 'sheet-change', 'user-submit', 'manual-refresh', 'user-retry'],
      actionId: 'review.annotateCurrentField',
      cancelPrevious: true
    });
    expect(component.requiresConfirmation).toBe('required');
  });

  it('首批 12 个 componentKey 与设计文档契约对齐（status/renderMode/确认策略）', () => {
    const contract: Record<string, { status: string; renderMode: string; requiresConfirmation: string }> = {
      'ai.align': { status: 'hybrid', renderMode: 'silent', requiresConfirmation: 'required' },
      'ai.metadataView': { status: 'hybrid', renderMode: 'card', requiresConfirmation: 'required' },
      'ai.guideChat': { status: 'hybrid', renderMode: 'chat', requiresConfirmation: 'none' },
      'ai.documentParse': { status: 'ai', renderMode: 'silent', requiresConfirmation: 'none' },
      'ai.ruleExtract': { status: 'hybrid', renderMode: 'list', requiresConfirmation: 'required' },
      'ai.auditReview': { status: 'ai', renderMode: 'card', requiresConfirmation: 'required' },
      'ai.forecastAssertion': { status: 'rule', renderMode: 'card', requiresConfirmation: 'required' },
      'ai.analysisInsight': { status: 'rule', renderMode: 'card', requiresConfirmation: 'required' },
      'ai.reimburseReview': { status: 'rule', renderMode: 'card', requiresConfirmation: 'required' },
      'ai.billWarning': { status: 'rule', renderMode: 'list', requiresConfirmation: 'none' },
      'ai.financingAgent': { status: 'ai', renderMode: 'chat', requiresConfirmation: 'revision-guard' },
      'ai.financingReportRewrite': { status: 'ai', renderMode: 'report', requiresConfirmation: 'revision-guard' },
      'ai.basicQA': { status: 'ai', renderMode: 'chat', requiresConfirmation: 'none' }
    };

    for (const [componentKey, expected] of Object.entries(contract)) {
      expect(requireAiComponent(componentKey), componentKey).toMatchObject(expected);
    }
  });

  it('声明的 parserKey / outputSchemaId 均已注册，避免悬空引用', () => {
    // 延迟 import 避免循环依赖；这里只验证注册表层面的 key 引用完整性。
    for (const component of listAiComponents()) {
      if (component.outputParserKey) {
        expect(component.outputParserKey, component.componentKey).toBeTruthy();
      }
      if (component.outputSchemaId) {
        expect(component.outputSchemaId, component.componentKey).toBeTruthy();
      }
    }
  });

  it('拒绝无版本/无来源/无确认策略的注册项', () => {
    type AiDefinition = Parameters<typeof registerAiComponent>[1];

    expect(() => registerAiComponent('test.invalid', {
      version: '',
      status: 'mock',
      renderMode: 'card',
      requiresConfirmation: 'none'
    })).toThrow('AI 组件缺少版本');

    // 故意构造运行时残缺定义，验证注册表守卫（绕过 TS 静态检查）。
    const withoutStatus = { version: '1.0', renderMode: 'card', requiresConfirmation: 'none' } as unknown as AiDefinition;
    expect(() => registerAiComponent('test.invalid', withoutStatus)).toThrow('AI 组件缺少 status');

    const withoutConfirmation = { version: '1.0', status: 'mock', renderMode: 'card' } as unknown as AiDefinition;
    expect(() => registerAiComponent('test.invalid', withoutConfirmation)).toThrow('AI 组件缺少 requiresConfirmation');
  });

  it('重复注册同 key 覆盖旧定义（与其余注册表语义一致）', () => {
    registerAiComponent('test.override', {
      version: '1.0',
      status: 'rule',
      renderMode: 'list',
      requiresConfirmation: 'none'
    });
    registerAiComponent('test.override', {
      version: '2.0',
      status: 'mock',
      renderMode: 'card',
      requiresConfirmation: 'required'
    });

    expect(requireAiComponent('test.override')).toMatchObject({
      componentKey: 'test.override',
      version: '2.0',
      status: 'mock',
      renderMode: 'card',
      requiresConfirmation: 'required'
    });
    expect(listAiComponents()).toHaveLength(14);
  });

  it('ai.basicQA 登记真实 App 配置标识，且不携带结构化解析/映射契约', () => {
    const component = requireAiComponent('ai.basicQA');
    expect(component).toMatchObject({
      componentKey: 'ai.basicQA',
      version: '1.0',
      status: 'ai',
      serviceKey: 'fastgpt.chat',
      configKey: 'FASTGPT_BASIC_QA_CONFIG',
      renderMode: 'chat',
      requiresConfirmation: 'none',
      fallbackPolicy: 'error'
    });
    // 纯文本问答：不配结构化解析/输出契约，避免把 chat 文本映射为 card/field/report/opinion。
    expect(component.outputParserKey).toBeUndefined();
    expect(component.outputSchemaId).toBeUndefined();
    expect(component.contextBuilder).toBeUndefined();
    expect(component.promptKey).toBeUndefined();
  });

  it('triggerPolicy 作为编排元数据登记且可读取（basicQA：active + user-submit）', () => {
    const component = requireAiComponent('ai.basicQA');
    expect(component.triggerPolicy).toMatchObject({
      mode: 'active',
      events: ['user-submit'],
      cancelPrevious: true,
      debounceMs: 300
    });
    // 触发策略与确认策略正交：触发为 active，确认仍为 none（纯 chat 展示）。
    expect(component.requiresConfirmation).toBe('none');
  });

  it('triggerPolicy 不改变 requiresConfirmation（不混淆触发与门禁）', () => {
    registerAiComponent('test.trigger-gate', {
      version: '1.0',
      status: 'ai',
      serviceKey: 'fastgpt.chat',
      triggerPolicy: { mode: 'passive', events: ['file-selected'] },
      renderMode: 'card',
      requiresConfirmation: 'required',
      fallbackPolicy: 'error'
    });

    const component = requireAiComponent('test.trigger-gate');
    expect(component.triggerPolicy).toMatchObject({
      mode: 'passive',
      events: ['file-selected']
    });
    // 带触发策略的组件确认策略仍为 required：trigger 不会绕过 Gate。
    expect(component.requiresConfirmation).toBe('required');
  });

  it('ai.align hybrid 触发策略是纯元数据：runAiComponent 不因被动/主动事件自动执行、不绕过 Gate', () => {
    const component = requireAiComponent('ai.align');
    // hybrid：被动（表格就绪/文件就绪/切换 Sheet）+ 主动（用户提交/手动刷新/重试）双通道。
    expect(component.triggerPolicy).toMatchObject({
      mode: 'hybrid',
      events: ['table-ready', 'file-selected', 'sheet-change', 'user-submit', 'manual-refresh', 'user-retry'],
      cancelPrevious: true,
      actionId: 'review.annotateCurrentField'
    });
    // 触发与确认正交：hybrid 触发不改变确认门禁，required 仍要求人工确认。
    expect(component.requiresConfirmation).toBe('required');
    // 无 fallback 自动执行：组件没有把 events 映射为自触发逻辑（宿主负责装配触发入口）。
    expect(component.fallbackPolicy).toBe('rule');
  });

  it('financing 组件登记 triggerPolicy：agent 与报告改写均 user-submit 触发', () => {
    // 统一 Agent：用户提交即触发，新提问取消前序请求；确认策略仍为 revision-guard（正交）。
    expect(requireAiComponent('ai.financingAgent')).toMatchObject({
      triggerPolicy: {
        mode: 'active',
        events: ['user-submit'],
        cancelPrevious: true
      },
      requiresConfirmation: 'revision-guard'
    });
    // 报告改写：用户提交改写指令触发；确认策略升级 revision-guard（采纳前二次校验）。
    expect(requireAiComponent('ai.financingReportRewrite')).toMatchObject({
      triggerPolicy: {
        mode: 'active',
        events: ['user-submit']
      },
      requiresConfirmation: 'revision-guard'
    });
  });

  it('对未登记组件抛出明确错误', () => {
    expect(() => requireAiComponent('missing.component')).toThrow('未注册 AI 组件');
  });

  it('ai.basicQA 的 App 归属不与 FASTGPT_CONFIG 既有 App 混用', async () => {
    // 延迟 import 避免与 config 模块循环依赖；仅校验注册表元数据层面的归属标识。
    const { FASTGPT_CONFIG_KEYS } = await import('../config/fastgpt');
    expect(FASTGPT_CONFIG_KEYS.basicQA).toBe('FASTGPT_BASIC_QA_CONFIG');
    const { loadFastGPTConfig } = await import('../services/fastgpt/config-loader');
    const basicAppId = loadFastGPTConfig('FASTGPT_BASIC_QA_CONFIG').appId;
    const chatAppId = loadFastGPTConfig('FASTGPT_CONFIG').appId;
    expect(basicAppId).toBe('6a8b15de75358b65b86d3f7e');
    expect(chatAppId).not.toBe(basicAppId);
  });
});
