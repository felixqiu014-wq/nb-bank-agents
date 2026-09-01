// AI 组件注册表：登记 UI 能力与 Prompt、Context、Service、Schema 的唯一关系。
// 这里只保存编排元数据；业务页面迁移到统一组件属于 A2/A3，不在本文件隐式完成。

export type AiComponentStatus = 'rule' | 'mock' | 'ai' | 'hybrid';
export type AiRenderMode =
  | 'chat'
  | 'card'
  | 'band'
  | 'strip'
  | 'list'
  | 'annotation'
  | 'badge'
  | 'report'
  | 'silent';
export type AiConfirmationPolicy = 'none' | 'required' | 'revision-guard';
export type AiFallbackPolicy = 'none' | 'rule' | 'mock' | 'error';

/** 触发模式：active=主动触发（用户提交/操作）；passive=被动/后台（如文件就绪）；hybrid=两者结合。 */
export type AiTriggerMode = 'active' | 'passive' | 'hybrid';

/**
 * 触发策略契约（与 requiresConfirmation 正交）：
 * 只描述「何时触发 / 如何去重 / 是否取消前序」，不描述「结果是否需要人工确认」。
 * 纯编排元数据：runner 不因 triggerPolicy 自动执行请求，也不绕过任何 Gate。
 * 宿主（页面适配器）按本契约装配触发入口，本注册表不直接调度。
 */
export interface AiTriggerPolicy {
  mode: AiTriggerMode;
  /** 触发事件名，如 'user-submit' / 'file-selected' / 'scroll-idle'。 */
  events?: string[];
  /** 关联的动作标识（宿主命令/动作面板使用）。 */
  actionId?: string;
  /** 去重键模板；相同 dedupeKey 的请求在宿主层去重。 */
  dedupeKey?: string;
  /** 新触发是否取消前序未完成请求。 */
  cancelPrevious?: boolean;
  /** 防抖窗口（毫秒）。 */
  debounceMs?: number;
}

export interface AiComponentDefinition {
  componentKey?: string;
  version: string;
  status: AiComponentStatus;
  serviceKey?: string;
  /**
   * FastGPT 配置标识（对应 src/config/fastgpt.ts 的 FASTGPT_CONFIG_KEYS）。
   * 仅作为编排元数据登记真实 App 归属；运行时由调用方通过 payload.configKey
   * 显式传入统一 Service（fastgpt.chat 默认 FASTGPT_CONFIG，组件不自行劫持）。
   */
  configKey?: string;
  /**
   * 触发策略（可选）：描述「何时触发」，与 requiresConfirmation（是否需确认）正交。
   * 纯元数据，runner 不会因 triggerPolicy 自动执行或绕过 Gate。
   */
  triggerPolicy?: AiTriggerPolicy;
  promptKey?: string;
  contextBuilder?: string;
  outputSchemaId?: string;
  outputParserKey?: string;
  renderMode: AiRenderMode;
  requiresConfirmation: AiConfirmationPolicy;
  fallbackPolicy?: AiFallbackPolicy;
  [key: string]: unknown;
}

export interface RegisteredAiComponent extends AiComponentDefinition {
  componentKey: string;
}

const components = new Map<string, RegisteredAiComponent>();

export function registerAiComponent(
  componentKey: string,
  definition: AiComponentDefinition
): RegisteredAiComponent {
  if (!componentKey) throw new Error('缺少 componentKey');
  if (!definition.version) throw new Error(`AI 组件缺少版本：${componentKey}`);
  if (!definition.status) throw new Error(`AI 组件缺少 status：${componentKey}`);
  if (!definition.renderMode) throw new Error(`AI 组件缺少 renderMode：${componentKey}`);
  if (!definition.requiresConfirmation) {
    throw new Error(`AI 组件缺少 requiresConfirmation：${componentKey}`);
  }
  // 重复注册同 key 会覆盖旧定义；与 prompt-template / service / schema 注册表语义一致，
  // 允许业务层对内置组件做定向覆盖，因此这里不拦截重复 key。
  const component: RegisteredAiComponent = { ...definition, componentKey };
  components.set(componentKey, component);
  return component;
}

export function resolveAiComponent(componentKey: string): RegisteredAiComponent | null {
  return componentKey ? components.get(componentKey) || null : null;
}

