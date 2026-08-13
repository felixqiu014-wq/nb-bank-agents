// 上传审阅页字段归一动作：极简 columns 协议 + 前端 tag→metadata key 映射。
// 表格仍由 legacy DOM 渲染，但 AI Schema、列字段和回填入口均通过类型边界。

import {
  streamFieldAnnotation,
  resolveAnnotationConfig
} from '../../services/fastgpt/field-annotation.service';
import type { FastGPTSseEvent } from '../../types/fastgpt';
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
  type: 'field_annotation';
  action: 'annotate_current_table' | 'ask';
  target: string;
  tableId?: string;
  filename?: string;
  sheetName?: string;
  question?: string;
  col?: number;
  columns: AnnotationTableColumn[];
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
  loadFieldTagGroups?: () => MetadataTagGroup[];
}

interface AnnotationStreamOptions {
  signal?: AbortSignal;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function tableCandidates(target: string): MetadataTable[] {
  return metadataRegistry.agent(target)?.tables || [];
}

function schemaColumns(schema: FieldAnnotationSchema): AnnotationColumn[] {
  if (Array.isArray(schema.columns)) return schema.columns;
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

function normalizeSchema(value: unknown): FieldAnnotationSchema | null {
  if (!isRecord(value)) return null;
  const columns = Array.isArray(value.columns)
    ? value.columns.filter(isRecord) as AnnotationColumn[]
    : undefined;
  const schemas = Array.isArray(value.schemas)
    ? value.schemas.filter(isRecord).map(item => ({
        ...item,
        columns: Array.isArray(item.columns)
          ? item.columns.filter(isRecord) as AnnotationColumn[]
          : []
      }))
    : undefined;
  const reviewFields = Array.isArray(value.reviewFields)
    ? value.reviewFields
      .filter(isRecord)
      .map(item => ({
        ...item,
        columnIndex: Number(item.columnIndex)
      }))
      .filter(item => Number.isInteger(item.columnIndex)) as AnnotationReviewField[]
    : [];
  return {
    ...value,
    templateType: typeof value.templateType === 'string' ? value.templateType : undefined,
    schemaVersion: typeof value.schemaVersion === 'string' ? value.schemaVersion : undefined,
    columns,
    schemas,
    reviewFields
  };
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

  function findSchemaFromText(value = ''): FieldAnnotationSchema | null {
    const raw = String(value || '').trim();
    if (!raw || !raw.includes('field_mapping_collection')) return null;
    const candidates = [raw];
    const fenced = raw.match(/```(?:json)?\s*([\s\S]*?)```/i);
    if (fenced) candidates.unshift(fenced[1].trim());
    for (let start = raw.indexOf('{'); start >= 0; start = raw.indexOf('{', start + 1)) {
      let depth = 0;
      let inString = false;
      let escape = false;
      for (let index = start; index < raw.length; index += 1) {
        const char = raw[index];
        if (escape) { escape = false; continue; }
        if (char === '\\') { escape = true; continue; }
        if (char === '"') { inString = !inString; continue; }
        if (inString) continue;
        if (char === '{') depth += 1;
        if (char === '}') depth -= 1;
        if (depth === 0) {
          candidates.unshift(raw.slice(start, index + 1));
          break;
        }
      }
    }
    for (const candidate of candidates) {
      try {
        const parsed: unknown = JSON.parse(candidate);
        const found = findSchemaFromEvent(parsed);
        if (found) return found;
      } catch {
        // 继续尝试下一个候选。
      }
    }
    return null;
  }

  function findSchemaFromEvent(event: unknown): FieldAnnotationSchema | null {
    const visited = new Set<object>();
    const scan = (value: unknown): FieldAnnotationSchema | null => {
      if (!value) return null;
      if (typeof value === 'string') {
        if (!value.includes('field_mapping_collection')) return null;
        try {
          return scan(JSON.parse(value) as unknown);
        } catch {
          return findSchemaFromText(value);
        }
      }
      if (typeof value !== 'object' || visited.has(value)) return null;
      visited.add(value);
      if (Array.isArray(value)) {
        for (const item of value) {
          const found = scan(item);
          if (found) return found;
        }
        return null;
      }
      const record = value as Record<string, unknown>;
      if (record.templateType === 'field_mapping_collection') return normalizeSchema(record);
      if (isRecord(record.schema) && record.schema.templateType === 'field_mapping_collection') {
        return normalizeSchema(record.schema);
      }
      if (isRecord(record.cybchsQC) && record.cybchsQC.templateType === 'field_mapping_collection') {
        return normalizeSchema(record.cybchsQC);
      }
      const priorityKeys = [
        'cybchsQC', 'schema', 'pluginOutput', 'customOutputs', 'updateVarResult',
        'tool', 'responseData', 'childrenResponses'
      ];
      for (const key of priorityKeys) {
        const found = scan(record[key]);
        if (found) return found;
      }
      for (const child of Object.values(record)) {
        const found = scan(child);
        if (found) return found;
      }
      return null;
    };
    return scan(event);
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
        deps.setMappingInput(input, '__ignore__', '__ignore__');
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
      shouldSkipDelta: looksLikeSchemaDelta,
      onText
    });
    const normalized = normalizeSchema(schema);
    if (normalized) applySchemaToActiveTable(normalized);
    return normalized;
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
    return normalizeSchema(schema);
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
    inferTableIdFromSchema
  };
}
