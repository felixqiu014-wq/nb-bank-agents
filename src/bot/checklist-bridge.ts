// 审核要点清单桥接：审核页读取配置页「规则知识库」中已人工确认的规则。
// 客户意见（材料审核智能体修改意见0811）：要点清单必须在知识库配置阶段人工确认，
// 后续所有审核严格按照此清单逐项执行。审核页（AuditView）由其他工作流接入本接口。

import { STORAGE_KEY } from './ai-config-data';
import { ruleGroupRank } from './rule-knowledge';

export interface ChecklistRule {
  article: string;
  text: string;
  group: string;
  /** 来源制度文档名，如《XX集团融资管理制度》。 */
  docName: string;
}

export interface ChecklistGroup {
  group: string;
  rules: ChecklistRule[];
}

/**
 * 读取某机器人已确认 + 已启用的规则，按审核要点大类有序分组。
 * 无配置 / 未确认时返回空数组，调用方应回退到内置场景模板。
 */
export function loadConfirmedChecklist(botKey = 'audit', storage: Storage | null = safeStorage()): ChecklistGroup[] {
  if (!storage) return [];
  try {
    const raw = storage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const config: unknown = JSON.parse(raw);
    if (!isRecord(config) || !isRecord(config.bots)) return [];
    const bot = config.bots[botKey];
    if (!isRecord(bot) || !Array.isArray(bot.ruleDocs)) return [];

    const groups = new Map<string, ChecklistRule[]>();
    bot.ruleDocs.forEach(doc => {
      if (!isRecord(doc) || doc.status !== 'done' || !Array.isArray(doc.rules)) return;
      const docName = String(doc.docName || doc.fileName || '');
      doc.rules.forEach(rule => {
        if (!isRecord(rule) || rule.enabled === false || rule.confirmed !== true) return;
        const group = typeof rule.group === 'string' && rule.group ? rule.group : '其他';
        const list = groups.get(group) || [];
        list.push({
          article: String(rule.article || ''),
          text: String(rule.text || ''),
          group,
          docName
        });
        groups.set(group, list);
      });
    });

    return [...groups.entries()]
      .sort((a, b) => ruleGroupRank(a[0]) - ruleGroupRank(b[0]))
      .map(([group, rules]) => ({ group, rules }));
  } catch {
    return [];
  }
}

function safeStorage(): Storage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
