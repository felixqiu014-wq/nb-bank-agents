// 申请辅助审核 · AI 审批工作流调用（基础设施层，领域层不依赖此文件）。

import { chatWithFastGPT } from '../fastgpt/chat.service';
import { loadFastGPTConfig } from '../fastgpt/config-loader';

/** AI 审批请求载荷。 */
export interface AuditReviewPayload {
  documentId: string;
  filename: string;
  target: string;
  sections: Array<{ sectionId: string; text: string }>;
}

/** 流式调用 AI 审批工作流，onDelta 接收增量文本。 */
export async function streamAuditReview(
  payload: AuditReviewPayload,
  onDelta?: (delta: string, accumulated: string) => void,
  signal?: AbortSignal
): Promise<string> {
  const cfg = loadFastGPTConfig('FASTGPT_AUDIT_REVIEW_CONFIG');
  if (!cfg.appId) throw new Error('AI 审批工作流未配置（FASTGPT_AUDIT_REVIEW_CONFIG）');
  const result = await chatWithFastGPT({
    config: {
      baseUrl: cfg.baseUrl || location.origin,
      apiKey: cfg.apiKey || 'proxy',
      appId: cfg.appId,
      path: cfg.path || '/api/fastgpt/chat/completions',
      stream: true,
      detail: true
    },
    text: JSON.stringify(payload),
    stream: true,
    detail: true,
    signal,
    onText: onDelta
  });
  return result.answer;
}
