// Service Registry：统一注册和调用远程 / 本地服务。

export interface ServiceContext {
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

export async function executeService<T = unknown>(
  serviceKey: string,
  payload: unknown = {},
  context: ServiceContext = {}
): Promise<T> {
  const service = getService(serviceKey);
  if (!service) throw new Error(`未注册服务：${serviceKey}`);
  if (typeof service.execute !== 'function') throw new Error(`服务缺少 execute：${serviceKey}`);
  return await service.execute(payload, context) as T;
}

export function listServices(): RegisteredService[] {
  return [...services.values()];
}

export function hasService(serviceKey: string): boolean {
  return services.has(serviceKey);
}
