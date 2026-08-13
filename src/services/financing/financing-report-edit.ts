// 融资报告 AI 改写服务：只生成待采纳建议，不直接修改 Store。

import { loadFastGPTConfig } from '../fastgpt/config-loader';
import type { FinancingAiContext } from './financing-ai-context';

export interface FinancingReportEditPayload {
  instruction: string;
  report: string;
  context: FinancingAiContext;
}

/**
 * 调用 FastGPT 生成报告修改草案。
 *
 * AI 只能返回候选文本，页面必须经过“采纳修改”才会写入 reportDraft / revision。
 */
export async function streamFinancingReportEdit(
  payload: FinancingReportEditPayload,
  onDelta?: (delta: string, accumulated: string) => void,
  signal?: AbortSignal
): Promise<string> {
  const config = loadFastGPTConfig('FASTGPT_CONFIG');
  if (!config.appId) throw new Error('融资报告 AI 工作流未配置（FASTGPT_CONFIG）');
  // 只有用户主动请求 AI 改写时才加载聊天客户端，普通融资看板不承担该依赖。
  const { chatWithFastGPT } = await import('../fastgpt/chat.service');
  if (!payload.instruction.trim()) throw new Error('报告修改指令不能为空');
  if (!payload.report.trim()) throw new Error('当前没有可修改的融资报告');

  const result = await chatWithFastGPT({
    config: {
      baseUrl: config.baseUrl || location.origin,
      apiKey: config.apiKey || 'proxy',
      appId: config.appId,
      path: config.path || '/api/fastgpt/chat/completions',
      stream: true,
      detail: true
    },
    text: JSON.stringify({
      action: 'edit_financing_report',
      instruction: payload.instruction,
      currentReport: payload.report,
      context: payload.context
    }, null, 2),
    stream: true,
    detail: true,
    signal,
    onText: onDelta
  });
  return result.answer;
}
