// 规则知识库：前端模拟「上传制度文档 → 解析生成规则」。
// 不依赖任何后端接口：文本文档（txt/md）做真实的条款提取，
// PDF/Word 等二进制文档按文件名关键词匹配内置规则语料库。

import type { BotRuleItem } from '../types/bot';

export interface ParsedRuleDocument {
  docName: string;
  rules: Array<Pick<BotRuleItem, 'article' | 'text' | 'group'>>;
}

/** 审核要点大类展示顺序（客户意见：完整性 → 合规性 → 合理性等大类依次排列）。 */
export const RULE_GROUP_ORDER = ['材料完整性', '合规性', '流程程序', '财务指标', '标准限额'] as const;

/** 分组排名：预定义大类按序，未知大类排最后。 */
export function ruleGroupRank(group: string): number {
  const index = RULE_GROUP_ORDER.indexOf(group as (typeof RULE_GROUP_ORDER)[number]);
  return index < 0 ? RULE_GROUP_ORDER.length : index;
}

interface RuleCorpus {
  docName: string;
  keywords: string[];
  rules: Array<Pick<BotRuleItem, 'article' | 'text' | 'group'>>;
}

/* 规则语料库：与审核页制度原文保持一致（见 services/audit/audit-data.ts）。 */
const RULE_CORPUS: RuleCorpus[] = [
  {
    docName: '《XX集团融资管理制度》',
    keywords: ['融资', '授信', '贷款'],
    rules: [
      { article: '第八条', text: '融资申请须提交融资申请报告、年度融资预算审批文件、内部决策文件及财务状况说明与偿债能力分析。', group: '材料完整性' },
      { article: '第十一条', text: '融资须纳入年度融资预算。', group: '合规性' },
      { article: '第十三条', text: '融资事项须经党委前置研究及董事会决议等内部决策程序。', group: '流程程序' },
      { article: '第二十条', text: '资产负债率不得超过 65% 警戒线。', group: '财务指标' },
      { article: '第二十一条', text: 'EBITDA 利息保障倍数不得低于 2 倍。', group: '财务指标' },
      { article: '第二十二条', text: '流动比率偏低时应补充还款计划与现金流匹配说明。', group: '财务指标' }
    ]
  },
  {
    docName: '《XX集团银行账户管理办法》',
    keywords: ['账户', '开户', '银行', '银企'],
    rules: [
      { article: '第五条', text: '开立银行账户须提交开立银行账户申请报告（正式文件）及经主管单位签章的开户申请表。', group: '材料完整性' },
      { article: '第九条', text: '遵循「非必要不开户」原则，已有同类账户的不得重复开立。', group: '合规性' },
      { article: '第十二条', text: '开户银行原则上须在集团合作银行白名单内；名单外银行须报集团总部审批。', group: '合规性' },
      { article: '第十四条', text: '账户变更、撤销须提交备案表及撤户备案报告及相关证明材料。', group: '材料完整性' },
      { article: '第十六条', text: '撤销账户前应清偿开户银行全部债务，账户余额为零、无未达账项；撤销顺序为先一般户后基本户。', group: '合规性' },
      { article: '第十八条', text: '拟开通银企直联的账户，开户银行应具备银企直联接入条件。', group: '合规性' }
    ]
  },
  {
    docName: '《XX集团预算管理制度》',
    keywords: ['预算', '调整'],
    rules: [
      { article: '第七条', text: '费用性预算须提交费用预算明细表、各项费用开支标准依据及三公经费单独列示说明。', group: '材料完整性' },
      { article: '第十条', text: '费用发生应有实质业务活动支撑。', group: '合规性' },
      { article: '第十八条', text: '预算调整须提交预算调整申请书、调整理由说明、调整前后预算指标对比及预算委员会审议记录。', group: '材料完整性' },
      { article: '第二十条', text: '单次调整幅度超过 30% 须报预算委员会专项审议。', group: '流程程序' },
      { article: '第二十二条', text: '调整后总预算应保持收支平衡。', group: '合规性' },
      { article: '附则', text: '培训费定额标准 550 元/人/天；三公经费须单独列示且不得超标准列支。', group: '标准限额' }
    ]
  },
  {
    docName: '《XX集团资本预算管理办法》',
    keywords: ['资本', '投资', '可研'],
    rules: [
      { article: '第六条', text: '资本性预算须提交资本预算支出计划建议、项目可行性研究报告、项目审批/核准/备案文件及经决策机构批准的资本预算执行计划。', group: '材料完整性' },
      { article: '第九条', text: '资金须用于资本预算批复方向，不得用于财务性投资。', group: '合规性' },
      { article: '第十四条', text: '预期投资回报率不得低于 6%，投资周期不得超过 5 年。', group: '财务指标' }
    ]
  },
  {
    docName: '《合作银行白名单管理细则》',
    keywords: ['白名单', '合作银行'],
    rules: [
      { article: '第三条', text: '合作银行实行白名单管理，名单外银行开展业务须报集团总部审批。', group: '合规性' },
      { article: '第五条', text: '白名单按年度评估更新，由资金管理部门牵头维护。', group: '流程程序' },
      { article: '第八条', text: '名单外银行临时合作须完成尽职调查并出具风险提示。', group: '合规性' }
    ]
  },
  {
    docName: '《XX集团费用报销管理办法》',
    keywords: ['报销', '差旅', '费用', '招待', '发票'],
    rules: [
      { article: '第六条', text: '报销须提供合法有效票据，连号发票须附情况说明。', group: '材料完整性' },
      { article: '第九条', text: '业务招待费实行总额控制，超标部分不予报销。', group: '标准限额' },
      { article: '第十二条', text: '差旅费按职级执行住宿与交通标准。', group: '标准限额' },
      { article: '第十五条', text: '报销单须经部门负责人与财务负责人双签审批。', group: '流程程序' }
    ]
  },
  {
    docName: '《公司管理制度（通用）》',
    keywords: [],
    rules: [
      { article: '第三条', text: '各项业务申请须提交完整申请材料，材料不全不予受理。', group: '材料完整性' },
      { article: '第七条', text: '业务办理须符合公司相关管理制度规定。', group: '合规性' },
      { article: '第十二条', text: '重大事项须履行内部决策程序后报批。', group: '流程程序' },
      { article: '第十五条', text: '涉及资金的事项须说明资金来源与用途。', group: '合规性' }
    ]
  }
];

