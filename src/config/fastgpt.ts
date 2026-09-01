import type { FastGPTConfig } from '../types/fastgpt';

export const FASTGPT_CONFIG_KEYS = {
  chat: 'FASTGPT_CONFIG',
  unifiedAgent: 'FASTGPT_UNIFIED_AGENT_CONFIG',
  documentParse: 'FASTGPT_DOCUMENT_PARSE_CONFIG',
  documentMetadata: 'FASTGPT_DOCUMENT_METADATA_CONFIG',
  fieldAnnotation: 'FASTGPT_AI_ANNOTATION_CONFIG',
  auditReview: 'FASTGPT_AUDIT_REVIEW_CONFIG',
  // basic 通用问答 App（真实接入候选）：与 FASTGPT_CONFIG 的既有 App 严格分离，
  // 只承担纯文本问答，不映射任何结构化业务结论。
  basicQA: 'FASTGPT_BASIC_QA_CONFIG'
} as const;

export type FastGPTConfigKey = typeof FASTGPT_CONFIG_KEYS[keyof typeof FASTGPT_CONFIG_KEYS];

const proxyBaseUrl = typeof window === 'undefined' ? '' : window.location.origin;
const proxyConfig = {
  baseUrl: proxyBaseUrl,
  apiKey: 'proxy',
  path: '/api/fastgpt/chat/completions'
} satisfies Partial<FastGPTConfig>;

/** 应用内置的 FastGPT 工作流配置；密钥仅由服务端代理环境变量持有。 */
export const defaultFastGPTConfigs: Record<FastGPTConfigKey, Partial<FastGPTConfig>> = {
  FASTGPT_CONFIG: {
    ...proxyConfig,
    appId: '6a4f4746aebdf656a81e7e4a'
  },
  FASTGPT_UNIFIED_AGENT_CONFIG: {
    ...proxyConfig,
    appId: '6a789d39f05a37532ede5d95',
    stream: false,
    detail: true
  },
  FASTGPT_DOCUMENT_PARSE_CONFIG: {
    ...proxyConfig,
    appId: '6a505d3f3e30ab52bf66085a'
  },
  FASTGPT_DOCUMENT_METADATA_CONFIG: {
    ...proxyConfig,
    appId: '6a703a672cd48dc6df8d3374',
    stream: true,
    detail: true
  },
  FASTGPT_AI_ANNOTATION_CONFIG: {
    ...proxyConfig,
    appId: '6a703a672cd48dc6df8d3374'
  },
  // 发票报销普通提示词审阅：使用“ai审阅”，不再复用“AI辅助合同审核”。
  FASTGPT_AUDIT_REVIEW_CONFIG: {
    ...proxyConfig,
    appId: '6a8b15de75358b65b86d3f7e',
    stream: true,
    detail: false
  },
  // basic 通用问答：App 6a8b15de75358b65b86d3f7e（探测结论：单一通用对话 Agent，
  // 无场景路由、无稳定结构化契约）。默认非流式以保留 stream/non-stream 选择权，
  // 调用方可通过 overrides/payload 显式切换为流式。
  FASTGPT_BASIC_QA_CONFIG: {
    ...proxyConfig,
    appId: '6a8b15de75358b65b86d3f7e',
    stream: false,
    detail: false
  }
};
