// AI Context Builder 注册表：统一上下文入口、版本和裁剪边界。
// Builder 接收页面提供的最小输入，不允许把 Store 或原始文件对象直接作为模型上下文。
//
// 当前注册 5 个 builder：audit.dashboard / forecast.dashboard / financing.dashboard /
// financing.sceneTurn / upload-review.align。
// upload-review.align 已随 ai.align 可执行注册（字段归一 Workflow 纳入统一调度），
// 表格字段归一链路可经 runAiComponent('ai.align', { contextInput }) 直接触发。
// 注意：ai-component-registry 中 upload-review.metadata、upload-review.guide-chat、
// upload-review.files、audit.rule-sections、analysis.dashboard、reimburse.review、bill.dashboard 仍为 A1
// 契约占位（页面尚未迁移），未在本表注册；若通过 runAiComponent/prepareAiRequest 触发会抛出
// 「未注册 Context Builder」，属预期过渡行为，注册快照断言见 context-builder-registry.test.ts。

import {
  buildAuditAiContext,
  type AuditAiContextInput
} from '../services/audit/audit-ai-context';
import {
  buildFinancingAiContext,
  buildFinancingSceneTurn,
  type BuildFinancingSceneTurnOptions
} from '../services/financing/financing-ai-context';
import {
  buildForecastAiContext,
  type ForecastAiContextInput
} from '../services/forecast/forecast-ai-context';
import type { AiTriggerMode } from '../registry/ai-component-registry';
import type { FinancingStore } from '../types/financing';
import type {
  UploadReviewAlignColumnInput,
  UploadReviewAlignContext,
  UploadReviewAlignContextInput
} from '../types/field-mapping';
import { isRecord } from '../utils/coerce';

export interface ContextBuilderDefinition<TInput = unknown, TResult = unknown> {
  builderKey?: string;
  version: string;
  build: (input: TInput) => TResult;
  /**
   * 允许送入模型的输出顶层字段白名单（供审查/文档使用；实际裁剪由 build 实现负责）。
   * 语义：build 产物顶层字段必须全部落在该列表内，列表外的字段不应出现在模型上下文中。
   */
  allowedFields?: readonly string[];
}

export interface RegisteredContextBuilder<TInput = unknown, TResult = unknown>
  extends ContextBuilderDefinition<TInput, TResult> {
  builderKey: string;
}

const builders = new Map<string, RegisteredContextBuilder>();

export function registerContextBuilder<TInput = unknown, TResult = unknown>(
  builderKey: string,
  definition: ContextBuilderDefinition<TInput, TResult>
): RegisteredContextBuilder<TInput, TResult> {
  if (!builderKey) throw new Error('缺少 builderKey');
  if (!definition.version) throw new Error(`Context Builder 缺少版本：${builderKey}`);
  if (typeof definition.build !== 'function') throw new Error(`Context Builder 缺少 build：${builderKey}`);
  const builder: RegisteredContextBuilder<TInput, TResult> = { ...definition, builderKey };
  builders.set(builderKey, builder as RegisteredContextBuilder);
  return builder;
}

export function getContextBuilder(builderKey: string): RegisteredContextBuilder | null {
  return builderKey ? builders.get(builderKey) || null : null;
}

export function hasContextBuilder(builderKey: string): boolean {
  return builders.has(builderKey);
}

export function listContextBuilders(): RegisteredContextBuilder[] {
  return [...builders.values()];
}

export function buildContext<TResult = unknown>(builderKey: string, input: unknown): TResult {
  const builder = getContextBuilder(builderKey);
  if (!builder) throw new Error(`未注册 Context Builder：${builderKey}`);
  return builder.build(input) as TResult;
}

interface FinancingDashboardInput {
  store: FinancingStore;
  activeLedger?: string;
}

interface FinancingSceneTurnInput {
  store: FinancingStore;
  options: BuildFinancingSceneTurnOptions;
}

