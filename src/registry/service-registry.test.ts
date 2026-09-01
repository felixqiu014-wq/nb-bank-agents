import { describe, expect, it, vi } from 'vitest';
import {
  executeService,
  getService,
  hasService,
  listServices,
  registerService,
  validateServiceInput,
  validateServiceOutput
} from './service-registry';
import { SchemaValidationError } from './schema-registry';

// 审阅契约：schema 校验开关默认关闭，避免破坏既有服务直调链路；
// 显式开启后输入/输出违反 schema 必须抛 SchemaValidationError，不静默降级。

const ECHO_SERVICE = 'test.echo';
const STRICT_SERVICE = 'test.strict';

const validAnnotationInput = {
  action: 'annotate_current_table',
  columns: [{ columnIndex: 0, tag: '', value: ['样例'] }]
};

const validAnnotationOutput = {
  templateType: 'field_mapping_collection',
  columns: [{ columnIndex: 0, tag: '金额' }]
};

describe('Service Registry', () => {
  it('注册、查询、枚举与存在性基础能力', () => {
    registerService(ECHO_SERVICE, {
      provider: 'test',
      protocol: 'echo',
      configKey: 'FASTGPT_CONFIG',
      execute: async (payload: unknown) => payload
    });

    expect(hasService(ECHO_SERVICE)).toBe(true);
    expect(getService(ECHO_SERVICE)).toMatchObject({
      serviceKey: ECHO_SERVICE,
      provider: 'test',
      protocol: 'echo'
    });
    expect(listServices().some(service => service.serviceKey === ECHO_SERVICE)).toBe(true);
    expect(hasService('missing.service')).toBe(false);
    expect(getService('missing.service')).toBeNull();
  });

  it('拒绝空 serviceKey', () => {
    expect(() => registerService('')).toThrow('缺少 serviceKey');
  });

  it('默认不开启 schema 校验：非法 payload 也不会破坏旧服务调用', async () => {
    const execute = vi.fn(async (payload: unknown) => ({ echoed: payload }));
    registerService(ECHO_SERVICE, {
      inputSchemaId: 'payload/field-annotation-input.schema.json',
      outputSchemaId: 'payload/field-annotation-output.schema.json',
      execute
    });

    // 未传校验开关 → 即使 payload 完全不符合 schema 也直接执行
    await expect(executeService(ECHO_SERVICE, { arbitrary: true })).resolves.toEqual({
      echoed: { arbitrary: true }
    });
    expect(execute).toHaveBeenCalledTimes(1);
    // context 原样透传给 execute
    expect(execute).toHaveBeenCalledWith({ arbitrary: true }, expect.any(Object));
  });

  it('validateSchemas 同时开启输入与输出校验，违规即抛 SchemaValidationError', async () => {
    const execute = vi.fn(async (_payload: unknown): Promise<unknown> => validAnnotationOutput);
    registerService(STRICT_SERVICE, {
      inputSchemaId: 'payload/field-annotation-input.schema.json',
      outputSchemaId: 'payload/field-annotation-output.schema.json',
      execute
    });

    // 输入缺必填字段 → 抛错且不调用 execute
    await expect(executeService(STRICT_SERVICE, {}, { validateSchemas: true }))
      .rejects.toThrow(SchemaValidationError);
    expect(execute).not.toHaveBeenCalled();

    // 输入合法 → 执行 → 输出违反 schema（tag 缺失等）→ 抛错
    execute.mockResolvedValueOnce({ templateType: 'wrong' });
    await expect(executeService(
      STRICT_SERVICE,
      validAnnotationInput,
      { validateSchemas: true }
    )).rejects.toThrow(SchemaValidationError);
  });

  it('validateInputSchemas / validateOutputSchemas 可单独开启', async () => {
    const execute = vi.fn(async (_payload: unknown): Promise<unknown> => validAnnotationOutput);
    // 注意：重新注册必须保留 schemaId，避免覆盖前序注册的声明。
    registerService(STRICT_SERVICE, {
      inputSchemaId: 'payload/field-annotation-input.schema.json',
      outputSchemaId: 'payload/field-annotation-output.schema.json',
      execute
    });

    // 只开输入校验：非法输入抛错
    await expect(executeService(STRICT_SERVICE, {}, { validateInputSchemas: true }))
      .rejects.toThrow(SchemaValidationError);

    // 只开输出校验：非法输入可执行，非法输出抛错
    execute.mockResolvedValueOnce({ bad: true });
    await expect(executeService(
      STRICT_SERVICE,
      validAnnotationInput,
      { validateOutputSchemas: true }
    )).rejects.toThrow(SchemaValidationError);
  });

  it('校验错误携带 schemaId 与问题列表，便于定位契约漂移', async () => {
    registerService(STRICT_SERVICE, {
      inputSchemaId: 'payload/field-annotation-input.schema.json',
      execute: async () => ({})
    });

    try {
      await executeService(STRICT_SERVICE, {}, { validateInputSchemas: true });
      expect.unreachable('应抛出 SchemaValidationError');
    } catch (error) {
      expect(error).toBeInstanceOf(SchemaValidationError);
      const validationError = error as SchemaValidationError;
      expect(validationError.schemaId).toBe('payload/field-annotation-input.schema.json');
      expect(validationError.issues.some(issue => issue.message.includes('action'))).toBe(true);
    }
  });

  it('validateServiceInput / validateServiceOutput 返回问题列表而非抛错', () => {
    registerService(STRICT_SERVICE, {
      inputSchemaId: 'payload/field-annotation-input.schema.json',
      outputSchemaId: 'payload/field-annotation-output.schema.json',
      execute: async () => ({})
    });

    const inputIssues = validateServiceInput(STRICT_SERVICE, {});
    expect(inputIssues.length).toBeGreaterThan(0);

    const outputIssues = validateServiceOutput(STRICT_SERVICE, {});
    expect(outputIssues.length).toBeGreaterThan(0);

    // 合法结构 → 无问题
    expect(validateServiceInput(STRICT_SERVICE, validAnnotationInput)).toEqual([]);
    expect(validateServiceOutput(STRICT_SERVICE, validAnnotationOutput)).toEqual([]);
  });

  it('未注册服务：execute 抛错、validate 返回问题列表', async () => {
    await expect(executeService('missing.service')).rejects.toThrow('未注册服务');
    expect(validateServiceInput('missing.service', {})).toEqual([
      { path: '$', message: '未注册服务：missing.service' }
    ]);
    expect(validateServiceOutput('missing.service', {})).toEqual([
      { path: '$', message: '未注册服务：missing.service' }
    ]);
  });

  it('已注册但缺少 execute 的服务抛出明确错误', async () => {
    registerService(ECHO_SERVICE, { provider: 'test' });
    await expect(executeService(ECHO_SERVICE, {})).rejects.toThrow('服务缺少 execute');
  });
});
