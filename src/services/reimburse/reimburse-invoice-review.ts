// 发票报销 AI 辅助审阅：使用普通提示词调用“ai审阅”应用，不再发送 Section 协议。

import { chatWithFastGPT } from '../fastgpt/chat.service';
import { loadFastGPTConfig } from '../fastgpt/config-loader';
import type { ReimburseClaim, ReimburseReview } from './reimburse-types';
import type { ReimburseReviewMaterial } from './reimburse-review-workbench';

function value(value: unknown): string {
  const text = String(value ?? '').trim();
  return text || '未提供';
}

function materialPrompt(material: ReimburseReviewMaterial, index: number): string {
  const metadata = (material.metadata || []).filter(field => String(field.value || field.normalizedValue || '').trim());
  return [
    `票据 ${index + 1}：${value(material.fileName)}`,
    `- 材料类型：${value(material.kind)}`,
    `- 关联状态：${value(material.linkStatus)}`,
    `- 材料 ID：${value(material.materialId)}`,
    ...metadata.map(field => {
      const evidence = field.evidence?.[0] && typeof field.evidence[0] === 'object'
        ? JSON.stringify(field.evidence[0])
        : '';
      return `- ${field.label || field.tag || field.key}：${value(field.value || field.normalizedValue)}${evidence ? `（证据：${evidence}）` : ''}`;
    })
  ].join('\n');
}

/** 构建用户可读、可抓包核对的普通发票审核提示词。 */
export function buildReimburseInvoiceReviewPrompt(
  claim: ReimburseClaim,
  materials: ReimburseReviewMaterial[],
  precheck: ReimburseReview
): string {
  // “通过”项可能仅代表本地未发现异常，不能当成已有制度证据注入模型。
  const rules = precheck.validations
    .filter(item => item.level !== 'pass')
    .map(item => `- [${item.level}] ${item.label}：${item.text}（规则引用：${item.ref}）`);
  return [
    '你是一个企业发票报销审核助手。请依据下方报销事实、票据 Metadata 和系统预审异常线索进行审查。',
    '',
    '审核要求：',
    '1. 只能使用下方事实、票据 Metadata 和预审异常线索，不得猜测缺失数据或虚构制度标准。',
    '2. 必须核对报销金额、发票价税合计、日期、购买方、销售方、费用类别、材料关联状态和缺失材料。',
    '3. 数据缺失或材料未关联时，结论必须是“待核验”，不得判定通过。',
    '4. 金额不一致时列出具体差额；每项判断引用对应字段或制度依据。',
    '5. 输出自然语言，依次包含：总体意见、事实核对、异常与风险、缺失信息、建议动作。',
    '',
    '以下是报销申请信息：',
    `- 报销单号：${value(claim.claimId)}`,
    `- 报销人：${value(claim.person)}`,
    `- 部门：${value(claim.dept)}`,
    `- 报销事由：${value(claim.item)}`,
    `- 费用类别：${value(claim.category)}`,
    `- 报销金额：${Number.isFinite(Number(claim.amount)) ? Number(claim.amount).toFixed(2) : '未提供'} 元`,
    `- 支付流水号：${value(claim.payment?.no)}`,
    `- 支付日期：${value(claim.payment?.date)}`,
    `- 收款方：${value(claim.payment?.payee)}`,
    `- 支付金额：${Number(claim.payment?.amount) > 0 ? Number(claim.payment.amount).toFixed(2) : '未提供'} 元`,
    '',
    '以下是已加载票据 Metadata：',
    ...(materials.length ? materials.map(materialPrompt) : ['未提供票据 Metadata。']),
    '',
    '以下是系统预审异常线索（未列出的通过项不得视为制度证据）：',
    ...(rules.length ? rules : ['- 当前没有可作为证据注入的异常线索。']),
    '',
    '请开始审查。'
  ].join('\n');
}

/** 使用 FASTGPT_AUDIT_REVIEW_CONFIG（当前绑定“ai审阅”）流式生成辅助意见。 */
export async function streamReimburseInvoiceReview(
  claim: ReimburseClaim,
  materials: ReimburseReviewMaterial[],
  precheck: ReimburseReview,
  onDelta?: (delta: string, accumulated: string) => void,
  signal?: AbortSignal
): Promise<string> {
  const config = loadFastGPTConfig('FASTGPT_AUDIT_REVIEW_CONFIG');
  if (!config.appId) throw new Error('发票报销 AI 审阅应用未配置');
  const prompt = buildReimburseInvoiceReviewPrompt(claim, materials, precheck);
  const result = await chatWithFastGPT({
    config: {
      baseUrl: config.baseUrl || location.origin,
      apiKey: config.apiKey || 'proxy',
      appId: config.appId,
      path: config.path || '/api/fastgpt/chat/completions',
      stream: true,
      detail: false
    },
    text: prompt,
    stream: true,
    detail: false,
    signal,
    onText: onDelta
  });
  return result.answer;
}