function isFinancingStore(value: unknown): value is FinancingStore {
  return isRecord(value)
    && typeof value.getState === 'function'
    && typeof value.getKpis === 'function'
    && typeof value.getLedger === 'function';
}

/** 通用输入守卫：audit/forecast builder 要求调用方传入合法对象，避免 undefined/null 直达 build。 */
function requireRecordInput<T extends object = Record<string, unknown>>(
  value: unknown,
  builderKey: string
): T {
  if (!isRecord(value)) throw new Error(`${builderKey} Context 缺少合法输入对象`);
  return value as T;
}

function requireFinancingDashboardInput(value: unknown): FinancingDashboardInput {
  if (!isRecord(value) || !isFinancingStore(value.store)) {
    throw new Error('financing.dashboard Context 缺少合法 store');
  }
  return {
    store: value.store,
    activeLedger: typeof value.activeLedger === 'string' ? value.activeLedger : undefined
  };
}

function requireFinancingSceneTurnInput(value: unknown): FinancingSceneTurnInput {
  if (!isRecord(value) || !isFinancingStore(value.store) || !isRecord(value.options)) {
    throw new Error('financing.sceneTurn Context 缺少 store/options');
  }
  return {
    store: value.store,
    options: value.options as unknown as BuildFinancingSceneTurnOptions
  };
}

registerContextBuilder<AuditAiContextInput, ReturnType<typeof buildAuditAiContext>>('audit.dashboard', {
  version: '1.0',
  // 输出白名单：AuditAiContext 顶层字段。输入中的原始 File / 页面对象不会出现在产物中。
  allowedFields: ['source', 'scene', 'step', 'documentReady', 'confirmed', 'materialCount', 'fileNames', 'conclusionCount', 'conclusions'],
  build: value => buildAuditAiContext(requireRecordInput<AuditAiContextInput>(value, 'audit.dashboard'))
});

registerContextBuilder<ForecastAiContextInput, ReturnType<typeof buildForecastAiContext>>('forecast.dashboard', {
  version: '1.0',
  // 输出白名单：ForecastAiContext 顶层字段。model 的 dataset / 原始记录对象在 build 内被裁剪为标量。
  allowedFields: ['source', 'dataSource', 'snapshotId', 'gran', 'conds', 'condItems', 'range', 'kpis', 'safeLine', 'opening', 'events'],
  build: value => buildForecastAiContext(requireRecordInput<ForecastAiContextInput>(value, 'forecast.dashboard'))
});

registerContextBuilder<FinancingDashboardInput, ReturnType<typeof buildFinancingAiContext>>('financing.dashboard', {
  version: '1.0',
  // 输出白名单：FinancingAiContext 顶层字段；store 本身与 source.dataset 不会进入产物。
  allowedFields: ['source', 'dataSource', 'snapshotId', 'confirmedAt', 'activeLedger', 'kpis', 'alerts', 'credit', 'lpr', 'bankExposure', 'ledgers'],
  build: value => {
    const input = requireFinancingDashboardInput(value);
    return buildFinancingAiContext(input.store, input.activeLedger);
  }
});

registerContextBuilder<FinancingSceneTurnInput, ReturnType<typeof buildFinancingSceneTurn>>('financing.sceneTurn', {
  version: '1.0',
  allowedFields: ['protocolVersion', 'request', 'runtime', 'functionList', 'dataCatalog', 'sceneSnapshot'],
  build: value => {
    const input = requireFinancingSceneTurnInput(value);
    return buildFinancingSceneTurn(input.store, input.options);
  }
});

// ============ upload-review.align：表格字段归一（field_mapping_collection）上下文 ============
// 输入是页面 collectActiveTableColumns 的最小列数据；build 裁剪为纯标量列并保留 provenance 溯源。
// 输出顶层字段必须全部落在 allowedFields 白名单内（测试断言），禁止 DOM/File/嵌套业务对象进入。

const UPLOAD_REVIEW_ALIGN_MAX_COLUMNS = 100;
const UPLOAD_REVIEW_ALIGN_MAX_SAMPLES = 5;

