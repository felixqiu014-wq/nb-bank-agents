// 上传审阅页字段归一动作：极简 columns 协议 + 前端 tag→metadata key 映射。
// 表格仍由 legacy DOM 渲染，但 AI Schema、列字段和回填入口均通过类型边界。

import {
  streamFieldAnnotation,
  streamImageFieldExtraction,
  resolveAnnotationConfig
} from '../../services/fastgpt/field-annotation.service';
import {
  findFieldMappingCollection,
  normalizeFieldMappingSchema,
  findFieldExtractionCollection,
  normalizeFieldExtractionCollection,
  type FieldMappingCollection,
  type FieldExtractionCollection
} from '../../services/fastgpt/schema-collection';
import type { FastGPTFilePart, FastGPTSseEvent } from '../../types/fastgpt';
import { cleanText } from '../../utils/text';
import { resolveMetadataTag } from '../../utils/metadata-tag';
import { metadataRegistry } from '../../services/metadata/metadata-registry';
import type {
  MetadataField,
  MetadataTagGroup,
  MetadataTable
} from '../../services/metadata/metadata-registry';

interface ReviewSheet {
  sheetName?: string;
  tableId?: string;
  [key: string]: unknown;
}

interface ReviewFile {
  fileName?: string;
  sheets?: ReviewSheet[];
  tableId?: string;
  [key: string]: unknown;
}

interface ActiveSheetInfo {
  file?: ReviewFile;
  sheet?: ReviewSheet;
}

export interface AnnotationColumn {
  columnIndex: number;
  tag?: string;
  key?: string;
  label?: string;
  name?: string;
  sourceHeader?: string;
  value?: string[];
  confidence?: unknown;
  requiresReview?: boolean;
  reason?: string;
  [key: string]: unknown;
}

export interface AnnotationReviewField {
  columnIndex: number;
  name?: string;
  sourceHeader?: string;
  tag?: string;
  key?: string;
  reason?: string;
  [key: string]: unknown;
}

export interface FieldAnnotationSchema {
  templateType?: string;
  schemaVersion?: string;
  columns?: AnnotationColumn[];
  schemas?: Array<{ columns?: AnnotationColumn[]; [key: string]: unknown }>;
  reviewFields?: AnnotationReviewField[];
  [key: string]: unknown;
}

export interface AnnotationTableColumn extends AnnotationColumn {
  tag: string;
  value: string[];
}

export interface UnmappedField {
  index: number;
  header: string;
  tag: string;
  key: string;
  unmapped: boolean;
  review: boolean;
}

export interface FieldAnnotationPayload {
  type: 'field_annotation' | 'image_field_annotation';
  action: 'annotate_current_table' | 'annotate_current_field' | 'extract_image_fields' | 'ask';
  sourceKind?: 'table' | 'document' | 'image';
  sourceId?: string;
  target: string;
  tableId?: string;
  filename?: string;
  sheetName?: string;
  question?: string;
  col?: number;
  columns: AnnotationTableColumn[];
  annotations?: Array<Record<string, unknown>>;
  [key: string]: unknown;
}

export interface UploadReviewAnnotationDeps {
  getActiveTable: () => HTMLTableElement | null;
  getActiveSheetInfo: () => ActiveSheetInfo;
  getMappingInputKey: (input: HTMLInputElement) => string;
  sanitizeFileName?: (value: string) => string;
  currentBusinessTableId: (file?: ReviewFile) => string;
  getReviewTarget: () => string;
  getActiveColumnIndex?: () => number;
  getActiveSheetIndex?: () => number;
  setActiveBusinessTableId?: (tableId: string) => boolean;
  metadataFieldByKey?: (key: string) => MetadataField | null;
  setMappingInput: (input: HTMLInputElement, key: string, label: string) => void;
  getTagLabelByKey: (key: string) => string;
  markActiveColumn: (table?: HTMLTableElement | null) => void;
  setLowConfidenceBadge: (input: HTMLInputElement, show: boolean) => void;
  /** 未能识别列的“保留原始标签 + 小字徽标”能力（__ignore__ 列导出时跳过）。 */
  setIgnoreBadge?: (input: HTMLInputElement, show: boolean) => void;
  loadFieldTagGroups?: () => MetadataTagGroup[];
}

