// AI 输出解析器注册表：统一处理 JSON、Markdown 代码块和流式文本中的 JSON 片段。
// 解析与业务领域归一化分离；本文件不把任何 AI 输出直接当作业务事实。

import {
  assertSchema,
  type SchemaValidationIssue,
  validateRegisteredSchema
} from './schema-registry';
import { isRecord } from '../utils/coerce';

export interface OutputParserDefinition<T = unknown> {
  parserKey?: string;
  schemaId?: string;
  parse: (value: unknown) => T | null;
}

export interface RegisteredOutputParser<T = unknown> extends OutputParserDefinition<T> {
  parserKey: string;
}

export interface ParseOutputOptions {
  /** false 表示只解析不校验；默认 true（已声明 schema 的 parser 必须校验）。 */
  validate?: boolean;
  /** 显式指定校验 schema，优先于 parser 声明的 schemaId；用于 json 等通用 parser 绑定具体组件输出契约。 */
  schemaId?: string;
}

const parsers = new Map<string, RegisteredOutputParser>();

export function registerOutputParser<T = unknown>(
  parserKey: string,
  definition: OutputParserDefinition<T>
): RegisteredOutputParser<T> {
  if (!parserKey) throw new Error('缺少 parserKey');
  if (typeof definition.parse !== 'function') throw new Error(`解析器缺少 parse：${parserKey}`);
  const parser: RegisteredOutputParser<T> = { ...definition, parserKey };
  parsers.set(parserKey, parser as RegisteredOutputParser);
  return parser;
}

export function getOutputParser(parserKey: string): RegisteredOutputParser | null {
  return parserKey ? parsers.get(parserKey) || null : null;
}

export function hasOutputParser(parserKey: string): boolean {
  return parsers.has(parserKey);
}

export function listOutputParsers(): RegisteredOutputParser[] {
  return [...parsers.values()];
}

/**
 * 统一从未知值中读取 JSON。
 *
 * 支持：已经解析的 object/array、完整 JSON 字符串、Markdown JSON 代码块、
 * 自然语言中包裹的首个完整对象或数组。字符串不完整时返回 null，适合流式增量调用。
 */
export function parseAiJson(value: unknown): unknown | null {
  if (isRecord(value) || Array.isArray(value)) return value;
  if (typeof value !== 'string' || !value.trim()) return null;

  for (const candidate of extractJsonCandidates(value)) {
    try {
      return JSON.parse(candidate) as unknown;
    } catch {
      // 候选可能只是流式中间片段，继续尝试后续候选。
    }
  }
  return null;
}

/** 返回去重后的 JSON 候选，顺序优先完整字符串、代码块和较早发现的片段。 */
export function extractJsonCandidates(value: string): string[] {
  const raw = String(value || '').trim();
  if (!raw) return [];

  const candidates: string[] = [raw];
  const fenced = raw.match(/```(?:json|JSON)?\s*([\s\S]*?)```/);
  if (fenced?.[1]) candidates.push(fenced[1].trim());

  for (let start = 0; start < raw.length; start += 1) {
    if (raw[start] !== '{' && raw[start] !== '[') continue;
    const end = findJsonEnd(raw, start);
    if (end >= 0) candidates.push(raw.slice(start, end + 1));
  }

  return [...new Set(candidates.filter(Boolean))];
}

/**
 * 按注册的 parser 解析并校验输出。
 * 解析不到结果返回 null；解析到但违反 Schema 时抛出 SchemaValidationError，
 * 防止 Workflow 契约漂移被静默吞掉。
 */
export function parseOutput<T = unknown>(
  parserKey: string,
  value: unknown,
  options: ParseOutputOptions = {}
): T | null {
  const parser = getOutputParser(parserKey);
  if (!parser) throw new Error(`未注册输出解析器：${parserKey}`);

  const parsed = parser.parse(value);
  if (parsed == null || options.validate === false) return parsed as T | null;
  const schemaId = options.schemaId || parser.schemaId;
  if (schemaId) assertSchema(schemaId, parsed);
  return parsed as T;
}