/** 0 基非负整数（columnIndex 校验）。 */
function toNonNegativeInteger(value: unknown): number | null {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 ? value : null;
}

function requireUploadReviewAlignInput(value: unknown): UploadReviewAlignContextInput {
  if (!isRecord(value) || !Array.isArray(value.columns)) {
    throw new Error('upload-review.align Context 缺少合法 columns 数组');
  }
  // fail-closed：字段归一至少需要 1 个有效列；空列显式失败，避免把空上下文发给模型。
  if (value.columns.length === 0) {
    throw new Error('upload-review.align Context 缺少列数据（columns 为空）');
  }
  for (const column of value.columns) {
    if (!isRecord(column) || toNonNegativeInteger(column.columnIndex) == null) {
      throw new Error('upload-review.align Context 列缺少合法 columnIndex');
    }
  }
  return {
    filename: typeof value.filename === 'string' ? value.filename : undefined,
    sheetName: typeof value.sheetName === 'string' ? value.sheetName : undefined,
    target: typeof value.target === 'string' ? value.target : undefined,
    tableId: typeof value.tableId === 'string' ? value.tableId : undefined,
    origin: typeof value.origin === 'string' ? value.origin : undefined,
    trigger: value.trigger === 'active' || value.trigger === 'passive' || value.trigger === 'hybrid'
      ? value.trigger
      : undefined,
    columns: value.columns as UploadReviewAlignColumnInput[]
  };
}

/**
 * 裁剪列数据为纯标量：value 只保留字符串样例（去空白、去空、每列最多 5 个），
 * 不允许嵌套对象/数组进入模型上下文；列数受 100 上限约束（超限截断并保留 provenance 原始计数）。
 */
function buildUploadReviewAlignContext(input: UploadReviewAlignContextInput): UploadReviewAlignContext {
  const triggerMode: AiTriggerMode = input.trigger || 'active';
  const rawColumns = input.columns.slice(0, UPLOAD_REVIEW_ALIGN_MAX_COLUMNS);
  const columns = rawColumns.map(column => ({
    columnIndex: toNonNegativeInteger(column.columnIndex) as number,
    tag: typeof column.tag === 'string' ? column.tag : '',
    name: typeof column.name === 'string' ? column.name : '',
    value: Array.isArray(column.value)
      ? column.value
          .filter((item): item is string => typeof item === 'string')
          .map(item => item.trim())
          .filter(Boolean)
          .slice(0, UPLOAD_REVIEW_ALIGN_MAX_SAMPLES)
      : []
  }));
  // provenance：溯源信息单独归类，不进入 payloadJson / 模型推理，供审计与 Gate。
  const provenance: UploadReviewAlignContext['provenance'] = {
    origin: input.origin,
    filename: input.filename,
    sheetName: input.sheetName,
    target: input.target,
    tableId: input.tableId,
    tableCount: columns.length,
    columnCount: input.columns.length
  };
  // 序列化最小请求载荷：uploadReview.fieldAnnotation 模板的 {{payloadJson}} 占位符使用。
  // 只包含模板声明的字段（type/action/filename/sheetName/columns）；target/tableId 等
  // 前端路由信息仅留在 provenance，不原样传给 Workflow（upload-review action-config §5）。
  const payloadJson = JSON.stringify({
    type: 'field_annotation',
    action: 'annotate_current_table',
    filename: input.filename || '',
    sheetName: input.sheetName || '',
    columns
  });
  return {
    source: 'upload-review.align',
    triggerMode,
    provenance,
    columns,
    payloadJson
  };
}

registerContextBuilder<UploadReviewAlignContextInput, UploadReviewAlignContext>('upload-review.align', {
  version: '1.0',
  // 输出白名单：裁剪后的列上下文 + provenance 溯源（全部顶层字段必须落在该列表内）。
  allowedFields: ['source', 'triggerMode', 'provenance', 'columns', 'payloadJson'],
  build: value => buildUploadReviewAlignContext(requireUploadReviewAlignInput(value))
});
