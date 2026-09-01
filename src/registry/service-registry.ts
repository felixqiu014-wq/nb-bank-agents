// Service Registry：统一注册和调用远程 / 本地服务。

import {
  assertSchema,
  validateRegisteredSchema,
  type SchemaValidationIssue
} from './schema-registry';

export interface ServiceContext {
  /** 兼容旧服务的扩展回调字段；统一 AI Runner 可分别开启输入/输出校验。 */
  validateSchemas?: boolean;
  validateInputSchemas?: boolean;
  validateOutputSchemas?: boolean;
  [key: string]: unknown;
}

export interface ServiceDefinition {
  serviceKey?: string;
  provider?: string;
  protocol?: string;
  configKey?: string;
  inputSchemaId?: string;
  outputSchemaId?: string;
  promptTemplateId?: string;
  promptTemplateIds?: string[];
  execute?: (payload: unknown, context?: ServiceContext) => unknown | Promise<unknown>;
  [key: string]: unknown;
}

export interface RegisteredService extends ServiceDefinition {
  serviceKey: string;
}

const services = new Map<string, RegisteredService>();

export function registerService(
  serviceKey: string,
  definition: ServiceDefinition = {}
): RegisteredService {
  if (!serviceKey) throw new Error('缺少 serviceKey');
  const service: RegisteredService = { serviceKey, ...definition };
  services.set(serviceKey, service);
  return service;
}

export function getService(serviceKey: string): RegisteredService | null {
  return serviceKey ? services.get(serviceKey) || null : null;
}

/**
 * 统一执行服务。
 *
 * schema 校验开关默认全部关闭（兼容旧服务直调链路，不会因新 schema 登记而破坏既有调用）：
 * - validateSchemas：同时开启输入与输出校验；
 * - validateInputSchemas / validateOutputSchemas：单独开启某一侧；
 * 开启后校验失败会抛 SchemaValidationError（含 schemaId 与问题列表），不做静默降级。
 */
export async function executeService<T = unknown>(
  serviceKey: string,
  payload: unknown = {},
  context: ServiceContext = {}
): Promise<T> {
  const service = getService(serviceKey);
  if (!service) throw new Error(`未注册服务：${serviceKey}`);
  if (typeof service.execute !== 'function') throw new Error(`服务缺少 execute：${serviceKey}`);
  if ((context.validateSchemas || context.validateInputSchemas) && service.inputSchemaId) {
    assertSchema(service.inputSchemaId, payload);
  }
  const result = await service.execute(payload, context) as T;
  if ((context.validateSchemas || context.validateOutputSchemas) && service.outputSchemaId) {
    assertSchema(service.outputSchemaId, result);
  }
  return result;
}

export function validateServiceInput(
  serviceKey: string,
  payload: unknown
): SchemaValidationIssue[] {
  const service = getService(serviceKey);
  if (!service) return [{ path: '$', message: `未注册服务：${serviceKey}` }];
  return service.inputSchemaId
    ? validateRegisteredSchema(service.inputSchemaId, payload)
    : [];
}

export function validateServiceOutput(
  serviceKey: string,
  result: unknown
): SchemaValidationIssue[] {
  const service = getService(serviceKey);
  if (!service) return [{ path: '$', message: `未注册服务：${serviceKey}` }];
  return service.outputSchemaId
    ? validateRegisteredSchema(service.outputSchemaId, result)
    : [];
}

export function listServices(): RegisteredService[] {
  return [...services.values()];
}

export function hasService(serviceKey: string): boolean {
  return services.has(serviceKey);
}
