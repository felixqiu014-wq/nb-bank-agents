import type { FastGPTConfig } from '../types/fastgpt';

export const FASTGPT_CONFIG_KEYS = {
  chat: 'FASTGPT_CONFIG',
  unifiedAgent: 'FASTGPT_UNIFIED_AGENT_CONFIG',
  documentParse: 'FASTGPT_DOCUMENT_PARSE_CONFIG',
  documentMetadata: 'FASTGPT_DOCUMENT_METADATA_CONFIG',
  fieldAnnotation: 'FASTGPT_AI_ANNOTATION_CONFIG',
  auditReview: 'FASTGPT_AUDIT_REVIEW_CONFIG'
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
  FASTGPT_AUDIT_REVIEW_CONFIG: {
    ...proxyConfig,
    appId: '6a71895979d0eaf9ea6c1e69',
    stream: true,
    detail: true
  }
};