export function requireAiComponent(componentKey: string): RegisteredAiComponent {
  const component = resolveAiComponent(componentKey);
  if (!component) throw new Error(`未注册 AI 组件：${componentKey}`);
  return component;
}

export function hasAiComponent(componentKey: string): boolean {
  return components.has(componentKey);
}

export function listAiComponents(): RegisteredAiComponent[] {
  return [...components.values()];
}

const definitions: Array<[string, AiComponentDefinition]> = [
  // ai.align：表格字段归一 + 文档要素提取的统一编排入口。
  // 已纳入统一调度基础设施（字段归一 Workflow 已修复并发布，输出 field_mapping_collection）：
  // - 表格分支：serviceKey=fastgpt.fieldAnnotation（App 6a703a672cd48dc6df8d3374 + 字段归一化 Tool），
  //   prompt 复用 uploadReview.fieldAnnotation，{{payloadJson}} 由 upload-review.align Context Builder 注入；
  //   outputParserKey/outputSchemaId 保证 field_mapping_collection 提取 + reviewFields fail-closed 校验。
  // - 文档要素分支（document_metadata_collection）契约字段不完整（缺 confidence/requiresReview/evidence），
  //   不固化到本组件；对应阻塞测试见 ai-runner.test.ts（ai.metadataView 无 serviceKey）。
  // 触发策略：字段归一需要被动+主动双通道（hybrid）——
  // 被动：表格就绪/文件就绪/切换 Sheet 后自动对齐（table-ready/file-selected/sheet-change）；
  // 主动：用户点击「AI 辅助对齐」/ 手动刷新/重试（user-submit/manual-refresh/user-retry）。
  // 纯编排元数据，runner 不因 triggerPolicy 自动执行；宿主（页面适配器）按 events 装配触发入口，
  // 新触发取消前序对齐请求（cancelPrevious，页面 autoAlignRunning 语义）；
  // 确认策略仍为 required（与触发策略正交，不因 hybrid 绕过 Gate）。
  ['ai.align', {
    version: '1.0',
    status: 'hybrid',
    serviceKey: 'fastgpt.fieldAnnotation',
    promptKey: 'uploadReview.fieldAnnotation',
    contextBuilder: 'upload-review.align',
    outputSchemaId: 'payload/field-annotation-output.schema.json',
    outputParserKey: 'field-annotation.collection',
    triggerPolicy: {
      mode: 'hybrid',
      events: ['table-ready', 'file-selected', 'sheet-change', 'user-submit', 'manual-refresh', 'user-retry'],
      actionId: 'review.annotateCurrentField',
      cancelPrevious: true
    },
    renderMode: 'silent',
    requiresConfirmation: 'required',
    fallbackPolicy: 'rule'
  }],
  ['ai.metadataView', {
    version: '1.0',
    status: 'hybrid',
    contextBuilder: 'upload-review.metadata',
    outputSchemaId: 'payload/document-metadata-extraction-output.schema.json',
    outputParserKey: 'document-metadata.collection',
    renderMode: 'card',
    requiresConfirmation: 'required',
    fallbackPolicy: 'none'
  }],
  ['ai.guideChat', {
    version: '1.0',
    status: 'hybrid',
    serviceKey: 'fastgpt.chat',
    promptKey: 'uploadReview.guideQuestion',
    contextBuilder: 'upload-review.guide-chat',
    outputSchemaId: 'service/fastgpt-chat-output.schema.json',
    outputParserKey: 'json',
    renderMode: 'chat',
    requiresConfirmation: 'none',
    fallbackPolicy: 'rule'
  }],
  ['ai.documentParse', {
    version: '1.0',
    status: 'ai',
    serviceKey: 'fastgpt.documentParse',
    promptKey: 'uploadReview.documentParseMarkdown',
    contextBuilder: 'upload-review.files',
    outputSchemaId: 'payload/document-parse-output.schema.json',
    outputParserKey: 'json',
    renderMode: 'silent',
    requiresConfirmation: 'none',
    fallbackPolicy: 'error'
  }],
  ['ai.ruleExtract', {
    version: '1.0',
    status: 'hybrid',
    contextBuilder: 'audit.rule-sections',
    renderMode: 'list',
    requiresConfirmation: 'required',
    fallbackPolicy: 'rule'
  }],
  ['ai.auditReview', {
    version: '1.0',
    status: 'ai',
    serviceKey: 'fastgpt.chat',
    contextBuilder: 'audit.dashboard',
    outputSchemaId: 'service/fastgpt-chat-output.schema.json',
    outputParserKey: 'json',
    renderMode: 'card',
    requiresConfirmation: 'required',
    fallbackPolicy: 'error'
  }],
  ['ai.forecastAssertion', {
    version: '1.0',
    status: 'rule',
    contextBuilder: 'forecast.dashboard',
    renderMode: 'card',
    requiresConfirmation: 'required',
    fallbackPolicy: 'none'
  }],
  ['ai.analysisInsight', {
    version: '1.0',
    // 实际来源：AnalysisConclusionPanel 传 origin='rule'（基于确认数据的规则计算），
    // 标注与实现同步，不再标为 mock（registry status 是验收核对口径）。
    status: 'rule',
    contextBuilder: 'analysis.dashboard',
    renderMode: 'card',
    requiresConfirmation: 'required',
    fallbackPolicy: 'none'
  }],
  ['ai.reimburseReview', {
    version: '1.0',
    status: 'rule',
    contextBuilder: 'reimburse.review',
    renderMode: 'card',
    requiresConfirmation: 'required',
    fallbackPolicy: 'rule'
  }],
  ['ai.billWarning', {
    version: '1.0',
    status: 'rule',
    contextBuilder: 'bill.dashboard',
    renderMode: 'list',
    requiresConfirmation: 'none',
    fallbackPolicy: 'rule'
  }],
  ['ai.financingAgent', {
    version: '1.0',
    status: 'ai',
    serviceKey: 'fastgpt.chat',
    contextBuilder: 'financing.sceneTurn',
    outputSchemaId: 'service/fastgpt-chat-output.schema.json',
    outputParserKey: 'scene-result.v1',
    // 触发策略：统一 Agent 由用户提交触发（active + user-submit），新提问取消前序请求。
    // 纯编排元数据，只描述「何时触发」；确认策略仍为 revision-guard（正交不混淆）。
    triggerPolicy: {
      mode: 'active',
      events: ['user-submit'],
      cancelPrevious: true
    },
    renderMode: 'chat',
    requiresConfirmation: 'revision-guard',
    fallbackPolicy: 'error'
  }],
  ['ai.financingReportRewrite', {
    version: '1.0',
    status: 'ai',
    serviceKey: 'fastgpt.chat',
    promptKey: 'financing.reportRewrite',
    contextBuilder: 'financing.dashboard',
    outputSchemaId: 'service/fastgpt-chat-output.schema.json',
    outputParserKey: 'json',
    // 触发策略：报告改写由用户提交改写指令触发（active + user-submit）。
    // 确认策略升级为 revision-guard（契约 §7.4 F2：补 basedOnRevision，采纳前二次校验、审计）。
    triggerPolicy: {
      mode: 'active',
      events: ['user-submit']
    },
    renderMode: 'report',
    requiresConfirmation: 'revision-guard',
    fallbackPolicy: 'error'
  }],
  // basic 通用问答：真实 App 6a8b15de75358b65b86d3f7e（探测结论：单一通用对话 Agent）。
  // 输出仅作为 chat 文本（renderMode: chat，来源 ai）；不配 outputParserKey/outputSchemaId，
  // 无法结构化时绝不映射为 card/field/report/opinion。调用方须在 payload 显式传
  // configKey: 'FASTGPT_BASIC_QA_CONFIG' 以命中真实 App，未传则沿用 service 默认，不覆盖既有 App。
  ['ai.basicQA', {
    version: '1.0',
    status: 'ai',
    serviceKey: 'fastgpt.chat',
    configKey: 'FASTGPT_BASIC_QA_CONFIG',
    // 触发策略：用户提交即触发（active + user-submit），新提问取消前序请求并做 300ms 防抖。
    // 仅描述「何时触发」；确认策略仍为 none（纯 chat 展示），二者正交不混淆。
    triggerPolicy: {
      mode: 'active',
      events: ['user-submit'],
      cancelPrevious: true,
      debounceMs: 300
    },
    renderMode: 'chat',
    requiresConfirmation: 'none',
    fallbackPolicy: 'error'
  }]
];

definitions.forEach(([componentKey, definition]) => registerAiComponent(componentKey, definition));