/** 解析入口：优先真实提取文本条款，否则按文件名关键词匹配语料库。 */
export function parseRuleDocument(fileName: string, text?: string): ParsedRuleDocument {
  const fromText = text ? extractArticles(text) : null;
  if (fromText && fromText.rules.length) return fromText;
  const corpus = RULE_CORPUS.find(item => item.keywords.some(kw => fileName.includes(kw)))
    || RULE_CORPUS[RULE_CORPUS.length - 1];
  return { docName: titleFromFileName(fileName) || corpus.docName, rules: corpus.rules };
}

/** 制度名称：优先取文本中的《…》，其次从文件名推断。 */
export function titleFromFileName(fileName: string): string {
  const base = String(fileName || '').replace(/\.[^.]+$/, '').trim();
  if (!base) return '';
  return base.startsWith('《') ? base : `《${base}》`;
}

/** 文本文档条款提取：按「第X条」切分。 */
function extractArticles(text: string): ParsedRuleDocument | null {
  const lines = String(text).split(/\r?\n/).map(line => line.trim()).filter(Boolean);
  if (!lines.length) return null;
  const articleRe = /^(第[一二三四五六七八九十百千\d]+条)[　\s:：]?(.*)$/;
  const rules: Array<Pick<BotRuleItem, 'article' | 'text' | 'group'>> = [];
  for (const line of lines) {
    const match = line.match(articleRe);
    if (!match) continue;
    const body = match[2].replace(/[。；;]\s*$/, '').trim();
    if (!body) continue;
    rules.push({ article: match[1], text: `${body}。`, group: guessGroup(body) });
  }
  if (!rules.length) return null;
  const titleLine = lines.find(line => /《.+》/.test(line)) || lines[0];
  const titleMatch = titleLine.match(/《(.+?)》/);
  const docName = titleMatch ? `《${titleMatch[1]}》` : titleLine.replace(/（.*?）|\(.*?\)/g, '').slice(0, 30);
  return { docName, rules };
}

/** 按条款内容猜测规则分组。 */
export function guessGroup(text: string): string {
  if (/材料|提交|附件|清单|报告/.test(text)) return '材料完整性';
  if (/审批|决议|审议|报批|程序|备案/.test(text)) return '流程程序';
  if (/%|％|元|倍|率|额度|标准|不得超/.test(text)) return '标准限额';
  return '合规性';
}