export function validateParsedOutput(
  schemaId: string,
  value: unknown
): SchemaValidationIssue[] {
  return validateRegisteredSchema(schemaId, value);
}

/** 仅用于自定义 Schema 的调用方，避免业务层自行 import 校验实现。 */
export function assertOutputSchema(schemaId: string, value: unknown): void {
  assertSchema(schemaId, value);
}

function findJsonEnd(text: string, start: number): number {
  const stack: string[] = [];
  let inString = false;
  let escaped = false;

  for (let index = start; index < text.length; index += 1) {
    const character = text[index];
    if (escaped) {
      escaped = false;
      continue;
    }
    if (character === '\\' && inString) {
      escaped = true;
      continue;
    }
    if (character === '"') {
      inString = !inString;
      continue;
    }
    if (inString) continue;

    if (character === '{' || character === '[') {
      stack.push(character);
      continue;
    }
    if (character !== '}' && character !== ']') continue;

    const expected = character === '}' ? '{' : '[';
    if (stack.at(-1) !== expected) return -1;
    stack.pop();
    if (!stack.length) return index;
  }
  return -1;
}

function findCollection(value: unknown, templateType: string, visited = new Set<object>()): Record<string, unknown> | null {
  if (typeof value === 'string') {
    const parsed = parseAiJson(value);
    return parsed == null ? null : findCollection(parsed, templateType, visited);
  }
  if (!value || typeof value !== 'object' || visited.has(value)) return null;
  visited.add(value);

  if (Array.isArray(value)) {
    for (const child of value) {
      const found = findCollection(child, templateType, visited);
      if (found) return found;
    }
    return null;
  }

  const record = value as Record<string, unknown>;
  if (record.templateType === templateType) return record;
  if (isRecord(record.result)) {
    const found = findCollection(record.result, templateType, visited);
    if (found) return found;
  }
  if (isRecord(record.schema)) {
    const found = findCollection(record.schema, templateType, visited);
    if (found) return found;
  }
  for (const child of Object.values(record)) {
    const found = findCollection(child, templateType, visited);
    if (found) return found;
  }
  return null;
}

registerOutputParser('json', { parse: parseAiJson });
registerOutputParser('document-metadata.collection', {
  schemaId: 'payload/document-metadata-extraction-output.schema.json',
  parse: value => findCollection(value, 'document_metadata_collection')
});
registerOutputParser('field-annotation.collection', {
  schemaId: 'payload/field-annotation-output.schema.json',
  parse: value => findCollection(value, 'field_mapping_collection')
});
registerOutputParser('field-extraction.collection', {
  schemaId: 'payload/field-extraction-output.schema.json',
  parse: value => findCollection(value, 'field_extraction_collection')
});
registerOutputParser('scene-result.v1', {
  parse: value => {
    const parsed = parseAiJson(value);
    if (!isRecord(parsed)) return null;

    // 直接命中场景结果外壳。
    if (isSceneResult(parsed)) return parsed;

    // answer 字段可能是模型把 JSON 包成字符串返回（顶层）。
    if (typeof parsed.answer === 'string') {
      const answer = parseAiJson(parsed.answer);
      if (isSceneResult(answer)) return answer;
    }

    // 旧外壳层级：result 解壳后再次尝试。
    const result = isRecord(parsed.result) ? parsed.result : null;
    if (isSceneResult(result)) return result;

    // 兼容 result 内层再包一层字符串 answer 的层级，与顶层 answer 解壳口径一致。
    if (isRecord(result) && typeof result.answer === 'string') {
      const nestedAnswer = parseAiJson(result.answer);
      if (isSceneResult(nestedAnswer)) return nestedAnswer;
    }

    return null;
  }
});

function isSceneResult(value: unknown): value is SceneResultRecord {
  return isRecord(value)
    && value.schemaVersion === 'scene-result.v1'
    && typeof value.kind === 'string';
}

/** scene-result.v1 外壳的最小结构；用于类型守卫时避免把父类型收窄成 never。 */
interface SceneResultRecord extends Record<string, unknown> {
  schemaVersion?: unknown;
  kind?: unknown;
}
