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
  DOCUMENT_METADATA_SERVICE,
  extractDocumentMetadata
} from './document-metadata.service';
import { executeService, validateServiceInput } from '../../registry/service-registry';
import { SchemaValidationError } from '../../registry/schema-registry';

describe('FastGPT 文档审阅 AI 能力', () => {
  afterEach(() => vi.unstubAllGlobals());

  beforeEach(() => {
    vi.clearAllMocks();
    mocks.readFastGPTConfig.mockImplementation((key: string) => key === 'FASTGPT_DOCUMENT_METADATA_CONFIG'
      ? { baseUrl: 'https://fastgpt.test', apiKey: 'secret', appId: 'metadata-app', path: '/chat' }
      : null);
    mocks.resolveFastGPTConfig.mockReturnValue({
      baseUrl: 'https://fastgpt.test',
      apiKey: 'secret',
      appId: 'metadata-app',
      path: '/chat'
    });
  });

  it('提交文档 Section 并提取结构化审核元数据', async () => {
    const collection = {
      templateType: 'document_metadata_collection',
      schemaVersion: '1.0',
      documentId: 'doc-1',
      results: [{
        sectionId: 'section-1',
        annotations: [{
          tag: '借款主体',
          values: ['甲公司'],
          confidence: 0.96,
          reason: '正文明确出现主体名称',
          requiresReview: false,
          evidence: '借款人：甲公司'
        }]
      }]
    };
    vi.stubGlobal('fetch', vi.fn(async () => new Response(new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode(
          `data: ${JSON.stringify({ responseData: collection })}\n\n`
          + 'data: [DONE]\n\n'
        ));
        controller.close();
      }
    }), { status: 200 })));

    const result = await extractDocumentMetadata({
      documentId: 'doc-1',
      filename: '申请材料.docx',
      target: 'audit',
      sections: [{ sectionId: 'section-1', headingPath: ['基本信息'], text: '借款人：甲公司' }]
    });

    expect(result).toMatchObject({
      templateType: 'document_metadata_collection',
      documentId: 'doc-1',
      results: [{ sectionId: 'section-1', annotations: [{ tag: '借款主体', values: ['甲公司'] }] }]
    });
    const fetchMock = globalThis.fetch as unknown as ReturnType<typeof vi.fn>;
    const calls = fetchMock.mock.calls as unknown as Array<[string, RequestInit]>;
    const body = JSON.parse(String(calls[0]?.[1]?.body || '{}'));
    expect(body.variables).toMatchObject({
      source: 'upload-review-document-metadata',
      documentId: 'doc-1',
      filename: '申请材料.docx',
      sectionCount: 1
    });
    const requestPayload = JSON.parse(String(body.messages[0].content));
    expect(requestPayload).toEqual({
      type: 'document_metadata',
      action: 'extract_document_metadata',
      documentId: 'doc-1',
      filename: '申请材料.docx',
      target: 'audit',
      sections: [{
        sectionId: 'section-1',
        titlePath: ['基本信息'],
        pageRange: [],
        text: '借款人：甲公司'
      }]
    });
    expect(body.messages[0].content).not.toContain('你是文稿元数据抽取助手');
  });

  it('合并多个 Section 的流式 JSON 结果，不丢失先返回的 Section', async () => {
    const first = {
      templateType: 'document_metadata_collection',
      results: [{ sectionId: 'section-1', annotations: [{ tag: '借款主体', values: ['甲公司'] }] }]
    };
    const second = {
      templateType: 'document_metadata_collection',
      results: [{ sectionId: 'section-2', annotations: [{ tag: '贷款银行', values: ['测试银行'] }] }]
    };
    vi.stubGlobal('fetch', vi.fn(async () => new Response(new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode(
          `data: ${JSON.stringify({ choices: [{ delta: { content: JSON.stringify(first) } }] })}\n\n`
          + `data: ${JSON.stringify({ choices: [{ delta: { content: JSON.stringify(second) } }] })}\n\n`
          + 'data: [DONE]\n\n'
        ));
        controller.close();
      }
    }), { status: 200 })));

    await expect(extractDocumentMetadata({
      documentId: 'doc-1',
      sections: [
        { sectionId: 'section-1', text: '借款主体：甲公司' },
        { sectionId: 'section-2', text: '贷款银行：测试银行' }
      ]
    })).resolves.toMatchObject({
      documentId: 'doc-1',
      results: [
        { sectionId: 'section-1', annotations: [{ tag: '借款主体', values: ['甲公司'] }] },
        { sectionId: 'section-2', annotations: [{ tag: '贷款银行', values: ['测试银行'] }] }
      ]
    });
  });

  it('没有 Section 时返回空结果，不调用远程 AI', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    await expect(extractDocumentMetadata({ documentId: 'doc-empty', sections: [] })).resolves.toEqual({
      templateType: 'document_metadata_collection',
      schemaVersion: '1.0',
      documentId: 'doc-empty',
      results: []
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('服务调用选项层与业务入参 Schema 契约', () => {
  afterEach(() => vi.unstubAllGlobals());

  beforeEach(() => {
    vi.clearAllMocks();
    mocks.readFastGPTConfig.mockImplementation((key: string) => key === 'FASTGPT_DOCUMENT_METADATA_CONFIG'
      ? { baseUrl: 'https://fastgpt.test', apiKey: 'secret', appId: 'metadata-app', path: '/chat' }
      : null);
    mocks.resolveFastGPTConfig.mockReturnValue({
      baseUrl: 'https://fastgpt.test',
      apiKey: 'secret',
      appId: 'metadata-app',
      path: '/chat'
    });
  });

  it('合法调用选项（含 signal/onText/onEvent 运行时字段）通过 inputSchemaId 校验，不被业务入参 schema 误伤', () => {
    const validOptions = {
      documentId: 'doc-1',
      filename: '申请材料.docx',
      target: 'audit',
      sections: [{ sectionId: 'section-1', headingPath: ['基本信息'], text: '借款人：甲公司' }],
      // 运行时字段：不属于 JSON Schema 可表达范围，属宽松边界
      signal: new AbortController().signal,
      onText: () => {},
      onEvent: () => {}
    };
    expect(validateServiceInput(DOCUMENT_METADATA_SERVICE, validOptions)).toEqual([]);
  });

  it('非法输入（sections 项缺 sectionId / 非对象 / null）返回校验问题', () => {
    expect(validateServiceInput(DOCUMENT_METADATA_SERVICE, { sections: [{}] })).not.toEqual([]);
    expect(validateServiceInput(DOCUMENT_METADATA_SERVICE, 'not-an-object')).not.toEqual([]);
    expect(validateServiceInput(DOCUMENT_METADATA_SERVICE, null)).not.toEqual([]);
  });

  it('executeService 开启输入校验：合法调用选项可执行，非法输入抛 SchemaValidationError', async () => {
    const fetchMock = vi.fn(async () => new Response(new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode(
          `data: ${JSON.stringify({ responseData: { templateType: 'document_metadata_collection', results: [] } })}\n\n`
          + 'data: [DONE]\n\n'
        ));
        controller.close();
      }
    }), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);

    await expect(executeService(DOCUMENT_METADATA_SERVICE, {
      documentId: 'doc-1',
      sections: [{ sectionId: 'section-1', text: '借款人：甲公司' }]
    }, { validateInputSchemas: true })).resolves.toMatchObject({
      templateType: 'document_metadata_collection',
      documentId: 'doc-1'
    });

    await expect(executeService(
      DOCUMENT_METADATA_SERVICE,
      { sections: [{}] },
      { validateInputSchemas: true }
    )).rejects.toThrow(SchemaValidationError);
  });

  it('API 成功但流结束未返回 document_metadata_collection 外壳时 fail-closed 抛错', async () => {
    // 只有 [DONE] 没有结构化外壳：不得把「无 schema」当成成功空结果返回。
    vi.stubGlobal('fetch', vi.fn(async () => new Response(new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode('data: [DONE]\n\n'));
        controller.close();
      }
    }), { status: 200 })));

    await expect(extractDocumentMetadata({
      documentId: 'doc-1',
      sections: [{ sectionId: 'section-1', text: '借款人：甲公司' }]
    })).rejects.toThrow('未返回 document_metadata_collection schema');
  });

  it('API 成功且外壳存在但 results 为空时仍返回合法空结果（不误判为失败）', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode(
          `data: ${JSON.stringify({ responseData: { templateType: 'document_metadata_collection', results: [] } })}\n\n`
          + 'data: [DONE]\n\n'
        ));
        controller.close();
      }
    }), { status: 200 })));

    await expect(extractDocumentMetadata({
      documentId: 'doc-empty',
      sections: [{ sectionId: 'section-1', text: '借款人：甲公司' }]
    })).resolves.toMatchObject({
      templateType: 'document_metadata_collection',
      documentId: 'doc-empty',
      results: []
    });
  });
});
