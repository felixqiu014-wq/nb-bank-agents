// 机器人配置与 Runtime 契约。业务动作通过 adapter 注入，服务层不依赖页面 DOM。

export type BotCapability =
  | 'fastgpt-chat'
  | 'file-upload'
  | 'quick-actions'
  | 'markdown-render'
  | 'field-annotation'
  | 'local-actions'
  | 'task-queue'
  | 'scenario-simulation'
  | 'report-edit'
  | string;

export interface BotQuickAction {
  id?: string;
  label: string;
  type: 'navigate' | 'prompt' | 'reply' | 'local' | string;
  enabled?: boolean;
  url?: string;
  reply?: string;
  action?: string;
  serviceKey?: string;
  promptTemplateId?: string;
  prompt?: string;
  params?: Record<string, unknown>;
  bindingServiceKey?: string;
  inputSchemaId?: string;
  outputSchemaId?: string;
}

export interface BotUiConfig {
  title: string;
  subtitle: string;
  avatar: string;
  placeholder?: string;
  welcome?: string;
  mode?: string;
  placement?: string;
  markdown?: boolean;
  upload?: boolean;
  taskQueue?: boolean;
  toolbar?: BotQuickAction[];
  maxFileSize?: number;
  suggestionLimit?: number;
}

export interface BotTransportConfig {
  type: 'fastgpt' | string;
  configKey?: string;
  appId?: string;
  model?: string;
  temperature?: number;
  maxTokens?: number;
  contextWindow?: number;
  historyTurns?: number;
  stream?: boolean;
  detail?: boolean;
  serviceKey?: string;
  bindingServiceKey?: string;
}

export interface BotIntentHelpers {
  reply: (text: string) => void;
  runtime: BotRuntimeLike;
}

export interface BotIntent {
  test?: (text: string) => unknown;
  describe?: (text: string, matched: unknown) => string;
  onConfirm?: (
    text: string,
    matched: unknown,
    helpers: BotIntentHelpers
  ) => void | Promise<void>;
}

export interface BotConfig {
  id: string;
  ui: BotUiConfig;
  transport: BotTransportConfig;
  capabilities: BotCapability[];
  suggestedQuestions?: string[];
  quickActions?: BotQuickAction[];
  variables?: Record<string, unknown> | ((context: Record<string, unknown>) => Record<string, unknown>);
  intents?: BotIntent[];
}

/** 从制度文档解析出的单条规则。 */
export interface BotRuleItem {
  id: string;
  article: string;
  text: string;
  group: string;
  enabled: boolean;
  confirmed?: boolean;
}

/** 可由平台管理员维护的提示词条目。 */
export interface BotPromptItem {
  id: string;
  title: string;
  content: string;
  enabled: boolean;
}

/** 字段映射条目：源表列名到归一目标字段。 */
export interface BotMappingItem {
  id: string;
  sheet: string;
  source: string;
  target: string;
  enabled: boolean;
}

export type KnowledgeCheckStatus = 'pass' | 'warn' | 'fail';

export interface KnowledgeCheckItem {
  status: KnowledgeCheckStatus;
  text: string;
  ref: string;
}

export interface BotKnowledgeReview {
  category: string;
  rows: number;
  fields: string[];
  period: string;
  checks: KnowledgeCheckItem[];
}

export interface BotKnowledgeDoc {
  id: string;
  fileName: string;
  size: number;
  uploadedAt: string;
  status: 'parsing' | 'done';
  review?: BotKnowledgeReview;
}

export interface BotRuleDocument {
  id: string;
  fileName: string;
  docName: string;
  size: number;
  uploadedAt: string;
  status: 'parsing' | 'done';
  rules: BotRuleItem[];
}

export interface BotMappingDoc {
  id: string;
  fileName: string;
  size: number;
  uploadedAt: string;
  status: 'parsing' | 'done';
  mappings: BotMappingItem[];
}

export interface BotBasicProfile {
  detail: string;
}

export interface SavedBotConfig {
  id: string;
  avatar: string;
  name: string;
  subtitle: string;
  greetings: string[];
  welcome: string;
  basicProfile: BotBasicProfile;
  abilities: Record<string, boolean>;
  ui: {
    placeholder: string;
    mode: string;
    placement: string;
    markdown: boolean;
    upload: boolean;
    taskQueue: boolean;
    maxFileSize: number;
    suggestionLimit: number;
  };
  prompt: {
    system: string;
    variable: string;
    userExample: string;
  };
  runtime: {
    provider: string;
    configKey: string;
    appId: string;
    model: string;
    temperature: number;
    maxTokens: number;
    contextWindow: number;
    historyTurns: number;
    stream: boolean;
    detail: boolean;
  };
  knowledgeBaseIds: string[];
  ruleDocs?: BotRuleDocument[];
  mappingTemplateId?: string;
  mappingCoverageUpdatedAt?: string;
  suggestedQuestions: string[];
  quickActions: BotQuickAction[];
}

export interface BotSendOptions {
  files?: File[];
  runtime: BotRuntimeLike;
}

export interface BotAdapterLike {
  send?: (text: string, options: BotSendOptions) => unknown | Promise<unknown>;
  actions?: Record<string, (
    params: Record<string, unknown>,
    runtime: BotRuntimeLike
  ) => unknown | Promise<unknown>>;
  getContext?: () => Record<string, unknown>;
}

export interface BotConfirmationOptions {
  description: string;
  confirmLabel?: string;
  cancelLabel?: string;
  onConfirm: () => void | Promise<void>;
  onCancel?: () => void;
}

export interface BotRuntimeLike {
  root: HTMLElement;
  config: BotConfig;
  adapter: BotAdapterLike;
  messages: HTMLElement | null;
  appendMessage(text: string, type?: 'bot' | 'user'): HTMLDivElement;
  requestConfirmation(options: BotConfirmationOptions): HTMLDivElement | null;
  buildVariables(files: File[]): Record<string, unknown>;
  send(text: string, options?: { files?: File[] }): unknown | Promise<unknown>;
  open(): void;
  close(): void;
  destroy(): void;
}
