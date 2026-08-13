// Prompt Template Registry：集中管理 promptTemplateId -> 提示词文本。

export interface PromptTemplateDefinition {
  promptTemplateId?: string;
  template?: string;
  label?: string;
  [key: string]: unknown;
}

export interface RegisteredPromptTemplate extends PromptTemplateDefinition {
  promptTemplateId: string;
}

const templates = new Map<string, RegisteredPromptTemplate>();

export function registerPromptTemplate(
  promptTemplateId: string,
  definition: PromptTemplateDefinition = {}
): RegisteredPromptTemplate {
  if (!promptTemplateId) throw new Error('缺少 promptTemplateId');
  const template: RegisteredPromptTemplate = { promptTemplateId, ...definition };
  templates.set(promptTemplateId, template);
  return template;
}

export function getPromptTemplate(promptTemplateId: string): RegisteredPromptTemplate | null {
  return promptTemplateId ? templates.get(promptTemplateId) || null : null;
}

export function resolvePromptTemplate(promptTemplateId: string, fallback = ''): string {
  return getPromptTemplate(promptTemplateId)?.template || fallback || '';
}

export function renderPromptTemplate(
  promptTemplateId: string,
  variables: Record<string, unknown> = {},
  fallback = ''
): string {
  const template = resolvePromptTemplate(promptTemplateId, fallback);
  return template.replace(/\{\{\s*([\w.]+)\s*\}\}/g, (_match, path: string) => {
    const value = path.split('.').reduce<unknown>((current, key) => (
      isRecord(current) ? current[key] : undefined
    ), variables);
    return value == null ? '' : String(value);
  });
}

export function listPromptTemplates(): RegisteredPromptTemplate[] {
  return [...templates.values()];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

[
  ['uploadReview.documentParseMarkdown', '请并发解析上传文件，并直接返回转换后的 Markdown 原文。不要总结字段，不要二次抽取，不要输出 JSON。保留文档标题、段落、Markdown 表格和原始内容顺序。若文件名包含“---”，请完整保留该文件名标题。', '上传审阅 · 文档解析 Markdown'],
  ['uploadReview.guideQuestion', [
    '你是表格字段归一助手。',
    '输入只包含 question、filename、sheetName、col 和 columns。',
    'columns 每项只含 columnIndex、tag、name、value。',
    '请根据表头和样例值回答用户问题；如果用户明确要求归一，请按列返回最终 tag。',
    '不要输出多余 JSON 解释，只保留自然语言答复或字段归一结果。',
    '',
    '{{payloadJson}}'
  ].join('\n'), '上传审阅 · 审阅问答'],
  ['uploadReview.fieldAnnotation', [
    '你是表格字段归一助手。',
    '输入只包含 filename、sheetName、action 和 columns。',
    '每个 column 只有 columnIndex、tag、name、value；tag 是当前候选值，可能为空。',
    '请只基于 name 和 value 判断最终 tag，不要依赖前端的 key/label 结构。',
    '忽略列直接返回 __ignore__；无法判断则 tag 置空并标记 requiresReview。',
    '输出必须是极简 JSON：{"templateType":"field_mapping_collection","columns":[{"columnIndex":0,"tag":"标签","confidence":0.8,"reason":"依据","requiresReview":false}]}。',
    '不要输出 key、label、allowedFields、tables，也不要输出解释性文字。',
    '',
    '{{payloadJson}}'
  ].join('\n'), '上传审阅 · 字段辅助标注'],
  ['forecast.explainLowestWatermark', '请解释当前现金流最低水位的主要风险来源。', '资金预测 · 解释最低水位'],
  ['financing.lprRiskConservative', '把利率风险提示写得更保守一些', '融资管理 · 利率风险更保守'],
  ['financing.removeCreditWarning', '删除额度预警提示', '融资管理 · 删除额度预警'],
  ['financing.addThreeMonthRepayment', '补充未来3个月还款计划说明', '融资管理 · 补充3个月还款'],
  ['financing.managerReviewAdvice', '补充主管确认建议', '融资管理 · 主管复核建议']
].forEach(([promptTemplateId, template, label]) => {
  registerPromptTemplate(promptTemplateId, { label, template });
});