interface AnnotationStreamOptions {
  signal?: AbortSignal;
  documentContext?: string;
}

function tableCandidates(target: string): MetadataTable[] {
  return metadataRegistry.agent(target)?.tables || [];
}

function schemaColumns(schema: FieldAnnotationSchema): AnnotationColumn[] {
  // service 归一化后顶层 columns 可能为空数组（真实列在 schemas[0].columns）：
  // 只有非空才优先，避免空数组吞掉有效列。
  if (Array.isArray(schema.columns) && schema.columns.length) return schema.columns;
  return Array.isArray(schema.schemas) ? schema.schemas[0]?.columns || [] : [];
}

function getAnnotationConfig() {
  const config = resolveAnnotationConfig();
  if (!config.baseUrl || !config.apiKey || !config.appId) return null;
  return {
    ...config,
    chatId: config.chatId || `ai-field-annotation-${Date.now()}-${Math.random().toString(16).slice(2)}`
  };
}

/**
 * 统一解码结果的页面类型适配：helper 返回的通用 Record 外壳（FieldMappingCollection）
 * 转成页面结构化字段类型 FieldAnnotationSchema。运行时结构一致，仅静态类型收窄。
 */
function toAnnotationSchema(value: FieldMappingCollection | null): FieldAnnotationSchema | null {
  return value ? (value as FieldAnnotationSchema) : null;
}

