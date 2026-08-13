// FastGPT 文件上传服务：presign + PUT + file_url 消息片段。

import { contentTypeOf } from '../../utils/file';
import type {
  FastGPTConfig,
  FastGPTFilePartWithSize,
  FastGPTFileSelectConfig,
  FastGPTPresignOptions,
  FastGPTSignedUpload
} from '../../types/fastgpt';

const DEFAULT_FILE_SELECT_CONFIG: Required<FastGPTFileSelectConfig> = {
  maxFiles: 10,
  canSelectFile: true,
  customPdfParse: true,
  canSelectImg: true,
  canSelectVideo: false,
  canSelectAudio: false,
  canSelectCustomFileExtension: true,
  customFileExtensionList: [
    '.pdf', '.doc', '.docx', '.xls', '.xlsx', '.ppt', '.pptx',
    '.txt', '.md', '.html', '.csv', '.jpg', '.jpeg', '.png', '.gif', '.webp'
  ]
};

export async function presignChatFile(
  config: FastGPTConfig,
  file: File,
  options: FastGPTPresignOptions = {}
): Promise<FastGPTSignedUpload> {
  const baseUrl = String(config.baseUrl || '').replace(/\/$/, '');
  const response = await fetch(`${baseUrl}/api/core/chat/file/presignChatFilePostUrl`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${config.apiKey}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      filename: file.name,
      appId: options.appId || config.appId,
      chatId: options.chatId || config.chatId,
      fileSelectConfig: {
        ...DEFAULT_FILE_SELECT_CONFIG,
        ...(options.fileSelectConfig || {})
      }
    })
  });

  const raw: unknown = await response.json().catch(() => null);
  const data = normalizePresignResponse(raw);
  if (!response.ok || data.code !== 200 || !data.data?.url) {
    throw new Error(`获取文件上传地址失败：${data.message || response.status}`);
  }
  return data.data;
}

export async function uploadToSignedUrl(
  signed: FastGPTSignedUpload,
  file: File
): Promise<void> {
  const headers = { ...(signed.headers || {}) };
  if (!headers['content-type'] && !headers['Content-Type']) {
    headers['content-type'] = contentTypeOf(file);
  }

  const response = await fetch(signed.url, {
    method: 'PUT',
    headers,
    body: file
  });
  if (!response.ok) throw new Error(`文件上传失败：${response.status}`);
}

export async function uploadChatFile(
  config: FastGPTConfig,
  file: File,
  options: FastGPTPresignOptions = {}
): Promise<FastGPTFilePartWithSize> {
  const signed = await presignChatFile(config, file, options);
  await uploadToSignedUrl(signed, file);
  return {
    type: 'file_url',
    name: file.name,
    url: signed.previewUrl,
    fileType: 'file',
    key: signed.key,
    size: file.size
  };
}

interface PresignResponse {
  code: number;
  message: string;
  data: FastGPTSignedUpload | null;
}

function normalizePresignResponse(value: unknown): PresignResponse {
  if (!isRecord(value)) return { code: 0, message: '', data: null };
  const data = isRecord(value.data) ? value.data : null;
  return {
    code: typeof value.code === 'number' ? value.code : 0,
    message: typeof value.message === 'string' ? value.message : '',
    data: data && typeof data.url === 'string'
      ? {
          ...data,
          url: data.url,
          previewUrl: typeof data.previewUrl === 'string' ? data.previewUrl : data.url,
          key: typeof data.key === 'string' ? data.key : '',
          headers: normalizeHeaders(data.headers)
        }
      : null
  };
}

function normalizeHeaders(value: unknown): Record<string, string> | undefined {
  if (!isRecord(value)) return undefined;
  return Object.fromEntries(
    Object.entries(value).filter((entry): entry is [string, string] => typeof entry[1] === 'string')
  );
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
