// 字段标注 Service：上传审阅页 AI 字段归一、字段问答统一入口。

import { registerService } from '../../registry/service-registry';
import { registerSchema } from '../../registry/schema-registry';
import { parseOutput } from '../../registry/output-parser-registry';
import { SchemaValidationError, assertSchema } from '../../registry/schema-registry';
import { resolveFastGPTConfig } from './config-loader';
import { readFastGPTConfig } from './config-loader';
import { isRecord } from '../../utils/coerce';
import { isStreamEvent, readSseEvents } from './sse-parser';
import type { SseEventHandler } from './sse-parser';
import type { FastGPTConfig, FastGPTSseEvent } from '../../types/fastgpt';
// 调用选项层 schema：描述 executeService 直接收到的 payload（含 signal/onText/onEvent 等运行时宽松字段）。
// 业务入参 schema 仍由 payload/field-annotation-input.schema.json 描述（服务内部从 prompt/payload 派生后发送给 Workflow）。
import serviceInputSchema from '../../schemas/service/fastgpt-field-annotation-input.schema.json';
import serviceOutputSchema from '../../schemas/service/fastgpt-field-annotation-output.schema.json';
import type { FastGPTFilePart } from '../../types/fastgpt';
import { normalizeFieldExtractionCollection } from './schema-collection';
import { uploadChatFile } from './file-upload';

export const FIELD_ANNOTATION_SERVICE = 'fastgpt.fieldAnnotation';

export interface FieldAnnotationOptions {
  prompt?: string;
  payload?: unknown;
  /** 图片等视觉输入对应的 FastGPT file_url 内容片段。 */
  files?: FastGPTFilePart[];
  variables?: Record<string, unknown>;
  chatId?: string;
  stream?: boolean;
  detail?: boolean;
  signal?: AbortSignal;
  onEvent?: SseEventHandler;
  onText?: (delta: string) => void;
  findSchemaFromEvent?: (event: FastGPTSseEvent) => unknown;
  shouldSkipDelta?: (delta: string) => boolean;
}

export function resolveAnnotationConfig(
  overrides: Partial<FastGPTConfig> = {}
): FastGPTConfig {
  const fallback = readFastGPTConfig('FASTGPT_CONFIG')
    || readFastGPTConfig('FASTGPT_DOCUMENT_PARSE_CONFIG')
    || {};
  const source = readFastGPTConfig('FASTGPT_AI_ANNOTATION_CONFIG') || {};
  return resolveFastGPTConfig('FASTGPT_AI_ANNOTATION_CONFIG', {
    ...fallback,
    ...source,
    ...overrides,
    appId: overrides.appId || source.appId || fallback.appId || '6a55cb10aebdf656a82fc983',
    path: overrides.path || source.path || fallback.path || '/api/v1/chat/completions'
  });
}

export interface ImageFieldExtractionOptions extends FieldAnnotationOptions {
  /** 当前图片文件；传入后由服务先上传为 FastGPT file_url。 */
  image?: File;
  /** 当前视图的多张图片；服务会逐张上传后一次性提交给 Workflow。 */
  images?: File[];
}

interface ImageMetadataPayloadItem {
  imageId: string;
  url: string;
  filename: string;
  pageIndex: number;
  fields: [];
}

/**
 * 按已发布 Workflow 的图片协议构建文本 payload：
 * - Code 节点从 images 提取 imageUrls，并固定推导 image_field_annotation；
 * - VLM 只回填每项 images.fields，协议和来源字段不交给模型改写。
 */
function buildImageMetadataPayload(payload: unknown, files: FastGPTFilePart[]): Record<string, unknown> {
  const base = isRecord(payload) ? { ...payload } : {};
  const filename = typeof base.filename === 'string' && base.filename.trim()
    ? base.filename.trim()
    : files[0]?.name || '';
  const sourceId = typeof base.sourceId === 'string' && base.sourceId.trim()
    ? base.sourceId.trim()
    : filename || files[0]?.url || 'image-source';
  const images: ImageMetadataPayloadItem[] = files.map((file, index) => ({
    imageId: `${sourceId}-${index + 1}`,
    url: file.url,
    filename: file.name || filename || `image_${index + 1}`,
    pageIndex: index,
    fields: []
  }));

  return {
    ...base,
    type: 'image_field_annotation',
    action: 'extract_image_fields',
    sourceKind: 'image',
    sourceId,
    filename,
    images
  };
}