export function createUploadReviewAnnotationActions(deps: UploadReviewAnnotationDeps) {
  if (!deps) throw new Error('缺少上传审阅字段标注依赖对象');

  function resolveTagToField(tag = '') {
    const { file } = deps.getActiveSheetInfo();
    const target = deps.getReviewTarget();
    const tableId = deps.currentBusinessTableId(file);
    const local = resolveMetadataTag(tag, {
      fields: metadataRegistry.fieldsForTable(target, tableId),
      tagGroups: deps.loadFieldTagGroups?.() || [],
      matchField: value => metadataRegistry.matchField(target, tableId, value)
    });
    if (local.matched) return { ...local, tableId };

    // Sheet 名可能只是“输入数据”等通用名称，无法直接路由到 canonical 表。
    const matches = tableCandidates(target).flatMap(table => {
      const field = metadataRegistry.matchField(target, table.id, tag);
      return field ? [{ tableId: table.id, field }] : [];
    });
    if (matches.length === 1) {
      return {
        key: matches[0].field.key,
        label: matches[0].field.label || tag,
        matched: true,
        tableId: matches[0].tableId
      };
    }
    return { ...local, tableId };
  }

  function inferTableIdFromSchema(schema: FieldAnnotationSchema): string {
    const { file } = deps.getActiveSheetInfo();
    const target = deps.getReviewTarget();
    const currentTableId = deps.currentBusinessTableId(file);
    const columns = schemaColumns(schema);
    const tags = columns
      .map(column => cleanText(column.tag || column.key || column.label || ''))
      .filter(Boolean);
    if (!tags.length) return currentTableId;

    const scores = tableCandidates(target)
      .map(table => ({
        id: table.id,
        matchedCount: tags.reduce(
          (count, tag) => count + (metadataRegistry.matchField(target, table.id, tag) ? 1 : 0),
          0
        )
      }))
      .filter(item => item.matchedCount > 0)
      .sort((left, right) => right.matchedCount - left.matchedCount);
    const best = scores[0];
    return best && (!scores[1] || best.matchedCount > scores[1].matchedCount)
      ? best.id
      : currentTableId;
  }

  function collectActiveTableColumns(limit = 5): AnnotationTableColumn[] {
    const table = deps.getActiveTable();
    if (!table) throw new Error('当前没有可标注的表格');
    const keyInputs = Array.from(table.querySelectorAll<HTMLInputElement>('.key-row .key-input'));
    const headRow = table.querySelector<HTMLTableRowElement>('.original-head');
    const nameCells = headRow
      ? Array.from(headRow.cells).filter(cell => !cell.classList.contains('control-cell'))
      : [];
    const valueRows = Array.from(table.rows)
      .filter(row => !row.classList.contains('key-row') && !row.classList.contains('original-head'))
      .map(row => Array.from(row.cells)
        .filter(cell => !cell.classList.contains('control-cell'))
        .map(cell => cleanText(cell.textContent || '')))
      .filter(row => row.some(Boolean))
      .slice(0, limit);
    const columnCount = Math.max(
      keyInputs.length,
      nameCells.length,
      ...valueRows.map(row => row.length),
      0
    );
    return Array.from({ length: columnCount }, (_, index) => {
      const visibleTag = cleanText(
        keyInputs[index]?.value || deps.getMappingInputKey(keyInputs[index]) || ''
      );
      const tag = visibleTag && !/^field_\d+$/i.test(visibleTag) ? visibleTag : '';
      const name = cleanText(nameCells[index]?.textContent || '');
      return {
        columnIndex: index,
        tag,
        name: name || undefined,
        value: valueRows.map(row => row[index] || '')
      };
    });
  }

  function buildCurrentFieldPayload(_activeColumnIndex?: number): FieldAnnotationPayload {
    const table = deps.getActiveTable();
    if (!table || !table.querySelector('.key-row')) {
      throw new Error('请先切换到 Excel/CSV 表格后再执行 AI 标签对齐');
    }
    const { file, sheet } = deps.getActiveSheetInfo();
    return {
      type: 'field_annotation',
      action: 'annotate_current_table',
      target: deps.getReviewTarget() || '',
      tableId: deps.currentBusinessTableId(file) || '',
      filename: file?.fileName || '',
      sheetName: sheet?.sheetName || '',
      columns: collectActiveTableColumns(5)
    };
  }

  function looksLikeSchemaDelta(value: unknown): boolean {
    const textValue = String(value || '').trim();
    return textValue.startsWith('{"schemaVersion"')
      || textValue.startsWith('{\n  "schemaVersion"')
      || /"templateType"\s*:\s*"field_mapping_collection"/.test(textValue);
  }

  /**
   * 统一解码入口：委托 schema-collection 的 field_mapping_collection 解码 + 归一 helper，
   * 与机器人（document_metadata_collection）共用同一套外壳查找/归一化约定。
   */
  function findSchemaFromEvent(event: unknown): FieldAnnotationSchema | null {
    return toAnnotationSchema(normalizeFieldMappingSchema(findFieldMappingCollection(event)));
  }

  function listUnmappedFields(): UnmappedField[] {
    const table = deps.getActiveTable();
    if (!table || !table.querySelector('.key-row')) return [];
    const inputs = Array.from(table.querySelectorAll<HTMLInputElement>('.key-row .key-input'));
    const headers = Array.from(table.querySelectorAll<HTMLTableCellElement>('.original-head th'))
      .filter(cell => !cell.classList.contains('control-cell'));
    return inputs.map((input, index) => {
      const tag = cleanText(input.value || deps.getMappingInputKey(input) || '');
      const key = deps.getMappingInputKey(input);
      const header = headers[index]?.textContent?.trim() || `第 ${index + 1} 列`;
      const unmapped = !tag || /^field_\d+$/i.test(tag) || input.classList.contains('ai-empty');
      const review = input.classList.contains('ai-review');
      return { index, header, tag, key, unmapped, review };
    }).filter(item => item.unmapped || item.review);
  }

  function answerLocalGuideQuestion(question: string): string {
    if (!/(还没.*(?:标注|归一)|未(?:标注|归一)|哪些字段|有什么字段)/.test(question)) return '';
    const fields = listUnmappedFields();
    if (!fields.length) return '当前表格没有发现未标注或待确认字段。';
    const lines = fields.slice(0, 20).map(item => (
      `${item.index + 1}. ${item.header}（${item.unmapped ? '未标注' : '需确认'}${item.tag ? `，当前：${item.tag}` : ''}）`
    ));
    const suffix = fields.length > 20 ? `\n其余 ${fields.length - 20} 个字段可继续滚动查看。` : '';
    return `当前表格有 ${fields.length} 个字段未标注或需确认：\n${lines.join('\n')}${suffix}`;
  }

  function parseMentionedColumnNumber(question = ''): number | null {
    const textValue = cleanText(question);
    const cnMap: Record<string, number> = {
      一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5,
      六: 6, 七: 7, 八: 8, 九: 9, 十: 10
    };
    const digit = textValue.match(/第\s*(\d+)\s*列/);
    if (digit) return Math.max(1, Number(digit[1]));
    const cn = textValue.match(/第\s*([一二两三四五六七八九十])\s*列/);
    if (cn) return Math.max(1, cnMap[cn[1]] || 1);
    return null;
  }

  function buildGuideQuestionPayload(question: string): FieldAnnotationPayload {
    const table = deps.getActiveTable();
    const columns = table?.querySelector('.key-row') ? collectActiveTableColumns(5) : [];
    const col = parseMentionedColumnNumber(question);
    const { file, sheet } = deps.getActiveSheetInfo();
    return {
      type: 'field_annotation',
      action: 'ask',
      target: deps.getReviewTarget() || '',
      question,
      filename: file?.fileName || '',
      sheetName: sheet?.sheetName || '',
      ...(Number.isInteger(col) ? { col: col as number } : {}),
      columns
    };
  }

  function setUnresolvedTag(input: HTMLInputElement, tag: string, reason = ''): void {
    input.value = tag || '';
    input.dataset.key = '';
    input.dataset.label = tag || '';
    input.dataset.metadataRef = '';
    input.dataset.type = '';
    input.dataset.requirement = 'optional';
    input.classList.add(tag ? 'ai-review' : 'ai-empty');
    input.title = reason || (tag ? `未匹配到前端元字段：${tag}` : '建议人工确认');
    deps.setLowConfidenceBadge(input, true);
  }

  /**
   * 人工应用有效标签：把「AI 未人工处理」字段（ai-review / ai-empty）标记为已人工处理。
   * - 仅当 key 为有效前端元字段（非空、非 __ignore__、非 field_NNN 占位）时才清除待确认
   *   状态（fail-closed：占位/无效 key 不清除，避免把未处理当人工确认）；
   * - 成功：写回映射（setMappingInput）、清除 ai-review/ai-empty、清 title、移除低置信徽标。
   * 语义对齐 ai-result-components-contract.md §3.2 AiFieldValue.editable
   * （人工可修订，修订后重新确认；未处理字段不得绕过确认门禁）。
   */
  function applyFieldTagByHuman(
    input: HTMLInputElement | null | undefined,
    key: string,
    label = ''
  ): boolean {
    if (!input) return false;
    const normalizedKey = String(key || '').trim();
    if (!normalizedKey || normalizedKey === '__ignore__' || /^field_\d+$/i.test(normalizedKey)) {
      return false;
    }
    deps.setMappingInput(input, normalizedKey, label || deps.getTagLabelByKey(normalizedKey));
    input.classList.remove('ai-review', 'ai-empty');
    input.title = '';
    deps.setLowConfidenceBadge(input, false);
    deps.setIgnoreBadge?.(input, false);
    return true;
  }

  /**
   * 人工编辑清除绑定（委托）：scope 内 .key-input 输入非空有效内容即视为人工处理，
   * 清除该字段 ai-review/ai-empty 与低置信徽标。返回解除函数。
   * 页面 #reviewContent 已由 flow-actions 自动接线（bindManualReviewClear），
   * 本函数供测试与其他宿主复用同一语义。
   */
  function bindFieldManualEditClear(scope: ParentNode = document): () => void {
    const handler = (event: Event): void => {
      const input = event.target;
      if (!(input instanceof HTMLInputElement) || !input.classList.contains('key-input')) return;
      if (!input.classList.contains('ai-review') && !input.classList.contains('ai-empty')) return;
      const value = input.value.trim();
      if (!value || /^field_\d+$/i.test(value)) return;
      input.classList.remove('ai-review', 'ai-empty');
      input.title = '';
      deps.setLowConfidenceBadge(input, false);
    };
    scope.addEventListener('input', handler, true);
    return () => scope.removeEventListener('input', handler, true);
  }

  function applySchemaToActiveTable(schema: FieldAnnotationSchema): { appliedCount: number } {
    const table = deps.getActiveTable();
    const columns = schemaColumns(schema);
    if (!table || !columns.length) return { appliedCount: 0 };

    const inferredTableId = inferTableIdFromSchema(schema);
    if (inferredTableId && inferredTableId !== deps.currentBusinessTableId(deps.getActiveSheetInfo().file)) {
      deps.setActiveBusinessTableId?.(inferredTableId);
    }
    const inputs = Array.from(table.querySelectorAll<HTMLInputElement>('.key-row .key-input'));
    inputs.forEach(input => {
      input.classList.remove('ai-review', 'ai-empty');
      input.title = '';
      deps.setLowConfidenceBadge(input, false);
      deps.setIgnoreBadge?.(input, false);
    });
    let appliedCount = 0;
    columns.forEach(column => {
      const input = inputs[column.columnIndex];
      if (!input) return;
      const tag = cleanText(column.tag || column.key || column.label || '');
      const resolved = resolveTagToField(tag);
      const confidence = Number(column.confidence);
      const requiresReview = Boolean(
        column.requiresReview
        || !resolved.key
        || (Number.isFinite(confidence) && confidence < 0.6)
      );
      if (resolved.key === '__ignore__') {
        // AI 判定该列为无用列：保留原始标签（不覆盖），dataset.key 置 __ignore__（导出跳过），
        // 旁边加“未能识别”小字提示，避免用户误以为字段丢失。
        deps.setMappingInput(input, '__ignore__', cleanText(column.name || column.sourceHeader || input.value || tag || '__ignore__'));
        deps.setIgnoreBadge?.(input, true);
        appliedCount += 1;
      } else if (resolved.matched) {
        deps.setMappingInput(input, resolved.key, resolved.label || tag);
        appliedCount += 1;
      } else {
        setUnresolvedTag(input, tag, column.reason);
      }
      if (requiresReview && resolved.matched && resolved.key !== '__ignore__') {
        input.classList.add('ai-review');
        input.title = `${column.name || column.sourceHeader || ''}：${column.reason || '建议人工确认'}`;
        deps.setLowConfidenceBadge(input, true);
      }
    });
    (schema.reviewFields || []).forEach(field => {
      const input = inputs[field.columnIndex];
      if (!input) return;
      input.classList.add(field.tag || field.key ? 'ai-review' : 'ai-empty');
      input.title = `${field.name || field.sourceHeader || ''}：${field.reason || '建议人工确认'}`;
      deps.setLowConfidenceBadge(input, true);
    });
    deps.markActiveColumn(table);
    return { appliedCount };
  }

  async function callGuideQuestionStream(
    question: string,
    onText: (delta: string) => void
  ): Promise<FieldAnnotationSchema | null> {
    const payload = buildGuideQuestionPayload(question);
    const prompt = JSON.stringify(payload, null, 2);
    const schema = await streamFieldAnnotation({
      prompt,
      chatId: `guide-chat-${Date.now()}-${Math.random().toString(16).slice(2)}`,
      variables: {
        source: 'upload-review-guide-chat',
        filename: payload.filename,
        sheetName: payload.sheetName,
        tableCount: payload.columns.length
      },
      findSchemaFromEvent: event => findSchemaFromEvent(event),
      // 对话窗口必须能看到流式输出。结构化双协议结果由服务层适配，不能在这里把所有 delta 吞掉。
      onText
    });
    const normalized = toAnnotationSchema(normalizeFieldMappingSchema(schema));
    if (normalized) applySchemaToActiveTable(normalized);
    return normalized;
  }

  async function callImageFieldExtractionStream(
    image: File | File[] | FastGPTFilePart[],
    sourceId: string,
    onText: (delta: string) => void = () => {},
    { signal, documentContext }: AnnotationStreamOptions = {}
  ): Promise<FieldExtractionCollection | null> {
    const config = getAnnotationConfig();
    if (!config) throw new Error('未加载字段标注配置，请检查 config/fastgpt-ai-annotation-config.js 或 config/fastgpt-config.js');
    const localImages = Array.isArray(image) && (
      image.length === 0 || (typeof File !== 'undefined' && image[0] instanceof File)
    )
      ? image as File[]
      : undefined;
    const files = Array.isArray(image) && !localImages ? image as FastGPTFilePart[] : undefined;
    const filename = localImages?.[0]?.name || files?.[0]?.name
      || (typeof File !== 'undefined' && image instanceof File ? image.name : '');
    if (!filename || (Array.isArray(image) && !image.length)) throw new Error('图片视图没有可发送的图片 URL');
    const payload = {
      type: 'image_field_annotation' as const,
      action: 'extract_image_fields' as const,
      sourceKind: 'image' as const,
      sourceId: sourceId || filename,
      filename,
      target: deps.getReviewTarget(),
      documentContext: documentContext || undefined
    };
    const result = await streamImageFieldExtraction({
      payload,
      ...(files ? { files } : localImages ? { images: localImages } : { image: image as File }),
      chatId: config.chatId,
      variables: {
        source: 'upload-review-image-field-extraction',
        sourceId: payload.sourceId,
        filename: payload.filename,
        imageCount: files?.length || 1
      },
      findSchemaFromEvent: event => normalizeFieldExtractionCollection(findFieldExtractionCollection(event)),
      onText,
      signal
    });
    return normalizeFieldExtractionCollection(result);
  }

  async function callFieldAnnotationStream(
    payload: FieldAnnotationPayload,
    onText: (delta: string) => void = () => {},
    { signal }: AnnotationStreamOptions = {}
  ): Promise<FieldAnnotationSchema | null> {
    const config = getAnnotationConfig();
    if (!config) {
      throw new Error('未加载字段标注配置，请检查 config/fastgpt-ai-annotation-config.js 或 config/fastgpt-config.js');
    }
    const prompt = JSON.stringify(payload, null, 2);
    const schema = await streamFieldAnnotation({
      prompt,
      chatId: config.chatId,
      variables: {
        source: 'upload-review-ui',
        filename: payload.filename,
        sheetName: payload.sheetName,
        tableCount: payload.columns?.length || 0
      },
      findSchemaFromEvent: (event: FastGPTSseEvent) => findSchemaFromEvent(event),
      shouldSkipDelta: looksLikeSchemaDelta,
      onText,
      signal
    });
    // fail-closed：API 成功但流结束仍未解码到 field_mapping_collection 外壳时显式失败，
    // 不得把 null 当成成功业务结果返回给页面。
    const normalized = toAnnotationSchema(normalizeFieldMappingSchema(schema));
    if (!normalized) {
      throw new Error('未从工作流事件中解码到 field_mapping_collection schema');
    }
    return normalized;
  }

  return {
    collectActiveTableColumns,
    buildCurrentFieldPayload,
    looksLikeSchemaDelta,
    findSchemaFromEvent,
    listUnmappedFields,
    answerLocalGuideQuestion,
    buildGuideQuestionPayload,
    applySchemaToActiveTable,
    callGuideQuestionStream,
    callFieldAnnotationStream,
    callImageFieldExtractionStream,
    inferTableIdFromSchema,
    applyFieldTagByHuman,
    bindFieldManualEditClear
  };
}
