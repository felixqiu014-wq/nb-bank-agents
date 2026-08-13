import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  readFastGPTConfig: vi.fn(),
  resolveFastGPTConfig: vi.fn()
}));

vi.mock('./config-loader', () => ({
  readFastGPTConfig: mocks.readFastGPTConfig,
  resolveFastGPTConfig: mocks.resolveFastGPTConfig
}));

import { uploadChatFile } from './file-upload';
import { parseUploadedDocuments } from './document-parse.service';

const config = {
  baseUrl: 'https://fastgpt.test',
  apiKey: 'secret',
  appId: 'parse-app',
  path: '/chat'
};

const fixtureRoot = resolve(process.cwd(), 'tests/manual-fixtures/audit/融资申请支持材料');

describe('申请辅助审核真实 Word / PDF 测试材料链路', () => {
  afterEach(() => vi.unstubAllGlobals());

  it.each([
    ['01-融资申请报告.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'],
    ['02-年度融资预算审批文件.pdf', 'application/pdf']
  ])('真实 %s 文件经上传后进入文档解析 Section 流程', async (filename, mime) => {
    const bytes = readFileSync(resolve(fixtureRoot, filename));
    const file = new File([bytes], filename, { type: mime });
    expect(file.size).toBeGreaterThan(0);

    mocks.readFastGPTConfig.mockReturnValue({ ...config });
    mocks.resolveFastGPTConfig.mockReturnValue({ ...config, chatId: 'parse-test-chat' });
    const parseSection = {
      uploadId: 'upload-real-fixture',
      fileName: filename,
      markdown: '## 融资申请基本信息\n借款主体：测试公司。申请金额：1000万元。'
    };
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({
        code: 200,
        data: { url: 'https://upload.test/object', previewUrl: 'https://preview.test/object', key: 'real-fixture-key' }
      }), { status: 200 }))
      .mockResolvedValueOnce(new Response(null, { status: 200 }))
      .mockResolvedValueOnce(new Response(new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(new TextEncoder().encode('data: {"choices":[{"delta":{"content":"解析完成"}}]}\n\n'));
          controller.close();
        }
      }), { status: 200, headers: { 'Content-Type': 'text/event-stream' } }));
    vi.stubGlobal('fetch', fetchMock);

    const uploaded = await uploadChatFile(config, file);
    const result = await parseUploadedDocuments({
      uploadedFiles: [{ uploadId: 'upload-real-fixture', name: file.name, url: uploaded.url }],
      collectDetailSections: () => [parseSection]
    });

    expect(uploaded).toMatchObject({ type: 'file_url', name: filename, fileType: 'file' });
    expect(result.answer).toContain('解析完成');
    expect(result.sections).toEqual([parseSection]);
    expect(fetchMock).toHaveBeenCalledTimes(3);
    const calls = fetchMock.mock.calls as unknown as Array<[string, RequestInit]>;
    const parseBody = JSON.parse(String(calls[2]?.[1]?.body || '{}'));
    expect(parseBody.messages[0].content).toEqual(expect.arrayContaining([
      expect.objectContaining({ type: 'file_url', name: filename })
    ]));
  });
});
