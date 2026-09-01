// 统一 AI 运行器：串联 component → Context → Prompt → Service → Parser/Schema。
// 业务页面应通过本文件或更高层 composable 调用能力，不直接依赖 FastGPT fetch/SSE。

import { buildContext } from './context-builder-registry';
import {
  requireAiComponent,
  type RegisteredAiComponent
} from '../registry/ai-component-registry';
import { renderPromptTemplate } from '../registry/prompt-template-registry';
import {
  parseOutput,
  type ParseOutputOptions
} from '../registry/output-parser-registry';
import {
  assertSchema
} from '../registry/schema-registry';
import {
  executeService,
  type ServiceContext
} from '../registry/service-registry';
import { isRecord } from '../utils/coerce';

export interface AiRunOptions {
  componentKey: string;
  payload?: unknown;
  contextInput?: unknown;
  promptVariables?: Record<string, unknown>;
  serviceContext?: ServiceContext;
  /** 默认 true；设为 false 仅适用于尚未完成契约迁移的兼容调用。 */
  validateOutput?: boolean;
  parseOptions?: ParseOutputOptions;
}

export interface AiPreparedRequest {
  component: RegisteredAiComponent;
  context: unknown;
  prompt: string | undefined;
  payload: unknown;
}

export interface AiRunResult<T = unknown> extends AiPreparedRequest {
  raw: unknown;
  output: T | null;
}

export function prepareAiRequest(options: AiRunOptions): AiPreparedRequest {
  const component = requireAiComponent(options.componentKey);
  const context = component.contextBuilder
    ? buildContext(component.contextBuilder, options.contextInput)
    : undefined;
  const promptVariables: Record<string, unknown> = {
    ...(options.promptVariables || {}),
    context
  };
  // 字段归一组件的 Context Builder 产物把 payloadJson（裁剪后的列数据 JSON）放进 context；
  // uploadReview.fieldAnnotation 模板以 {{payloadJson}} 顶层占位符引用（模板不可改），
  // 渲染前把它平铺到变量顶层，保证模板能注入完整列数据。
  if (component.serviceKey === 'fastgpt.fieldAnnotation' && isRecord(context)) {
    if (typeof context.payloadJson === 'string') promptVariables.payloadJson = context.payloadJson;
    if (typeof context.source === 'string') promptVariables.source = context.source;
  }
  const prompt = component.promptKey
    ? renderPromptTemplate(component.promptKey, promptVariables)
    : undefined;

  return {
    component,
    context,
    prompt,
    payload: buildServicePayload(component, options.payload, prompt, context)
  };
}

export async function runAiComponent<T = unknown>(options: AiRunOptions): Promise<AiRunResult<T>> {
  const prepared = prepareAiRequest(options);
  if (!prepared.component.serviceKey) {
    throw new Error(`AI 组件未配置 serviceKey：${prepared.component.componentKey}`);
  }

  const raw = await executeService<T>(prepared.component.serviceKey, prepared.payload, {
    // 统一链路默认在解析后校验组件 outputSchema，service 层输出校验默认关闭以兼容旧服务；
    // 调用方通过 serviceContext 显式开启时以调用方设置为准（放在后面展开覆盖默认值）。
    validateOutputSchemas: false,
    ...(options.serviceContext || {})
  });
  let output: T | null = raw;
  if (prepared.component.outputParserKey) {
    output = parseOutput<T>(prepared.component.outputParserKey, raw, options.parseOptions);
  }
  if (options.validateOutput !== false && prepared.component.outputSchemaId && output != null) {
    assertSchema(prepared.component.outputSchemaId, output);
  }

  return { ...prepared, raw, output };
}

function buildServicePayload(
  component: RegisteredAiComponent,
  payload: unknown,
  prompt: string | undefined,
  context: unknown
): unknown {
  // 非对象载荷（undefined/null/标量）归一为空对象后继续走兜底注入分支；
  // 调用方显式提供的字段仍优先（spread 保留），runner 只在缺省时兜底，避免破坏旧服务。
  const result: Record<string, unknown> = isRecord(payload) ? { ...payload } : {};

  // chat service 的 prompt/context 使用 FastGPT 标准字段；专用 service 按自身 payload 契约兜底注入。
  // 统一原则：调用方在 payload 中显式提供的字段优先，runner 只在缺省时兜底，避免破坏旧服务。
  if (component.serviceKey === 'fastgpt.chat') {
    // 组件登记的 configKey（如 ai.basicQA → FASTGPT_BASIC_QA_CONFIG）作为默认配置入口，
    // 保证统一链路命中真实 App；调用方显式 payload.configKey 优先（== null 判断，
    // 空串由 service 归一化为默认）。未声明 configKey 的既有组件保持原行为，不受影响。
    if (component.configKey && result.configKey == null) {
      result.configKey = component.configKey;
    }
    if (prompt && result.content == null && result.text == null && result.messages == null) {
      result.content = prompt;
    }
    if (context !== undefined) {
      result.variables = {
        ...(isRecord(result.variables) ? result.variables : {}),
        context
      };
    }
  } else if (component.serviceKey === 'fastgpt.documentParse') {
    // documentParse 的入参 schema 显式支持 promptTemplateId 且 additionalProperties: true，
    // 渲染后的 prompt 作为权威指令兜底注入；调用方已传 instruction 时保持其优先。
    if (prompt && (typeof result.instruction !== 'string' || !result.instruction.trim())) {
      result.instruction = prompt;
    }
  } else if (component.serviceKey === 'fastgpt.fieldAnnotation') {
    // 字段归一 service 以 prompt 作为主 content 通道（与 chat 的 content 语义不同）：
    // 渲染后的 prompt（uploadReview.fieldAnnotation 模板，{{payloadJson}} 由 upload-review.align
    // Context Builder 产物注入）兜底注入 payload.prompt；调用方显式提供 prompt 时保持其优先。
    if (prompt && typeof result.prompt !== 'string') {
      result.prompt = prompt;
    }
    // 调用方未显式提供业务载荷时，裁剪后的 context（列数据 + provenance）作为兜底载荷注入
    // payload.payload，保证模板缺失/空 prompt 时 service 端仍能把业务数据 JSON 序列化后发出。
    if (result.payload === undefined && context !== undefined) {
      result.payload = context;
    }
    // 裁剪后的上下文同时注入 variables.context（供 Workflow 变量/审计可观测），
    // 调用方已传 variables 时以调用方字段优先（context 只补缺不覆盖）。
    if (context !== undefined) {
      result.variables = {
        ...(isRecord(result.variables) ? result.variables : {}),
        context
      };
    }
  }
  return result;
}
