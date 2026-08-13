// 文件上传 Service：注册 FastGPT 聊天文件上传能力，保留底层上传实现。

import { registerService } from '../../registry/service-registry';
import { resolveFastGPTConfig } from './config-loader';
import { presignChatFile, uploadChatFile, uploadToSignedUrl } from './file-upload';
import type {
  FastGPTConfig,
  FastGPTPresignOptions,
  FastGPTFilePartWithSize
} from '../../types/fastgpt';

export const FASTGPT_FILE_UPLOAD_SERVICE = 'fastgpt.fileUpload';

export interface FastGPTFileUploadOptions {
  configKey?: string;
  config?: Partial<FastGPTConfig>;
  file: File;
  options?: FastGPTPresignOptions;
}

export async function uploadFastGPTFile(
  options: FastGPTFileUploadOptions
): Promise<FastGPTFilePartWithSize> {
  if (!(options.file instanceof File)) throw new Error('上传服务缺少 File 对象');
  const config = resolveFastGPTConfig(options.configKey || 'FASTGPT_CONFIG', options.config || {});
  return uploadChatFile(config, options.file, options.options || {});
}

registerService(FASTGPT_FILE_UPLOAD_SERVICE, {
  provider: 'fastgpt',
  protocol: 'presign+put',
  configKey: 'FASTGPT_CONFIG',
  inputSchemaId: 'service/fastgpt-file-upload-input.schema.json',
  outputSchemaId: 'service/fastgpt-file-upload-output.schema.json',
  execute: (payload: unknown) => {
    if (!isRecord(payload) || !(payload.file instanceof File)) {
      throw new Error('上传服务缺少 File 对象');
    }
    return uploadFastGPTFile({
      configKey: typeof payload.configKey === 'string' ? payload.configKey : undefined,
      config: isRecord(payload.config) ? payload.config as Partial<FastGPTConfig> : undefined,
      file: payload.file,
      options: isRecord(payload.options) ? payload.options as FastGPTPresignOptions : undefined
    });
  }
});

export { presignChatFile, uploadToSignedUrl, uploadChatFile };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
