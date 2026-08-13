// FastGPT 服务边界类型。外部响应统一保留 unknown，解析后再进入业务类型。

export interface FastGPTConfig {
  baseUrl: string;
  apiKey: string;
  appId?: string;
  path: string;
  chatId?: string;
  stream?: boolean;
  detail?: boolean;
}

export interface FastGPTTextPart {
  type: 'text';
  text: string;
}

export interface FastGPTFilePart {
  type: 'file_url';
  name: string;
  url: string;
  fileType: 'file';
  key?: string;
  size?: number;
}

export type FastGPTContent = string | Array<FastGPTTextPart | FastGPTFilePart>;
export type FastGPTMessageRole = 'system' | 'user' | 'assistant';

export interface FastGPTMessage {
  role: FastGPTMessageRole;
  content: FastGPTContent;
}

export interface FastGPTChatOptions {
  configKey?: string;
  config?: Partial<FastGPTConfig>;
  content?: FastGPTContent;
  text?: string;
  files?: File[];
  messages?: FastGPTMessage[];
  variables?: Record<string, unknown>;
  chatId?: string;
  appId?: string;
  stream?: boolean;
  detail?: boolean;
  signal?: AbortSignal;
  onText?: (text: string, answer: string) => void;
  onEvent?: (event: FastGPTSseEvent) => void;
}

export interface FastGPTChatResult {
  answer: string;
  raw: unknown;
  events?: FastGPTStreamEvent[];
}

export interface FastGPTStreamDelta {
  content?: string;
  [key: string]: unknown;
}

export interface FastGPTStreamChoice {
  delta?: FastGPTStreamDelta;
  message?: { content?: string; [key: string]: unknown };
  [key: string]: unknown;
}

export interface FastGPTStreamEvent {
  choices?: FastGPTStreamChoice[];
  responseData?: unknown;
  [key: string]: unknown;
}

export interface FastGPTSseParseError {
  parseError: true;
  payload: string;
}

export type FastGPTSseEvent = FastGPTStreamEvent | FastGPTSseParseError;

export interface FastGPTFileSelectConfig {
  maxFiles?: number;
  canSelectFile?: boolean;
  customPdfParse?: boolean;
  canSelectImg?: boolean;
  canSelectVideo?: boolean;
  canSelectAudio?: boolean;
  canSelectCustomFileExtension?: boolean;
  customFileExtensionList?: string[];
}

export interface FastGPTPresignOptions {
  appId?: string;
  chatId?: string;
  fileSelectConfig?: FastGPTFileSelectConfig;
}

export interface FastGPTSignedUpload {
  url: string;
  previewUrl: string;
  key: string;
  headers?: Record<string, string>;
  [key: string]: unknown;
}

export interface FastGPTFilePartWithSize extends FastGPTFilePart {
  size: number;
}
