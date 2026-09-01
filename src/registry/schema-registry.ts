// JSON Schema 注册与运行时校验。
// 这里只实现项目当前契约实际使用的 JSON Schema 子集，不引入重量级校验依赖。

import contractDocumentAnnotationInput from '../schemas/payload/contract-document-annotation-input.schema.json';
import contractDocumentAnnotationOutput from '../schemas/payload/contract-document-annotation-output.schema.json';
import documentMetadataInput from '../schemas/payload/document-metadata-extraction-input.schema.json';
import documentMetadataOutput from '../schemas/payload/document-metadata-extraction-output.schema.json';
import documentParseInput from '../schemas/payload/document-parse-input.schema.json';
import documentParseOutput from '../schemas/payload/document-parse-output.schema.json';
import fieldAnnotationInput from '../schemas/payload/field-annotation-input.schema.json';
import fieldAnnotationOutput from '../schemas/payload/field-annotation-output.schema.json';
import fieldExtractionOutput from '../schemas/payload/field-extraction-output.schema.json';
import chatInput from '../schemas/service/fastgpt-chat-input.schema.json';
import chatOutput from '../schemas/service/fastgpt-chat-output.schema.json';
import fileUploadInput from '../schemas/service/fastgpt-file-upload-input.schema.json';
import fileUploadOutput from '../schemas/service/fastgpt-file-upload-output.schema.json';
import fieldNormalizationInput from '../schemas/tool/field-normalization-input.schema.json';
import fieldNormalizationOutput from '../schemas/tool/field-normalization-output.schema.json';
// 调用选项层 schema：fastgpt.documentMetadata / fastgpt.fieldAnnotation 服务 executeService 直接收到的 payload 契约。
// 内置注册后，不 import 具体 Service 模块也能对这两个服务做 Schema 校验。
import serviceDocumentMetadataInput from '../schemas/service/fastgpt-document-metadata-input.schema.json';
import serviceDocumentMetadataOutput from '../schemas/service/fastgpt-document-metadata-output.schema.json';
import serviceFieldAnnotationInput from '../schemas/service/fastgpt-field-annotation-input.schema.json';
import serviceFieldAnnotationOutput from '../schemas/service/fastgpt-field-annotation-output.schema.json';
import { isRecord } from '../utils/coerce';

export interface JsonSchema {
  type?: string | string[];
  const?: unknown;
  enum?: unknown[];
  required?: string[];
  properties?: Record<string, JsonSchema>;
  items?: JsonSchema;
  additionalProperties?: boolean | JsonSchema;
  minimum?: number;
  maximum?: number;
  minItems?: number;
  maxItems?: number;
  format?: string;
  anyOf?: JsonSchema[];
  oneOf?: JsonSchema[];
  [key: string]: unknown;
}

export interface SchemaValidationIssue {
  path: string;
  message: string;
}

export class SchemaValidationError extends Error {
  readonly schemaId: string;
  readonly issues: SchemaValidationIssue[];

  constructor(schemaId: string, issues: SchemaValidationIssue[]) {
    const detail = issues.slice(0, 5)
      .map(issue => `${issue.path} ${issue.message}`)
      .join('；');
    super(`Schema 校验失败：${schemaId}${detail ? `（${detail}）` : ''}`);
    this.name = 'SchemaValidationError';
    this.schemaId = schemaId;
    this.issues = issues;
  }
}

const schemas = new Map<string, JsonSchema>();

export function registerSchema(schemaId: string, schema: JsonSchema): JsonSchema {
  if (!schemaId) throw new Error('缺少 schemaId');
  schemas.set(schemaId, schema);
  return schema;
}

export function getSchema(schemaId: string): JsonSchema | null {
  return schemaId ? schemas.get(schemaId) || null : null;
}

export function hasSchema(schemaId: string): boolean {
  return schemas.has(schemaId);
}

export function listSchemas(): string[] {
  return [...schemas.keys()];
}

/** 返回全部问题；不会因为第一个错误就停止，便于定位 Workflow 契约漂移。 */
export function validateSchema(
  value: unknown,
  schema: JsonSchema,
  path = '$'
): SchemaValidationIssue[] {
  const issues: SchemaValidationIssue[] = [];
  validateValue(value, schema, path, issues);
  return issues;
}

export function validateRegisteredSchema(
  schemaId: string,
  value: unknown
): SchemaValidationIssue[] {
  const schema = getSchema(schemaId);
  if (!schema) return [{ path: '$', message: `未注册 Schema：${schemaId}` }];
  return validateSchema(value, schema);
}

export function assertSchema(schemaId: string, value: unknown): void {
  const issues = validateRegisteredSchema(schemaId, value);
  if (issues.length) throw new SchemaValidationError(schemaId, issues);
}

