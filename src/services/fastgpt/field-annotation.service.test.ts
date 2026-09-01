import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  readFastGPTConfig: vi.fn(),
  resolveFastGPTConfig: vi.fn()
}));

vi.mock('./config-loader', () => ({
  readFastGPTConfig: mocks.readFastGPTConfig,
  resolveFastGPTConfig: mocks.resolveFastGPTConfig
}));
import {
  FIELD_ANNOTATION_SERVICE,
  streamFieldAnnotation,
  streamImageFieldExtraction
} from './field-annotation.service';
import { executeService, validateServiceInput } from '../../registry/service-registry';
import { SchemaValidationError } from '../../registry/schema-registry';

describe('FastGPT 字段标注 AI 能力', () => {
  afterEach(() => vi.unstubAllGlobals());

  beforeEach(() => {
    vi.clearAllMocks();
    mocks.readFastGPTConfig.mockImplementation((key: string) => key === 'FASTGPT_AI_ANNOTATION_CONFIG'
      ? { baseUrl: 'https://fastgpt.test', apiKey: 'secret', appId: 'annotation-app', path: '/chat' }
      : null);
    mocks.resolveFastGPTConfig.mockReturnValue({
      baseUrl: 'https://fastgpt.test',
      apiKey: 'secret',
      appId: 'annotation-app',
      path: '/chat'
    });
  });

  it('提交字段载荷、解析流式 schema，并通知增量文本', async () => {
    const response = new Response(new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode(
          'data: {"choices":[{"delta":{"content":"正在分析"}}]}\n\n'
          + 'data: {"schema":{"fields":[{"key":"loanAmount","confidence":0.98}]}}\n\n'
          + 'data: [DONE]\n\n'
        ));
        controller.close();
      }
    }), { status: 200 });
    const fetchMock = vi.fn(async () => response);
    vi.stubGlobal('fetch', fetchMock);
    const signal = new AbortController().signal;
    const onText = vi.fn();
    const schema = await streamFieldAnnotation({
      payload: { filename: '贷款台账.xlsx', columns: ['融资金额'] },
      variables: { source: 'upload-review-ui', tableCount: 1 },
      signal,
      onText,
      findSchemaFromEvent: event => ('schema' in event ? event.schema : null)
    });

    expect(schema).toEqual({ fields: [{ key: 'loanAmount', confidence: 0.98 }] });
    expect(onText).toHaveBeenCalledWith('正在分析');
    expect(fetchMock).toHaveBeenCalledWith('https://fastgpt.test/chat', expect.objectContaining({
      method: 'POST',
      signal,
      headers: expect.objectContaining({ Authorization: 'Bearer secret' })
    }));
    const calls = fetchMock.mock.calls as unknown as Array<[string, RequestInit]>;
    const body = JSON.parse(String(calls[0]?.[1]?.body || '{}'));
    expect(body).toMatchObject({
      appId: 'annotation-app',
      stream: true,
      detail: true,
      variables: { source: 'upload-review-ui', tableCount: 1 }
    });
    expect(body.messages[0].content).toContain('贷款台账.xlsx');
  });

  it('默认解析器从 delta content 提取 field_mapping_collection，并派生 reviewFields（低置信不能绕过 Gate）', async () => {
    const shell = {
      schemaVersion: '1.1',
      templateType: 'field_mapping_collection',
      templateName: '字段映射模板集合',
      thresholds: { lowConfidenceThreshold: 0.7, reviewConfidenceThreshold: 0.9 },
      schemas: [{
        schemaVersion: '1.1',
        templateType: 'field_mapping_schema',
        schemaId: 'schema-1',
        target: { tableId: 'table-1', sheetName: '融资台账', tableIndex: 0 },
        columns: [
          { columnIndex: 0, sourceHeader: '业务单位', key: 'finEntity', label: '融资主体', confidence: 0.98, reason: '匹配', requiresReview: false },
          { columnIndex: 1, sourceHeader: '融资金额', key: 'loanAmount', label: '融资金额', confidence: 0.55, reason: '低置信', requiresReview: false }
        ],
        warnings: []
      }],
      reviewFields: [],
      lowConfidenceFields: [],
      emptyFields: [],
      generatedAt: '2026-08-01T00:00:00.000Z'
    };
    const deltaEvent = { choices: [{ delta: { content: JSON.stringify(shell) } }] };
    const fetchMock = vi.fn(async () => new Response(new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode(
          'data: {"choices":[{"delta":{"content":"开始分析"}}]}\n\n'
          + `data: ${JSON.stringify(deltaEvent)}\n\n`
          + 'data: [DONE]\n\n'
        ));
        controller.close();
      }
    }), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);

    // 不传 findSchemaFromEvent：走 service 默认解析器（事件字段 + delta content 双通道）。
    const schema = await streamFieldAnnotation({
      payload: { filename: '贷款台账.xlsx', columns: [{ columnIndex: 0, name: '业务单位', value: ['甲公司'] }] }
    }) as Record<string, unknown>;

    expect(schema).toMatchObject({
      templateType: 'field_mapping_collection',
      thresholds: { lowConfidenceThreshold: 0.7 }
    });
    // 低置信列（0.55 < 0.7）必须派生进 reviewFields，页面据此挂 Gate，不能绕过人工确认。
    const reviewFields = Array.isArray(schema.reviewFields) ? schema.reviewFields : [];
    expect(reviewFields).toHaveLength(1);
    expect(reviewFields[0]).toMatchObject({
      columnIndex: 1,
      confidence: 0.55,
      requiresReview: true,
      key: 'loanAmount'
    });
    // 高置信列不进入 reviewFields。
    expect(JSON.stringify(reviewFields)).not.toContain('finEntity');
  });

  it('Workflow 原有 reviewFields 保留，派生项不重复（同 columnIndex 以原有为准）', async () => {
    const shell = {
      templateType: 'field_mapping_collection',
      thresholds: { lowConfidenceThreshold: 0.7 },
      reviewFields: [{ columnIndex: 0, key: 'finEntity', reason: '人工标记', requiresReview: true }],
      schemas: [{
        columns: [
          { columnIndex: 0, key: 'finEntity', confidence: 0.3, requiresReview: true },
          { columnIndex: 1, key: 'loanAmount', confidence: 0.4 }
        ]
      }]
    };
    const deltaEvent = { choices: [{ delta: { content: JSON.stringify(shell) } }] };
    const fetchMock = vi.fn(async () => new Response(new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode(
          `data: ${JSON.stringify(deltaEvent)}\n\n`
          + 'data: [DONE]\n\n'
        ));
        controller.close();
      }
    }), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);

    const schema = await streamFieldAnnotation({
      payload: { filename: '贷款台账.xlsx', columns: [{ columnIndex: 0, name: '业务单位', value: ['甲公司'] }] }
    }) as Record<string, unknown>;
    const reviewFields = Array.isArray(schema.reviewFields) ? schema.reviewFields : [];
    expect(reviewFields).toHaveLength(2);
    // columnIndex 0：原有项优先（reason 不被派生覆盖）。
    expect(reviewFields.find(field => field.columnIndex === 0)).toMatchObject({ reason: '人工标记' });
    // columnIndex 1：派生项补齐。
    expect(reviewFields.find(field => field.columnIndex === 1)).toMatchObject({
      columnIndex: 1,
      requiresReview: true
    });
  });

  it('默认解析器累计 SSE 分片 delta：同一 field_mapping_collection 拆成 3 帧仍能提取并派生低置信 reviewFields', async () => {
    // 模拟真实流式：一个完整外壳被模型拆成多个 delta 分片，单个分片都不是合法 JSON。
    const chunk1 = '{"schemaVersion":"1.1","templateType":"field_mapping_coll';
    const chunk2 = 'ection","thresholds":{"lowConfidenceThreshold":0.7},"schemas":[{"columns":[{"columnIndex":0,';
    const chunk3 = '"key":"finEntity","confidence":0.98},{"columnIndex":1,"key":"loanAmount","confidence":0.55}]}]}';
    const fetchMock = vi.fn(async () => new Response(new ReadableStream<Uint8Array>({
      start(controller) {
        const encoder = new TextEncoder();
        [chunk1, chunk2, chunk3].forEach(chunk => {
          controller.enqueue(encoder.encode(`data: ${JSON.stringify({ choices: [{ delta: { content: chunk } }] })}\n\n`));
        });
        controller.enqueue(encoder.encode('data: [DONE]\n\n'));
        controller.close();
      }
    }), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);

    // 不传 findSchemaFromEvent：走默认累计解析器。
    const schema = await streamFieldAnnotation({
      payload: { filename: '贷款台账.xlsx', columns: [{ columnIndex: 0, name: '业务单位', value: ['甲公司'] }] }
    }) as Record<string, unknown>;

    expect(schema).toMatchObject({ templateType: 'field_mapping_collection' });
    const reviewFields = Array.isArray(schema.reviewFields) ? schema.reviewFields : [];
    // 分片拼接后提取到完整外壳，低置信列（0.55 < 0.7）派生进 reviewFields，不能绕过 Gate。
    expect(reviewFields).toHaveLength(1);
    expect(reviewFields[0]).toMatchObject({
      columnIndex: 1,
      key: 'loanAmount',
      confidence: 0.55,
      requiresReview: true
    });
  });

  it('调用方自定义 findSchemaFromEvent 返回外壳时不被默认解析器重复解析覆盖', async () => {
    // 自定义钩子从事件 customSchema 字段取外壳；delta 文本是无关内容（若默认解析器参与会提取到别的结构）。
    const customShell = {
      templateType: 'field_mapping_collection',
      thresholds: { lowConfidenceThreshold: 0.7 },
      schemas: [{
        columns: [
          { columnIndex: 0, key: 'customKey', confidence: 0.98 },
          { columnIndex: 1, key: 'customLow', confidence: 0.5 }
        ]
      }]
    };
    const customEvent = { customSchema: customShell, choices: [{ delta: { content: '无关的自然语言文本，不应被默认解析器当作 schema' } }] };
    const fetchMock = vi.fn(async () => new Response(new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode(
          `data: ${JSON.stringify(customEvent)}\n\n`
          + 'data: [DONE]\n\n'
        ));
        controller.close();
      }
    }), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);

    const schema = await streamFieldAnnotation({
      payload: { filename: '贷款台账.xlsx', columns: [{ columnIndex: 0, name: '业务单位', value: ['甲公司'] }] },
      findSchemaFromEvent: event => ('customSchema' in event ? event.customSchema : null)
    }) as Record<string, unknown>;

    // 结果来自自定义钩子返回的外壳（customKey），且低置信列经归一化派生进 reviewFields（Gate 仍生效）。
    expect(schema).toMatchObject({ templateType: 'field_mapping_collection' });
    const reviewFields = Array.isArray(schema.reviewFields) ? schema.reviewFields : [];
    expect(reviewFields).toHaveLength(1);
    expect(reviewFields[0]).toMatchObject({ columnIndex: 1, key: 'customLow', requiresReview: true });
  });

  it('识别到 field_mapping_collection 外壳但结构非法时抛 SchemaValidationError（契约漂移显式失败）', async () => {
    // columns 缺少必填的 columnIndex → 输出 Schema 校验失败，不得静默回退成成功业务结果。
    const badShell = { templateType: 'field_mapping_collection', columns: [{ tag: 'x' }] };
    const deltaEvent = { choices: [{ delta: { content: JSON.stringify(badShell) } }] };
    const fetchMock = vi.fn(async () => new Response(new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode(
          `data: ${JSON.stringify(deltaEvent)}\n\n`
          + 'data: [DONE]\n\n'
        ));
        controller.close();
      }
    }), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);

    await expect(streamFieldAnnotation({
      payload: { filename: '贷款台账.xlsx', columns: [] }
    })).rejects.toThrow(SchemaValidationError);
  });

  it('顶层 columns 为 keyed-by-index 对象时归一化为合法数组，低置信列仍派生进 reviewFields', async () => {
    // 真实 Workflow 可能把 columns 返回为对象形态（按 columnIndex 作 key），输出 Schema 要求 array。
    const shell = {
      templateType: 'field_mapping_collection',
      thresholds: { lowConfidenceThreshold: 0.7 },
      columns: {
        '0': { columnIndex: 0, sourceHeader: '业务单位', key: 'finEntity', confidence: 0.98 },
        '1': { columnIndex: 1, sourceHeader: '融资金额', key: 'loanAmount', confidence: 0.55 }
      },
      reviewFields: [],
      lowConfidenceFields: [],
      emptyFields: []
    };
    const deltaEvent = { choices: [{ delta: { content: JSON.stringify(shell) } }] };
    const fetchMock = vi.fn(async () => new Response(new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode(
          `data: ${JSON.stringify(deltaEvent)}\n\n`
          + 'data: [DONE]\n\n'
        ));
        controller.close();
      }
    }), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);

    const schema = await streamFieldAnnotation({
      payload: { filename: '贷款台账.xlsx', columns: [] }
    }) as Record<string, unknown>;

    // 顶层 columns 已归一化为合法数组，且保留原始列字段。
    const columns = Array.isArray(schema.columns) ? schema.columns : [];
    expect(columns).toHaveLength(2);
    expect(columns[0]).toMatchObject({ columnIndex: 0, key: 'finEntity', confidence: 0.98 });
    expect(columns[1]).toMatchObject({ columnIndex: 1, key: 'loanAmount', confidence: 0.55 });
    // 低置信列（0.55 < 0.7）仍必须派生进 reviewFields，不能绕过 Gate。
    const reviewFields = Array.isArray(schema.reviewFields) ? schema.reviewFields : [];
    expect(reviewFields).toHaveLength(1);
    expect(reviewFields[0]).toMatchObject({ columnIndex: 1, key: 'loanAmount', requiresReview: true });
    expect(JSON.stringify(reviewFields)).not.toContain('finEntity');
  });

  it('schemas[].columns 为 keyed-by-index 对象时归一化为合法数组，低置信列仍派生进 reviewFields', async () => {
    // 新 Workflow 的 schemas[0].columns 同样可能返回对象形态。
    const shell = {
      templateType: 'field_mapping_collection',
      thresholds: { lowConfidenceThreshold: 0.7 },
      schemas: [{
        schemaVersion: '1.1',
        schemaId: 'schema-1',
        target: { tableId: 'table-1', sheetName: '融资台账' },
        columns: {
          '0': { columnIndex: 0, sourceHeader: '业务单位', key: 'finEntity', confidence: 0.98 },
          '1': { columnIndex: 1, sourceHeader: '融资金额', key: 'loanAmount', confidence: 0.4 }
        }
      }],
      reviewFields: []
    };
    const deltaEvent = { choices: [{ delta: { content: JSON.stringify(shell) } }] };
    const fetchMock = vi.fn(async () => new Response(new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode(
          `data: ${JSON.stringify(deltaEvent)}\n\n`
          + 'data: [DONE]\n\n'
        ));
        controller.close();
      }
    }), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);

    const schema = await streamFieldAnnotation({
      payload: { filename: '贷款台账.xlsx', columns: [] }
    }) as Record<string, unknown>;

    // schemas[0].columns 已归一化为合法数组，保留原始列字段。
    const schemas = Array.isArray(schema.schemas) ? schema.schemas : [];
    const schemaColumns = Array.isArray(schemas[0]?.columns) ? schemas[0].columns : [];
    expect(schemaColumns).toHaveLength(2);
    expect(schemaColumns[0]).toMatchObject({ columnIndex: 0, key: 'finEntity', confidence: 0.98 });
    // 低置信列（0.4 < 0.7）仍派生进 reviewFields，Gate 不放宽。
    const reviewFields = Array.isArray(schema.reviewFields) ? schema.reviewFields : [];
    expect(reviewFields).toHaveLength(1);
    expect(reviewFields[0]).toMatchObject({ columnIndex: 1, key: 'loanAmount', requiresReview: true });
  });

  it('顶层 columns 为对象但列缺 columnIndex 时仍抛 SchemaValidationError（不静默当成功）', async () => {
    // 归一化只修对象 → 数组形态；列本身缺必填 columnIndex 仍属契约漂移，必须显式失败。
    const badShell = {
      templateType: 'field_mapping_collection',
      columns: { '0': { tag: 'x' }, '1': { tag: 'y' } }
    };
    const deltaEvent = { choices: [{ delta: { content: JSON.stringify(badShell) } }] };
    const fetchMock = vi.fn(async () => new Response(new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode(
          `data: ${JSON.stringify(deltaEvent)}\n\n`
          + 'data: [DONE]\n\n'
        ));
        controller.close();
      }
    }), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);

    await expect(streamFieldAnnotation({
      payload: { filename: '贷款台账.xlsx', columns: [] }
    })).rejects.toThrow(SchemaValidationError);
  });

  it('顶层 columns 为单个列对象时归一化为单元素数组，低置信列仍派生进 reviewFields', async () => {
    // 真实 Workflow 可能把唯一一列直接作为对象返回（非数组、非 keyed-by-index）。
    const shell = {
      templateType: 'field_mapping_collection',
      thresholds: { lowConfidenceThreshold: 0.7 },
      columns: { columnIndex: 0, sourceHeader: '融资金额', key: 'loanAmount', confidence: 0.55 },
      reviewFields: [],
      lowConfidenceFields: [],
      emptyFields: []
    };
    const deltaEvent = { choices: [{ delta: { content: JSON.stringify(shell) } }] };
    const fetchMock = vi.fn(async () => new Response(new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode(
          `data: ${JSON.stringify(deltaEvent)}\n\n`
          + 'data: [DONE]\n\n'
        ));
        controller.close();
      }
    }), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);

    const schema = await streamFieldAnnotation({
      payload: { filename: '贷款台账.xlsx', columns: [] }
    }) as Record<string, unknown>;

    // 单个列对象已包装为合法单元素数组，保留原始列字段。
    const columns = Array.isArray(schema.columns) ? schema.columns : [];
    expect(columns).toHaveLength(1);
    expect(columns[0]).toMatchObject({ columnIndex: 0, key: 'loanAmount', confidence: 0.55 });
    // 低置信列（0.55 < 0.7）仍派生进 reviewFields，Gate 不放宽。
    const reviewFields = Array.isArray(schema.reviewFields) ? schema.reviewFields : [];
    expect(reviewFields).toHaveLength(1);
    expect(reviewFields[0]).toMatchObject({ columnIndex: 0, key: 'loanAmount', requiresReview: true });
  });

  it('AI 返回无有效列来源的 field_mapping_collection 时抛 SchemaValidationError（空结果 fail-closed）', async () => {
    // 形态 A：完全缺失 columns/schemas；形态 B：columns 与 schemas[].columns 均为空数组。
    // 两者都必须显式失败，不得被归一化为空数组并误判为成功业务结果。
    const emptyShells = [
      { templateType: 'field_mapping_collection', thresholds: { lowConfidenceThreshold: 0.7 } },
      {
        templateType: 'field_mapping_collection',
        columns: [],
        schemas: [{ columns: [] }],
        reviewFields: []
      }
    ];
    for (const shell of emptyShells) {
      const deltaEvent = { choices: [{ delta: { content: JSON.stringify(shell) } }] };
      const fetchMock = vi.fn(async () => new Response(new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(new TextEncoder().encode(
            `data: ${JSON.stringify(deltaEvent)}\n\n`
            + 'data: [DONE]\n\n'
          ));
          controller.close();
        }
      }), { status: 200 }));
      vi.stubGlobal('fetch', fetchMock);

      await expect(streamFieldAnnotation({
        payload: { filename: '贷款台账.xlsx', columns: [] }
      })).rejects.toThrow(SchemaValidationError);
    }
  });

  it('双协议 field_annotation wrapper 从 payload.columns 归一为可消费 schema', async () => {
    const wrapper = {
      ok: true,
      parseMode: 'strict-json',
      payload: {
        '协议类型': 'field_annotation',
        'Section ID': '',
        annotations: [],
        '文件名': '报价样例---系统配置清单.csv',
        'Sheet 名': '系统配置清单 ',
        columns: [
          { columnIndex: 0, tag: 'line_number', name: '整机方案:', value: ['', '序号', '1'], reason: '表头包含序号' },
          { columnIndex: 1, tag: '', name: '字段2', value: ['目录', '系统标准件'], reason: '无法识别' },
          { columnIndex: 2, tag: 'item_name', name: '名称', value: ['', '名称', '轴流风机'], reason: '识别为名称' }
        ]
      },
      type: 'field_annotation',
      filename: '',
      sheetName: ''
    };
    const raw = JSON.stringify(wrapper);
    const fetchMock = vi.fn(async () => new Response(new ReadableStream<Uint8Array>({
      start(controller) {
        const split = Math.floor(raw.length / 3);
        [raw.slice(0, split), raw.slice(split, split * 2), raw.slice(split * 2)].forEach(chunk => {
          controller.enqueue(new TextEncoder().encode(`data: ${JSON.stringify({ choices: [{ delta: { content: chunk } }] })}\n\n`));
        });
        controller.enqueue(new TextEncoder().encode('data: [DONE]\n\n'));
        controller.close();
      }
    }), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);

    const schema = await streamFieldAnnotation({
      payload: { filename: '报价样例.xlsx', columns: [{ columnIndex: 0, name: '整机方案:', value: ['序号'] }] },
      // 模拟页面自定义 finder 每个分片都无法单独识别完整 JSON。
      findSchemaFromEvent: () => null
    }) as Record<string, unknown>;

    expect(schema).toMatchObject({
      templateType: 'field_mapping_collection',
      filename: '报价样例---系统配置清单.csv',
      sheetName: '系统配置清单 '
    });
    const schemaColumns = schema.columns as Array<Record<string, unknown>>;
    expect(schemaColumns).toHaveLength(3);
    expect(schemaColumns[0]).toMatchObject({ columnIndex: 0, tag: 'line_number' });
    expect(schemaColumns[2]).toMatchObject({ columnIndex: 2, tag: 'item_name' });
    expect(schema.reviewFields).toEqual(expect.arrayContaining([
      expect.objectContaining({ columnIndex: 1, requiresReview: true })
    ]));
  });

  it('未配置字段标注工作流时阻止请求并返回配置错误', async () => {
    mocks.resolveFastGPTConfig.mockReturnValue({ baseUrl: '', apiKey: '', appId: '', path: '/chat' });
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    await expect(streamFieldAnnotation({ prompt: '测试' })).rejects.toThrow(
      '字段标注服务未配置 baseUrl/apiKey/appId'
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('服务调用选项层与业务入参 Schema 契约', () => {
  afterEach(() => vi.unstubAllGlobals());

  beforeEach(() => {
    vi.clearAllMocks();
    mocks.readFastGPTConfig.mockImplementation((key: string) => key === 'FASTGPT_AI_ANNOTATION_CONFIG'
      ? { baseUrl: 'https://fastgpt.test', apiKey: 'secret', appId: 'annotation-app', path: '/chat' }
      : null);
    mocks.resolveFastGPTConfig.mockReturnValue({
      baseUrl: 'https://fastgpt.test',
      apiKey: 'secret',
      appId: 'annotation-app',
      path: '/chat'
    });
  });

  it('合法调用选项（含 signal/onText/onEvent 等运行时字段）通过 inputSchemaId 校验，不被业务入参 schema 误伤', () => {
    const validOptions = {
      prompt: '请归一字段',
      payload: { filename: '贷款台账.xlsx' },
      variables: { source: 'upload-review-ui', tableCount: 1 },
      chatId: 'chat-1',
      stream: true,
      detail: true,
      // 运行时字段：不属于 JSON Schema 可表达范围，属宽松边界
      signal: new AbortController().signal,
      onText: () => {},
      onEvent: () => {},
      findSchemaFromEvent: () => null,
      shouldSkipDelta: () => false
    };
    expect(validateServiceInput(FIELD_ANNOTATION_SERVICE, validOptions)).toEqual([]);
  });

  it('图片字段提取发送 file_url，并解析 field_extraction_collection', async () => {
    const raw = JSON.stringify({
      templateType: 'field_extraction_collection',
      schemaVersion: '1.0',
      source: { sourceKind: 'image', sourceId: 'img-1', fileName: '开户.png' },
      fields: [{ tag: '开户银行', values: ['某银行'], confidence: 0.96, requiresReview: false }]
    });
    const response = new Response(new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode(`data: ${JSON.stringify({ choices: [{ delta: { content: raw } }] })}\n\n`));
        controller.enqueue(new TextEncoder().encode('data: [DONE]\n\n'));
        controller.close();
      }
    }), { status: 200 });
    const fetchMock = vi.fn(async () => response);
    vi.stubGlobal('fetch', fetchMock);
    const result = await streamImageFieldExtraction({
      payload: { type: 'image_field_annotation', action: 'extract_image_fields', sourceKind: 'image', sourceId: 'img-1' },
      files: [{ type: 'file_url', name: '开户.png', url: 'https://files.test/img-1', fileType: 'file' }]
    }) as Record<string, unknown>;
    expect(result).toMatchObject({ templateType: 'field_extraction_collection' });
    expect((result.fields as Array<Record<string, unknown>>)[0]).toMatchObject({ tag: '开户银行' });
    const call = fetchMock.mock.calls[0] as unknown as [string, RequestInit] | undefined;
    const body = JSON.parse(String(call?.[1]?.body || '{}'));
    expect(body.messages[0].content).toEqual(expect.arrayContaining([
      expect.objectContaining({ type: 'file_url', name: '开户.png' })
    ]));
    const textPart = (body.messages[0].content as Array<{ type: string; text?: string }>)
      .find(part => part.type === 'text');
    const imagePayload = JSON.parse(textPart?.text || '{}') as Record<string, unknown>;
    expect(imagePayload).toMatchObject({
      type: 'image_field_annotation',
      action: 'extract_image_fields',
      sourceKind: 'image',
      sourceId: 'img-1',
      images: [{
        imageId: 'img-1-1',
        url: 'https://files.test/img-1',
        filename: '开户.png',
        pageIndex: 0,
        fields: []
      }]
    });
  });

  it('非法输入（非对象）返回校验问题', () => {
    expect(validateServiceInput(FIELD_ANNOTATION_SERVICE, 42)).not.toEqual([]);
    expect(validateServiceInput(FIELD_ANNOTATION_SERVICE, 'not-an-object')).not.toEqual([]);
  });

  it('executeService 开启输入校验：合法调用选项可执行，非法输入抛 SchemaValidationError', async () => {
    const fetchMock = vi.fn(async () => new Response(new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode('data: [DONE]\n\n'));
        controller.close();
      }
    }), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);

    await expect(executeService(FIELD_ANNOTATION_SERVICE, {
      prompt: '请归一字段',
      payload: { filename: '贷款台账.xlsx' }
    }, { validateInputSchemas: true })).resolves.toBeNull();

    await expect(executeService(FIELD_ANNOTATION_SERVICE, 42, { validateInputSchemas: true }))
      .rejects.toThrow(SchemaValidationError);
  });
});
