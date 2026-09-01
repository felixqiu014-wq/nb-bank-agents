import { describe, expect, it, vi, beforeEach } from 'vitest';
import { prepareAiRequest, runAiComponent } from './ai-runner';
import { registerAiComponent, requireAiComponent } from '../registry/ai-component-registry';
import { registerPromptTemplate } from '../registry/prompt-template-registry';
import { registerContextBuilder } from './context-builder-registry';
import { registerService } from '../registry/service-registry';
import { registerSchema, SchemaValidationError } from '../registry/schema-registry';

// 测试专用 schema id：拆字拼接，避免 tools/check-schema-refs.mjs 的正则把
// outputSchemaId 字面量误当作 src/schemas/ 下的文件引用（该 id 仅由 registerSchema 注册）。
const TEST_STRICT_SCHEMA_ID = 'test.strict-' + 'output';

// A1 统一链路契约：component → Context → Prompt → Service → Parser → Schema。
// 审阅回归点：serviceContext 显式开关不被默认值覆盖；documentParse prompt 兜底注入；
// 默认不破坏旧服务（校验默认关闭、显式 payload 字段优先）。

describe('AI Runner 统一链路', () => {
  const chatExecute = vi.fn();
  const parseExecute = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();

    // 组件、模板、Context Builder、服务每次测试前重建，避免测试间相互污染。
    registerPromptTemplate('test.hello', {
      template: '你好 {{name}}，context={{context.topic}}'
    });
    registerContextBuilder('test.ctx', {
      version: '1.0',
      build: (input: unknown) => ({
        topic: '资金',
        ...(typeof input === 'object' && input !== null ? input as object : {})
      })
    });
    registerAiComponent('test.chat', {
      version: '1.0',
      status: 'ai',
      serviceKey: 'fastgpt.chat',
      promptKey: 'test.hello',
      contextBuilder: 'test.ctx',
      outputParserKey: 'json',
      outputSchemaId: 'service/fastgpt-chat-output.schema.json',
      renderMode: 'chat',
      requiresConfirmation: 'none'
    });
    registerService('fastgpt.chat', {
      provider: 'test',
      protocol: 'chat-completions',
      inputSchemaId: 'service/fastgpt-chat-input.schema.json',
      outputSchemaId: 'service/fastgpt-chat-output.schema.json',
      execute: chatExecute
    });
  });

  it('走通 component → Context → Prompt → Service → Parser → Schema 全链路', async () => {
    chatExecute.mockResolvedValue('{"ok":true,"answer":"你好"}');

    const result = await runAiComponent<{ ok: boolean; answer: string }>({
      componentKey: 'test.chat',
      payload: {},
      contextInput: { extra: 1 },
      promptVariables: { name: '张三' }
    });

    // prompt 与 context 正确注入 chat payload
    const sentPayload = chatExecute.mock.calls[0][0] as Record<string, unknown>;
    expect(sentPayload.content).toBe('你好 张三，context=资金');
    expect(sentPayload.variables).toMatchObject({ context: { topic: '资金', extra: 1 } });

    // 解析器调用 + 输出 schema 校验
    expect(result.raw).toBe('{"ok":true,"answer":"你好"}');
    expect(result.output).toEqual({ ok: true, answer: '你好' });
    // 编排元数据透出，便于上层追踪来源
    expect(result.component.componentKey).toBe('test.chat');
    expect(result.prompt).toContain('你好 张三');
  });

  it('prepareAiRequest 独立组装：显式 payload 字段优先，不覆盖 chat content', () => {
    const prepared = prepareAiRequest({
      componentKey: 'test.chat',
      payload: { text: '手动消息' },
      promptVariables: { name: '李四' },
      contextInput: {}
    });

    expect(prepared.context).toMatchObject({ topic: '资金' });
    expect(prepared.prompt).toBe('你好 李四，context=资金');
    // 调用方显式提供 text → 不再注入 content
    expect(prepared.payload).toMatchObject({ text: '手动消息' });
    expect((prepared.payload as Record<string, unknown>).content).toBeUndefined();
    expect((prepared.payload as Record<string, unknown>).variables).toMatchObject({
      context: { topic: '资金' }
    });
  });

  it('documentParse：渲染后的 prompt 兜底注入 instruction，显式 instruction 优先', async () => {
    registerAiComponent('test.parse', {
      version: '1.0',
      status: 'ai',
      serviceKey: 'fastgpt.documentParse',
      promptKey: 'test.hello',
      outputParserKey: 'json',
      outputSchemaId: 'service/fastgpt-chat-output.schema.json',
      renderMode: 'silent',
      requiresConfirmation: 'none'
    });
    registerService('fastgpt.documentParse', {
      provider: 'test',
      protocol: 'document-parse+sse',
      execute: parseExecute
    });
    parseExecute.mockResolvedValue('{"ok":true}');

    // 未传 instruction → 兜底注入渲染后的 prompt
    await runAiComponent({
      componentKey: 'test.parse',
      payload: { uploadedFiles: [{ name: 'a.pdf', url: 'u' }] },
      promptVariables: { name: '王五' }
    });
    let sent = parseExecute.mock.calls[0][0] as Record<string, unknown>;
    expect(sent.instruction).toBe('你好 王五，context=');

    // 调用方显式提供 instruction → 保持优先，不被覆盖
    parseExecute.mockClear();
    await runAiComponent({
      componentKey: 'test.parse',
      payload: {
        uploadedFiles: [{ name: 'a.pdf', url: 'u' }],
        instruction: '自定义指令'
      },
      promptVariables: { name: '王五' }
    });
    sent = parseExecute.mock.calls[0][0] as Record<string, unknown>;
    expect(sent.instruction).toBe('自定义指令');
  });

  it('serviceContext 显式开启 validateOutputSchemas 不被默认 false 覆盖', async () => {
    registerSchema(TEST_STRICT_SCHEMA_ID, {
      type: 'object',
      required: ['x'],
      properties: { x: { type: 'number' } }
    });
    // 覆盖注册：service 层输出 schema 改为严格结构
    registerService('fastgpt.chat', {
      provider: 'test',
      protocol: 'chat-completions',
      inputSchemaId: 'service/fastgpt-chat-input.schema.json',
      outputSchemaId: TEST_STRICT_SCHEMA_ID,
      execute: chatExecute
    });
    chatExecute.mockResolvedValue('{"x":"bad"}');

    // 默认：service 层不校验（旧服务兼容），仅解析后组件 schema（宽松）通过
    const result = await runAiComponent({
      componentKey: 'test.chat',
      payload: {},
      promptVariables: { name: '张三' }
    });
    expect(result.output).toEqual({ x: 'bad' });

    // 显式开启 service 层输出校验 → 原始输出违反严格 schema → 抛错
    await expect(runAiComponent({
      componentKey: 'test.chat',
      payload: {},
      promptVariables: { name: '张三' },
      serviceContext: { validateOutputSchemas: true }
    })).rejects.toThrow(SchemaValidationError);
  });

  it('validateOutput: false 跳过输出 schema 校验（兼容迁移期）', async () => {
    registerSchema(TEST_STRICT_SCHEMA_ID, {
      type: 'object',
      required: ['x'],
      properties: { x: { type: 'number' } }
    });
    registerAiComponent('test.strict', {
      version: '1.0',
      status: 'ai',
      serviceKey: 'fastgpt.chat',
      outputParserKey: 'json',
      outputSchemaId: TEST_STRICT_SCHEMA_ID,
      renderMode: 'card',
      requiresConfirmation: 'required'
    });
    chatExecute.mockResolvedValue('{"x":"bad"}');

    const result = await runAiComponent({
      componentKey: 'test.strict',
      payload: {},
      validateOutput: false
    });
    expect(result.output).toEqual({ x: 'bad' });

    // 默认 validateOutput=true → 违反组件输出 schema → 抛错
    await expect(runAiComponent({
      componentKey: 'test.strict',
      payload: {}
    })).rejects.toThrow(SchemaValidationError);
  });

  it('解析失败返回 output: null 而非抛错，raw 保留原始输出', async () => {
    chatExecute.mockResolvedValue('模型回答了一段自然语言，没有 JSON');

    const result = await runAiComponent({
      componentKey: 'test.chat',
      payload: {},
      promptVariables: { name: '张三' }
    });

    expect(result.output).toBeNull();
    expect(result.raw).toBe('模型回答了一段自然语言，没有 JSON');
  });

  it('未配置 serviceKey 的组件抛出明确错误', async () => {
    registerAiComponent('test.no-service', {
      version: '1.0',
      status: 'mock',
      renderMode: 'card',
      requiresConfirmation: 'none'
    });

    await expect(runAiComponent({ componentKey: 'test.no-service' }))
      .rejects.toThrow('AI 组件未配置 serviceKey');
  });

  it('未注册 Context Builder / AI 组件抛出明确错误', async () => {
    registerAiComponent('test.bad-ctx', {
      version: '1.0',
      status: 'ai',
      serviceKey: 'fastgpt.chat',
      contextBuilder: 'missing.ctx',
      renderMode: 'card',
      requiresConfirmation: 'none'
    });

    await expect(runAiComponent({ componentKey: 'test.bad-ctx' }))
      .rejects.toThrow('未注册 Context Builder');
    await expect(runAiComponent({ componentKey: 'missing.component' }))
      .rejects.toThrow('未注册 AI 组件');
  });

  it('prompt 模板缺失时静默降级为空串，不破坏链路（fallback 契约）', async () => {
    registerAiComponent('test.no-prompt', {
      version: '1.0',
      status: 'ai',
      serviceKey: 'fastgpt.chat',
      promptKey: 'missing.template',
      outputParserKey: 'json',
      renderMode: 'chat',
      requiresConfirmation: 'none'
    });
    chatExecute.mockResolvedValue('{"ok":true}');

    const result = await runAiComponent({ componentKey: 'test.no-prompt', payload: {} });

    const sentPayload = chatExecute.mock.calls[0][0] as Record<string, unknown>;
    expect(sentPayload.content).toBeUndefined(); // 空 prompt 不注入 content
    expect(result.output).toEqual({ ok: true });
  });

  it('ai.basicQA：组件登记的真实 App 配置默认注入 payload.configKey（mock service 断言）', async () => {
    chatExecute.mockResolvedValue({ answer: 'FASTGPT_BASIC_OK', raw: null });

    const result = await runAiComponent({
      componentKey: 'ai.basicQA',
      payload: { content: '你好' }
    });

    const sentPayload = chatExecute.mock.calls[0][0] as Record<string, unknown>;
    // 组件 configKey 作为默认配置入口注入，统一链路命中真实 App 配置。
    expect(sentPayload.configKey).toBe('FASTGPT_BASIC_QA_CONFIG');
    expect(sentPayload.content).toBe('你好');
    // 输出原样透传（chat 文本，无结构化解析）。
    expect(result.output).toEqual({ answer: 'FASTGPT_BASIC_OK', raw: null });
  });

  it('调用方显式 payload.configKey 优先于组件默认配置入口', async () => {
    registerAiComponent('test.config-key', {
      version: '1.0',
      status: 'ai',
      serviceKey: 'fastgpt.chat',
      configKey: 'FASTGPT_BASIC_QA_CONFIG',
      renderMode: 'chat',
      requiresConfirmation: 'none'
    });
    chatExecute.mockResolvedValue({ answer: 'ok', raw: null });

    // 未显式传 configKey → 注入组件登记的默认
    await runAiComponent({
      componentKey: 'test.config-key',
      payload: { content: 'a' }
    });
    let sent = chatExecute.mock.calls[0][0] as Record<string, unknown>;
    expect(sent.configKey).toBe('FASTGPT_BASIC_QA_CONFIG');

    // 显式提供 configKey → 调用方优先
    chatExecute.mockClear();
    await runAiComponent({
      componentKey: 'test.config-key',
      payload: { content: 'a', configKey: 'FASTGPT_CONFIG' }
    });
    sent = chatExecute.mock.calls[0][0] as Record<string, unknown>;
    expect(sent.configKey).toBe('FASTGPT_CONFIG');
  });

  it('未声明 configKey 的既有组件不注入 configKey（既有链路不受影响）', async () => {
    chatExecute.mockResolvedValue({ answer: 'ok', raw: null });

    // test.chat 未声明 configKey → payload 不出现 configKey，不触碰 FASTGPT_CONFIG 默认行为。
    await runAiComponent({
      componentKey: 'test.chat',
      payload: { text: 'x' }
    });
    const sent = chatExecute.mock.calls[0][0] as Record<string, unknown>;
    expect(sent.configKey).toBeUndefined();
    expect(sent.text).toBe('x');
  });

  it('triggerPolicy 是纯元数据：runAiComponent 不自动执行、不绕过 Gate', async () => {
    registerAiComponent('test.trigger-gate', {
      version: '1.0',
      status: 'ai',
      serviceKey: 'fastgpt.chat',
      triggerPolicy: {
        mode: 'active',
        events: ['user-submit'],
        cancelPrevious: true,
        debounceMs: 300
      },
      renderMode: 'card',
      requiresConfirmation: 'required',
      fallbackPolicy: 'error'
    });
    chatExecute.mockResolvedValue({ answer: 'ok', raw: null });

    await runAiComponent({ componentKey: 'test.trigger-gate', payload: { text: 'x' } });

    // 仅一次执行：triggerPolicy 只登记触发语义，不触发额外自动执行。
    expect(chatExecute).toHaveBeenCalledTimes(1);
    // 确认策略不被 triggerPolicy 改写：带触发策略的组件仍需人工确认（Gate 未被绕过）。
    expect(requireAiComponent('test.trigger-gate').requiresConfirmation).toBe('required');
  });

  it('ai.align：走通 Context Builder → Prompt(含 payloadJson) → fieldAnnotation Service → Parser → Schema 全链路', async () => {
    const alignExecute = vi.fn();
    registerService('fastgpt.fieldAnnotation', {
      provider: 'test',
      protocol: 'chat-completions+sse',
      execute: alignExecute
    });    // 模拟字段归一 Workflow 真实外壳（field_mapping_collection + schemas + reviewFields）
    alignExecute.mockResolvedValue({
      schemaVersion: '1.1',
      templateType: 'field_mapping_collection',
      templateName: '字段映射模板集合',
      thresholds: { lowConfidenceThreshold: 0.7, reviewConfidenceThreshold: 0.9 },
      schemas: [{
        schemaVersion: '1.1',
        templateType: 'field_mapping_schema',
        schemaId: 'loans',
        target: { tableId: 'loans', sheetName: '融资台账', tableIndex: 0 },
        columns: [
          { columnIndex: 0, sourceHeader: '业务单位', key: 'finEntity', confidence: 0.98, requiresReview: false },
          { columnIndex: 1, sourceHeader: '融资金额', key: 'loanAmount', confidence: 0.55, requiresReview: false }
        ],
        warnings: []
      }],
      reviewFields: [{
        columnIndex: 1, sourceHeader: '融资金额', key: 'loanAmount', label: '融资金额',
        confidence: 0.55, reason: '低置信', requiresReview: true, reviewTypes: ['low_confidence']
      }],
      lowConfidenceFields: [],
      emptyFields: [],
      generatedAt: '2026-08-01T00:00:00.000Z'
    });

    const result = await runAiComponent({
      componentKey: 'ai.align',
      contextInput: {
        filename: '贷款台账.xlsx',
        sheetName: '融资台账',
        target: 'financing',
        tableId: 'loans',
        origin: 'manual',
        columns: [
          { columnIndex: 0, tag: '', name: '业务单位', value: ['甲公司', '乙公司'] },
          { columnIndex: 1, tag: '', name: '融资金额', value: ['1000万元', '500万元'] }
        ]
      }
    });

    const sentPayload = alignExecute.mock.calls[0][0] as Record<string, unknown>;
    // 渲染后的 prompt：uploadReview.fieldAnnotation 模板指令 + {{payloadJson}} 注入的列数据 JSON
    expect(sentPayload.prompt).toContain('你是表格字段归一助手');
    expect(sentPayload.prompt).toContain('贷款台账.xlsx');
    expect(sentPayload.prompt).toContain('业务单位');
    // 裁剪后的 context 同时注入 variables.context（供 Workflow 变量/审计可观测）
    expect(sentPayload.variables).toMatchObject({
      context: expect.objectContaining({
        source: 'upload-review.align',
        triggerMode: 'active',
        provenance: expect.objectContaining({ filename: '贷款台账.xlsx', target: 'financing', origin: 'manual' })
      })
    });

    // Parser 提取 field_mapping_collection 外壳 + 组件 outputSchema 校验通过；reviewFields fail-closed 透传
    expect(result.output).toMatchObject({ templateType: 'field_mapping_collection', schemaVersion: '1.1' });
    const reviewFields = ((result.output || {}) as { reviewFields?: Array<Record<string, unknown>> }).reviewFields || [];
    expect(reviewFields).toHaveLength(1);
    expect(reviewFields[0]).toMatchObject({ columnIndex: 1, key: 'loanAmount', requiresReview: true });
    // 编排元数据透出，便于上层追踪来源
    expect(result.component.componentKey).toBe('ai.align');
    expect(result.context).toMatchObject({ source: 'upload-review.align' });
  });

  it('ai.align：调用方显式 payload.prompt / payload.payload 优先，runner 只兜底不覆盖', async () => {
    const alignExecute = vi.fn();
    registerService('fastgpt.fieldAnnotation', {
      provider: 'test',
      protocol: 'chat-completions+sse',
      execute: alignExecute
    });
    alignExecute.mockResolvedValue({
      templateType: 'field_mapping_collection',
      columns: [{ columnIndex: 0, key: 'finEntity', confidence: 0.98 }]
    });

    await runAiComponent({
      componentKey: 'ai.align',
      contextInput: { columns: [{ columnIndex: 0, name: '业务单位', value: ['甲公司'] }] },
      payload: {
        prompt: '自定义指令',
        payload: { filename: '自定义.xlsx' }
      }
    });

    const sentPayload = alignExecute.mock.calls[0][0] as Record<string, unknown>;
    expect(sentPayload.prompt).toBe('自定义指令');
    expect(sentPayload.payload).toEqual({ filename: '自定义.xlsx' });
  });

  it('ai.align hybrid triggerPolicy 是纯编排元数据：runAiComponent 不因 events 自动重复触发（宿主装配）', async () => {
    const alignExecute = vi.fn();
    registerService('fastgpt.fieldAnnotation', {
      provider: 'test',
      protocol: 'chat-completions+sse',
      execute: alignExecute
    });
    alignExecute.mockResolvedValue({
      templateType: 'field_mapping_collection',
      columns: [{ columnIndex: 0, key: 'finEntity', confidence: 0.98 }]
    });

    // ai.align 登记 6 个触发事件（被动+主动），但一次 runAiComponent 调用只执行一次：
    // triggerPolicy 只描述「何时触发」，runner 不因 events 自动执行、不自行装配触发入口。
    expect(requireAiComponent('ai.align').triggerPolicy?.mode).toBe('hybrid');
    await runAiComponent({
      componentKey: 'ai.align',
      contextInput: { columns: [{ columnIndex: 0, name: '业务单位', value: ['甲公司'] }] }
    });
    expect(alignExecute).toHaveBeenCalledTimes(1);
  });

  it('ai.metadataView 文档元数据分支契约未固化：阻塞测试，runAiComponent 显式失败而非伪造成功', async () => {
    // 文档元数据 Workflow 缺 schemaVersion/confidence/requiresReview/evidence
    // （v3/docs/ai-real-upload-review-contract.md §2.2 判定不固化），未纳入统一调度：
    // ai.metadataView 无 serviceKey，且 upload-review.metadata Context Builder 未注册。
    const component = requireAiComponent('ai.metadataView');
    expect(component.serviceKey).toBeUndefined();
    await expect(runAiComponent({ componentKey: 'ai.metadataView' }))
      .rejects.toThrow('未注册 Context Builder：upload-review.metadata');
  });
});
