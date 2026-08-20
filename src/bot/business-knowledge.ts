// 业务知识：前端模拟「上传业务数据 → 分类识别 → Review 质量校验」。
// 不依赖任何后端接口：按文件名关键词识别数据分类，行数由文件大小确定性推算，
// 校验结论参照审核辅助页的「通过 / 存疑」结构并附制度依据。

import type { BotKnowledgeReview, KnowledgeCheckItem } from '../types/bot';

interface KnowledgeProfile {
  category: string;
  keywords: string[];
  fields: string[];
  checks: KnowledgeCheckItem[];
}

/* 数据分类画像：关键词命中首个分类，全部未命中走通用画像。 */
const KNOWLEDGE_PROFILES: KnowledgeProfile[] = [
  {
    category: '资金流水数据',
    keywords: ['流水', '资金', '现金流'],
    fields: ['交易日期', '账户', '摘要', '收入', '支出', '余额'],
    checks: [
      { status: 'pass', text: '借贷发生额与余额勾稽一致', ref: '勾稽关系校验' },
      { status: 'pass', text: '交易日期连续，无断档', ref: '数据完整性校验' },
      { status: 'warn', text: '检测到 3 笔大额整数收支，建议补充摘要说明', ref: '依据《资金管理办法》第十二条' }
    ]
  },
  {
    category: '融资台账数据',
    keywords: ['融资', '授信', '借款', '贷款'],
    fields: ['借款主体', '贷款银行', '授信额度', '执行利率', '起息日', '到期日', '借款余额'],
    checks: [
      { status: 'pass', text: '执行利率均在 LPR 浮动区间内', ref: '依据《融资管理制度》第二十条' },
      { status: 'pass', text: '借款主体与授信主体一致', ref: '主体一致性校验' },
      { status: 'warn', text: '2 笔借款将于 30 日内到期，建议提前安排续作', ref: '到期分布校验' }
    ]
  },
  {
    category: '预算执行数据',
    keywords: ['预算'],
    fields: ['部门', '预算科目', '年度预算', '累计执行', '执行率'],
    checks: [
      { status: 'pass', text: '预算科目与制度科目映射完整', ref: '依据《预算管理制度》第七条' },
      { status: 'pass', text: '调整记录均附审议纪要', ref: '依据《预算管理制度》第十八条' },
      { status: 'warn', text: '3 个科目执行率超过 90%，需关注超支风险', ref: '执行率校验' }
    ]
  },
  {
    category: '费用报销数据',
    keywords: ['报销', '费用', '发票'],
    fields: ['报销单号', '报销人', '费用类型', '发票号码', '金额', '审批状态'],
    checks: [
      { status: 'pass', text: '发票号码格式合法，可正常查验', ref: '票据合规校验' },
      { status: 'pass', text: '单笔金额均在职级标准以内', ref: '标准限额校验' },
      { status: 'warn', text: '检测到 2 组连号发票，建议补充情况说明', ref: '依据《费用报销管理办法》第六条' }
    ]
  },
  {
    category: '银行账户数据',
    keywords: ['账户', '开户', '银行'],
    fields: ['账户名称', '开户银行', '账号', '币种', '账户性质', '余额'],
    checks: [
      { status: 'pass', text: '开户行均在合作银行白名单内', ref: '依据《合作银行白名单管理细则》第三条' },
      { status: 'warn', text: '1 个账户超过 180 天无交易，建议评估撤销', ref: '依据《银行账户管理办法》第九条' }
    ]
  },
  {
    category: '通用业务数据',
    keywords: [],
    fields: ['编号', '名称', '类型', '金额', '日期', '状态'],
    checks: [
      { status: 'pass', text: '关键字段无缺失', ref: '数据完整性校验' },
      { status: 'pass', text: '数据格式统一，可正常解析', ref: '格式校验' },
      { status: 'warn', text: '建议补充数据期间与来源系统信息', ref: '元数据建议' }
    ]
  }
];

/** 生成业务数据 Review 结果（确定性：同一文件名与大小得到同一结果）。 */
export function buildKnowledgeReview(fileName: string, size: number): BotKnowledgeReview {
  const profile = KNOWLEDGE_PROFILES.find(item => item.keywords.some(kw => fileName.includes(kw)))
    || KNOWLEDGE_PROFILES[KNOWLEDGE_PROFILES.length - 1];
  return {
    category: profile.category,
    rows: 60 + (Number(size || 0) % 940),
    fields: [...profile.fields],
    period: recentPeriod(),
    checks: profile.checks.map(check => ({ ...check }))
  };
}

/** 数据期间：以当前月为终点的近 6 个月。 */
function recentPeriod(): string {
  const end = new Date();
  const start = new Date(end.getFullYear(), end.getMonth() - 5, 1);
  const fmt = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
  return `${fmt(start)} ~ ${fmt(end)}`;
}
