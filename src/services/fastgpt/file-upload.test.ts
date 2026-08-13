import { afterEach, describe, expect, it, vi } from 'vitest';
import { uploadChatFile } from './file-upload';

const config = {
  baseUrl: 'https://fastgpt.test',
  apiKey: 'secret',
  appId: 'chat-app',
  path: '/chat'
};

describe('FastGPT 文件上传 AI 能力', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('presign 后 PUT 文件，并返回可发送给工作流的 file_url', async () => {
    const file = new File(['融资台账'], '融资台账.csv', { type: 'text/csv' });
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({
        code: 200,
        data: {
          url: 'https://upload.test/object',
          previewUrl: 'https://preview.test/object',
          key: 'object-key'
        }
      }), { status: 200 }))
      .mockResolvedValueOnce(new Response(null, { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);

    await expect(uploadChatFile(config, file)).resolves.toEqual({
      type: 'file_url',
      name: '融资台账.csv',
      url: 'https://preview.test/object',
      fileType: 'file',
      key: 'object-key',
      size: file.size
    });

    expect(fetchMock).toHaveBeenNthCalledWith(1, 'https://fastgpt.test/api/core/chat/file/presignChatFilePostUrl', expect.objectContaining({
      method: 'POST',
      headers: expect.objectContaining({ Authorization: 'Bearer secret' })
    }));
    expect(fetchMock).toHaveBeenNthCalledWith(2, 'https://upload.test/object', expect.objectContaining({
      method: 'PUT',
      body: file,
      headers: { 'content-type': 'text/csv; charset=utf-8' }
    }));
  });

  it('presign 失败时不上传文件，并返回可诊断错误', async () => {
    const file = new File(['x'], 'bad.csv', { type: 'text/csv' });
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({
      code: 403,
      message: '无权限'
    }), { status: 403 }));
    vi.stubGlobal('fetch', fetchMock);

    await expect(uploadChatFile(config, file)).rejects.toThrow('获取文件上传地址失败：无权限');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
