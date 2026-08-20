// Prompt 管理：每个机器人的默认提示词库。
// 优先取 Prompt Template Registry 中已注册的业务模板（与 runtime 实际使用同源），
// 未注册模板的机器人补充意图 / 问答类默认提示词。

import { listPromptTemplates } from '../registry/prompt-template-registry';
import type { BotConfig, BotPromptItem } from '../types/bot';

/** registry 模板 ID 前缀 → 机器人 key。 */
const REGISTRY_PREFIX: Record<string, string> = {
  'upload-review': 'uploadReview.',
  forecast: 'forecast.',
  financing: 'financing.'
};

/** registry 之外的默认提示词（与机器人职责一致）。 */
const EXTRA_PROMPTS: Record<string, Array<{ title: string; content: string }>> = {
  home: [
    {
      title: '意图分流',
      content: '根据用户输入判断目标场景：资金预测 → 引导上传预测资料；融资管理 → 引导上传融资资料。无法判断时，请用户在两个场景中选择。'
    }
  ],
  analysis: [
    {
      title: '锚点追问',
      content: '用户会先点击图表锁定分析锚点，锚点上下文随问题一并提供。请围绕锚点数据作答，避免泛泛而谈；数据不足时明确说明缺口。'
    }
  ],
  audit: [
    {
      title: '审核问答',
      content: '基于制度规则库与材料清单回答：必交材料、校验规则、制度依据。回答须引用条款编号；规则库未覆盖时提示人工确认。'
    }
  ],
  reimburse: [
    {
      title: '复核问答',
      content: '解答复核结论、打回原因与费用标准。针对具体报销单时，先定位单据，再结合票据合规与标准限额给出依据。'
    }
  ]
};

/** 生成机器人默认提示词集合（id 确定性，便于「恢复默认」对齐）。 */
export function defaultPrompts(bot: BotConfig): BotPromptItem[] {
  const items: BotPromptItem[] = [];
  const prefix = REGISTRY_PREFIX[bot.id];
  if (prefix) {
    listPromptTemplates()
      .filter(tpl => tpl.promptTemplateId.startsWith(prefix) && tpl.template)
      .forEach(tpl => items.push({
        id: `pt-${bot.id}-${items.length + 1}`,
        title: tpl.label || tpl.promptTemplateId,
        content: tpl.template || '',
        enabled: true
      }));
  }
  (EXTRA_PROMPTS[bot.id] || []).forEach(item => items.push({
    id: `pt-${bot.id}-${items.length + 1}`,
    title: item.title,
    content: item.content,
    enabled: true
  }));
  return items;
}