export async function streamImageFieldExtraction(
  options: ImageFieldExtractionOptions = {}
): Promise<unknown> {
  const config = resolveAnnotationConfig();
  const uploadOptions = {
    appId: config.appId,
    chatId: options.chatId || config.chatId,
    fileSelectConfig: {
      canSelectImg: true,
      canSelectFile: true,
      canSelectCustomFileExtension: true,
      customFileExtensionList: ['.png', '.jpg', '.jpeg', '.webp', '.bmp', '.gif']
    }
  };
  const files = options.files?.length
    ? options.files
    : options.images?.length
      ? await Promise.all(options.images.map(image => uploadChatFile(config, image, uploadOptions)))
      : options.image
        ? [await uploadChatFile(config, options.image, uploadOptions)]
        : [];
  if (!files.length) throw new Error('图片字段提取缺少图片文件或 file_url');

  const imagePayload = buildImageMetadataPayload(options.payload, files);
  const imagePrompt = JSON.stringify(imagePayload, null, 2);
  const prompt = options.prompt
    ? `${options.prompt}\n\n图片元数据 payload：\n${imagePrompt}`
    : imagePrompt;
  return streamFieldAnnotation({ ...options, payload: imagePayload, prompt, files });
}

export async function streamFieldAnnotation(
  options: FieldAnnotationOptions = {}
): Promise<unknown> {
  const {
    prompt,
    payload,
    files = [],
    variables = {},
    chatId,
    stream = true,
    detail = true,
    signal,
    onEvent,
    onText,
    findSchemaFromEvent,
    shouldSkipDelta = () => false
  } = options;

  const config = resolveAnnotationConfig();
  if (!config.baseUrl || !config.apiKey || !config.appId) {
    throw new Error('字段标注服务未配置 baseUrl/apiKey/appId');
  }

  const textContent = prompt || JSON.stringify(payload || {}, null, 2) || '';
  const content = files.length
    ? [{ type: 'text' as const, text: textContent }, ...files]
    : textContent;
  const response = await fetch(`${config.baseUrl}${config.path}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${config.apiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      chatId: chatId || config.chatId || `field-annotation-${Date.now()}-${Math.random().toString(16).slice(2)}`,
      appId: config.appId,
      stream,
      detail,
      messages: [{ role: 'user', content }],
      variables
    }),
    signal
  });
  if (!response.ok || !response.body) {
    const text = await response.text().catch(() => '');
    throw new Error(`字段标注调用失败：${response.status} ${text.slice(0, 300)}`);
  }

  let schema: unknown = null;
  // 默认解析路径：累计 choices[0].delta.content，分片 JSON 在形成完整 field_mapping_collection 后由统一 parseOutput 提取。
  let accumulatedText = '';
  const hasCustomFinder = typeof findSchemaFromEvent === 'function';

  await readSseEvents(response, event => {
    onEvent?.(event);
    if (event.parseError || !isStreamEvent(event)) return;

    const delta = event.choices?.[0]?.delta?.content;
    if (typeof delta === 'string') accumulatedText += delta;

    if (hasCustomFinder) {
      // 调用方自定义钩子：只做事件级提取，默认解析器不参与，避免重复解析覆盖自定义结构。
      const eventSchema = findSchemaFromEvent(event);
      if (eventSchema) schema = eventSchema;
      if (schema == null) {
        const imageSchema = parseOutput('field-extraction.collection', event, { validate: false });
        if (imageSchema != null) schema = imageSchema;
      }
      if (schema == null) {
        const adapted = adaptFieldAnnotationProtocol(event);
        if (adapted != null) schema = adapted;
      }
    } else {
      // 默认路径：事件级字段先行；delta 文本累积，单个分片不完整时不丢失，形成完整外壳后才提取。
      const eventSchema = defaultFindSchemaFromEvent(event);
      if (eventSchema) schema = eventSchema;
      if (schema == null && accumulatedText.includes('field_extraction_collection')) {
        const fromAccumulated = parseOutput('field-extraction.collection', accumulatedText, { validate: false });
        if (fromAccumulated != null) schema = fromAccumulated;
      }
      if (schema == null && accumulatedText.includes('field_mapping_collection')) {
        const fromAccumulated = parseOutput('field-annotation.collection', accumulatedText, { validate: false });
        if (fromAccumulated != null) schema = fromAccumulated;
      }
    }

    if (delta && !shouldSkipDelta(delta)) onText?.(delta);
  });

  // 流结束兜底：无论是否有自定义 finder，都解析累计文本。真实双协议 Tool 的 wrapper
  // 可能跨多个 SSE 分片，单帧无法识别时必须在这里恢复。
  if (schema == null && accumulatedText.trim()) {
    const fromAccumulated = parseOutput('field-annotation.collection', accumulatedText, { validate: false });
    const fromImageAccumulated = parseOutput('field-extraction.collection', accumulatedText, { validate: false });
    if (fromAccumulated != null) {
      schema = fromAccumulated;
    } else if (fromImageAccumulated != null) {
      schema = fromImageAccumulated;
    } else {
      const parsed = parseOutput('json', accumulatedText, { validate: false });
      const adapted = adaptFieldAnnotationProtocol(parsed);
      if (adapted != null) schema = adapted;
    }
  }
  // 统一 Parser/Schema：识别到 field_mapping_collection 外壳时归一化并校验；
  // 非 collection 外壳（自定义钩子返回的松散结构）保持原样返回，兼容既有调用方。
  const normalizedImage = normalizeFieldExtractionCollection(schema);
  if (normalizedImage) {
    assertSchema('payload/field-extraction-output.schema.json', normalizedImage);
    return normalizedImage;
  }
  return normalizeAnnotationSchema(schema);
}

// 调用选项层 schema 由本文件注册（schema-registry 为内置注册，不重复维护双轨）。
registerSchema('service/fastgpt-field-annotation-input.schema.json', serviceInputSchema);
registerSchema('service/fastgpt-field-annotation-output.schema.json', serviceOutputSchema);

registerService(FIELD_ANNOTATION_SERVICE, {
  provider: 'fastgpt',
  protocol: 'chat-completions+sse',
  configKey: 'FASTGPT_AI_ANNOTATION_CONFIG',
  inputSchemaId: 'service/fastgpt-field-annotation-input.schema.json',
  outputSchemaId: 'service/fastgpt-field-annotation-output.schema.json',
  promptTemplateIds: ['uploadReview.guideQuestion', 'uploadReview.fieldAnnotation'],
  execute: (payload: unknown) => streamFieldAnnotation(normalizeAnnotationPayload(payload))
});

function isFastGPTFilePart(value: unknown): value is FastGPTFilePart {
  return isRecord(value)
    && value.type === 'file_url'
    && typeof value.name === 'string'
    && typeof value.url === 'string'
    && value.fileType === 'file';
}

function normalizeAnnotationPayload(payload: unknown): FieldAnnotationOptions {
  if (!isRecord(payload)) return {};
  return {
    prompt: typeof payload.prompt === 'string' ? payload.prompt : undefined,
    payload: payload.payload,
    files: Array.isArray(payload.files) ? payload.files.filter(isFastGPTFilePart) : [],
    variables: isRecord(payload.variables) ? payload.variables : {},
    chatId: typeof payload.chatId === 'string' ? payload.chatId : undefined,
    stream: typeof payload.stream === 'boolean' ? payload.stream : undefined,
    detail: typeof payload.detail === 'boolean' ? payload.detail : undefined,
    signal: payload.signal instanceof AbortSignal ? payload.signal : undefined,
    onEvent: typeof payload.onEvent === 'function'
      ? payload.onEvent as FieldAnnotationOptions['onEvent']
      : undefined,
    onText: typeof payload.onText === 'function'
      ? payload.onText as FieldAnnotationOptions['onText']
      : undefined,
    findSchemaFromEvent: typeof payload.findSchemaFromEvent === 'function'
      ? payload.findSchemaFromEvent as FieldAnnotationOptions['findSchemaFromEvent']
      : undefined,
    shouldSkipDelta: typeof payload.shouldSkipDelta === 'function'
      ? payload.shouldSkipDelta as FieldAnnotationOptions['shouldSkipDelta']
      : undefined
  };
}

/** 双协议 Tool 的 field_annotation wrapper 适配为内部统一集合外壳。 */
function adaptFieldAnnotationProtocol(value: unknown): Record<string, unknown> | null {
  if (!isRecord(value)) return null;
  const payload = isRecord(value.payload) ? value.payload : value;
  const protocol = value.type || payload['协议类型'];
  if (protocol !== 'field_annotation' && payload['协议类型'] !== 'field_annotation') return null;
  const columns = toColumnArray(payload.columns);
  if (!columns.length) return null;
  return {
    ...payload,
    templateType: 'field_mapping_collection',
    filename: typeof payload.filename === 'string' ? payload.filename : String(payload['文件名'] || ''),
    sheetName: typeof payload.sheetName === 'string' ? payload.sheetName : String(payload['Sheet 名'] || ''),
    columns
  };
}

/** 业务输出契约 Schema（与 output-parser-registry 的 field-annotation.collection parser 共用）。 */
const FIELD_ANNOTATION_OUTPUT_SCHEMA_ID = 'payload/field-annotation-output.schema.json';

/**
 * 默认 Schema 提取器：不依赖调用方钩子，从事件字段与 delta content 双通道识别 field_mapping_collection 外壳。
 * 真实 Workflow 输出通道是 delta content（模型把 JSON 外壳作为文本输出），事件级字段仅作兜底。
 */
function defaultFindSchemaFromEvent(event: FastGPTSseEvent): unknown {
  if (!isStreamEvent(event)) return null;
  const fromEvent = parseOutput('field-annotation.collection', event, { validate: false });
  if (fromEvent != null) return fromEvent;

  const delta = event.choices?.[0]?.delta?.content;
  if (typeof delta !== 'string' || !delta.trim()) return null;
  const fromDelta = parseOutput('field-annotation.collection', delta, { validate: false });
  return fromDelta ?? null;
}

function isCollectionShell(value: unknown): value is Record<string, unknown> {
  return isRecord(value) && value.templateType === 'field_mapping_collection';
}

/**
 * 将 columns 归一化为合法数组：
 * - 数组：过滤保留对象项（原实现行为）；
 * - 对象：优先按数字 key 升序提取（真实 Workflow 的 keyed-by-index 形态），其次识别 { items: [...] } 包装结构；
 * - 单个列对象（如 { columnIndex: 0, key: ... }）：包装为单元素数组；
 * - 其他形态（null/字符串等）：回退为空数组，避免输出 Schema 校验失败。
 * 列对象引用原样保留（含 columnIndex/key/confidence 等字段），不会丢失原始合法列字段。
 */
function toColumnArray(value: unknown): Array<Record<string, unknown>> {
  if (Array.isArray(value)) {
    return value.filter(isRecord);
  }
  if (isRecord(value)) {
    const indexKeys = Object.keys(value)
      .filter(key => /^\d+$/.test(key))
      .sort((a, b) => Number(a) - Number(b));
    if (indexKeys.length) {
      const columns = indexKeys.map(key => value[key]).filter(isRecord);
      if (columns.length) return columns;
    }
    if (Array.isArray(value.items)) {
      return value.items.filter(isRecord);
    }
    // 单个列对象形态（真实 Workflow 可能把唯一一列直接作为对象返回）。
    if ('columnIndex' in value) return [value];
  }
  return [];
}

/** 收集顶层与 schemas[].columns 的全部列，并把 schemaId/tableId 带到列上。 */
function collectAnnotationColumns(shell: Record<string, unknown>): Array<Record<string, unknown>> {
  const columns: Array<Record<string, unknown>> = [];
  toColumnArray(shell.columns).forEach(column => columns.push(column));
  toColumnArray(shell.schemas).forEach(schema => {
    const schemaId = typeof schema.schemaId === 'string' ? schema.schemaId : undefined;
    const tableId = isRecord(schema.target) && typeof schema.target.tableId === 'string'
      ? schema.target.tableId
      : undefined;
    toColumnArray(schema.columns).forEach(column => columns.push({
      ...column,
      schemaId: typeof column.schemaId === 'string' ? column.schemaId : schemaId,
      tableId: typeof column.tableId === 'string' ? column.tableId : tableId
    }));
  });
  return columns;
}

function toFiniteNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function toFiniteInteger(value: unknown): number | null {
  const number = toFiniteNumber(value);
  return number != null && Number.isInteger(number) ? number : null;
}

function firstString(...values: unknown[]): string {
  for (const value of values) {
    if (typeof value === 'string' && value) return value;
  }
  return '';
}

/** 按 columnIndex 合并 reviewFields：Workflow 原有项优先，派生项只补缺。 */
function mergeReviewFields(
  existing: unknown[],
  derived: Array<Record<string, unknown>>
): Array<Record<string, unknown>> {
  const byIndex = new Map<number, Record<string, unknown>>();
  existing.filter(isRecord).forEach(field => {
    const index = toFiniteInteger(field.columnIndex);
    if (index != null) byIndex.set(index, { ...field, columnIndex: index });
  });
  derived.forEach(field => {
    const index = toFiniteInteger(field.columnIndex);
    if (index != null && !byIndex.has(index)) byIndex.set(index, field);
  });
  return [...byIndex.values()];
}

/**
 * 归一化 field_mapping_collection 外壳并做输出 Schema 校验。
 * Gate 保证：Workflow 标记 requiresReview 或置信度低于 lowConfidenceThreshold 的列，
 * 必须进入 reviewFields（页面据此渲染 ai-review 徽标）；这些标记用于提示用户，最终由用户确认是否接受。
 */
function normalizeAnnotationSchema(value: unknown): unknown {
  if (!isCollectionShell(value)) return value;

  const thresholds = isRecord(value.thresholds) ? value.thresholds : {};
  const lowConfidenceThreshold = toFiniteNumber(thresholds.lowConfidenceThreshold) ?? 0.6;
  const columns = collectAnnotationColumns(value);
  // fail-closed：field_mapping_collection 必须至少有一个有效列来源
  // （顶层 columns 或 schemas[].columns 非空），否则视为契约漂移显式失败，
  // 不得把空结果归一化为空数组并误判为成功业务结果。
  if (columns.length === 0) {
    throw new SchemaValidationError(FIELD_ANNOTATION_OUTPUT_SCHEMA_ID, [{
      path: '$.columns',
      message: 'field_mapping_collection 缺少有效列来源（顶层 columns 与 schemas[].columns 均为空）'
    }]);
  }
  const reviewFields = Array.isArray(value.reviewFields) ? value.reviewFields : [];
  const sheetName = typeof value.sheetName === 'string' ? value.sheetName : undefined;

  const derived = columns
    .map(column => {
      const confidence = toFiniteNumber(column.confidence);
      // 保守标记：requiresReview、低置信度、或无法识别（无 tag 且无 key）的列必须进入 reviewFields，
      // 页面展示 ai-review / ai-empty 提示；用户点击确认时可接受并固化当前结果。
      const unrecognized = !firstString(column.tag, column.key);
      const needsReview = Boolean(column.requiresReview)
        || (confidence != null && confidence < lowConfidenceThreshold)
        || unrecognized;
      if (!needsReview) return null;
      const columnIndex = toFiniteInteger(column.columnIndex);
      if (columnIndex == null) return null;
      const derivedItem: Record<string, unknown> = {
        schemaId: typeof column.schemaId === 'string' ? column.schemaId : undefined,
        tableId: typeof column.tableId === 'string' ? column.tableId : undefined,
        sheetName,
        columnIndex,
        sourceHeader: firstString(column.sourceHeader, column.name, '第 ' + (columnIndex + 1) + ' 列'),
        key: firstString(column.key, column.tag),
        label: firstString(column.label, column.tag),
        confidence: confidence ?? null,
        reason: firstString(column.reason, '置信度低于阈值或需人工确认'),
        requiresReview: true
      };
      if (Array.isArray(column.reviewTypes)) {
        derivedItem.reviewTypes = column.reviewTypes.filter((item): item is string => typeof item === 'string');
      }
      return derivedItem;
    })
    .filter((item): item is Record<string, unknown> => item != null);

  const normalized = {
    ...value,
    thresholds,
    // 归一化顶层 columns 与 schemas[].columns：真实 Workflow 可能返回 keyed-by-index 对象或包装结构，
    // 输出 Schema 要求 array；统一转成合法数组，列对象原样保留，不丢失原始合法列字段。
    columns: toColumnArray(value.columns),
    schemas: toColumnArray(value.schemas).map(schema => ({
      ...schema,
      columns: toColumnArray(schema.columns)
    })),
    reviewFields: mergeReviewFields(reviewFields, derived)
  };
  // 运行时校验：契约漂移（外壳结构非法）必须显式失败，不得静默回退成成功业务结果；
  // 归一化后的列若仍缺必填 columnIndex，此处会抛 SchemaValidationError。
  assertSchema(FIELD_ANNOTATION_OUTPUT_SCHEMA_ID, normalized);
  return normalized;
}