function validateValue(
  value: unknown,
  schema: JsonSchema,
  path: string,
  issues: SchemaValidationIssue[]
): void {
  if (schema.anyOf?.length) {
    const matches = schema.anyOf.some(candidate => validateSchema(value, candidate, path).length === 0);
    if (!matches) issues.push({ path, message: '不符合 anyOf 中任一结构' });
    return;
  }
  if (schema.oneOf?.length) {
    const matches = schema.oneOf.filter(candidate => validateSchema(value, candidate, path).length === 0);
    if (matches.length !== 1) issues.push({ path, message: '不符合 oneOf 的唯一结构要求' });
    return;
  }

  if (schema.const !== undefined && !sameJsonValue(value, schema.const)) {
    issues.push({ path, message: `必须为 ${JSON.stringify(schema.const)}` });
  }
  if (schema.enum && !schema.enum.some(item => sameJsonValue(value, item))) {
    issues.push({ path, message: '不在允许值范围内' });
  }

  const types = Array.isArray(schema.type) ? schema.type : schema.type ? [schema.type] : [];
  if (types.length && !types.some(type => matchesType(value, type))) {
    issues.push({ path, message: `类型应为 ${types.join(' 或 ')}` });
    return;
  }

  if (isRecord(value)) validateObject(value, schema, path, issues);
  if (Array.isArray(value)) validateArray(value, schema, path, issues);
  if (typeof value === 'number' && Number.isFinite(value)) {
    if (schema.minimum !== undefined && value < schema.minimum) {
      issues.push({ path, message: `不能小于 ${schema.minimum}` });
    }
    if (schema.maximum !== undefined && value > schema.maximum) {
      issues.push({ path, message: `不能大于 ${schema.maximum}` });
    }
  }
  if (typeof value === 'string' && schema.format === 'uri' && !isUri(value)) {
    issues.push({ path, message: '必须是合法 URI' });
  }
}

function validateObject(
  value: Record<string, unknown>,
  schema: JsonSchema,
  path: string,
  issues: SchemaValidationIssue[]
): void {
  for (const key of schema.required || []) {
    if (!(key in value)) issues.push({ path, message: `缺少必填字段 ${key}` });
  }

  const properties = schema.properties || {};
  for (const [key, childSchema] of Object.entries(properties)) {
    if (key in value) validateValue(value[key], childSchema, `${path}.${key}`, issues);
  }

  if (schema.additionalProperties === false) {
    for (const key of Object.keys(value)) {
      if (!(key in properties)) issues.push({ path: `${path}.${key}`, message: '不允许的字段' });
    }
  } else if (isRecord(schema.additionalProperties)) {
    for (const [key, child] of Object.entries(value)) {
      if (!(key in properties)) validateValue(child, schema.additionalProperties, `${path}.${key}`, issues);
    }
  }
}

function validateArray(
  value: unknown[],
  schema: JsonSchema,
  path: string,
  issues: SchemaValidationIssue[]
): void {
  if (schema.minItems !== undefined && value.length < schema.minItems) {
    issues.push({ path, message: `至少需要 ${schema.minItems} 项` });
  }
  if (schema.maxItems !== undefined && value.length > schema.maxItems) {
    issues.push({ path, message: `最多允许 ${schema.maxItems} 项` });
  }
  if (schema.items) {
    value.forEach((item, index) => validateValue(item, schema.items as JsonSchema, `${path}[${index}]`, issues));
  }
}

function matchesType(value: unknown, type: string): boolean {
  if (type === 'null') return value === null;
  if (type === 'object') return isRecord(value);
  if (type === 'array') return Array.isArray(value);
  if (type === 'integer') return typeof value === 'number' && Number.isInteger(value);
  if (type === 'number') return typeof value === 'number' && Number.isFinite(value);
  if (type === 'string') return typeof value === 'string';
  if (type === 'boolean') return typeof value === 'boolean';
  return true;
}

function sameJsonValue(left: unknown, right: unknown): boolean {
  return Object.is(left, right) || JSON.stringify(left) === JSON.stringify(right);
}

function isUri(value: string): boolean {
  try {
    const parsed = new URL(value);
    return Boolean(parsed.protocol && parsed.host);
  } catch {
    return false;
  }
}

const builtInSchemas: Record<string, JsonSchema> = {
  'payload/contract-document-annotation-input.schema.json': contractDocumentAnnotationInput,
  'payload/contract-document-annotation-output.schema.json': contractDocumentAnnotationOutput,
  'payload/document-metadata-extraction-input.schema.json': documentMetadataInput,
  'payload/document-metadata-extraction-output.schema.json': documentMetadataOutput,
  'payload/document-parse-input.schema.json': documentParseInput,
  'payload/document-parse-output.schema.json': documentParseOutput,
  'payload/field-annotation-input.schema.json': fieldAnnotationInput,
  'payload/field-annotation-output.schema.json': fieldAnnotationOutput,
  'payload/field-extraction-output.schema.json': fieldExtractionOutput,
  'service/fastgpt-chat-input.schema.json': chatInput,
  'service/fastgpt-chat-output.schema.json': chatOutput,
  'service/fastgpt-document-metadata-input.schema.json': serviceDocumentMetadataInput,
  'service/fastgpt-document-metadata-output.schema.json': serviceDocumentMetadataOutput,
  'service/fastgpt-field-annotation-input.schema.json': serviceFieldAnnotationInput,
  'service/fastgpt-field-annotation-output.schema.json': serviceFieldAnnotationOutput,
  'service/fastgpt-file-upload-input.schema.json': fileUploadInput,
  'service/fastgpt-file-upload-output.schema.json': fileUploadOutput,
  'tool/field-normalization-input.schema.json': fieldNormalizationInput,
  'tool/field-normalization-output.schema.json': fieldNormalizationOutput
};

Object.entries(builtInSchemas).forEach(([schemaId, schema]) => {
  registerSchema(schemaId, schema);
});
