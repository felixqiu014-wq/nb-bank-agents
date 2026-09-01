// 申请辅助审核六场景数据（自 v2 基线迁移）。

export type AuditSceneKey = 'open' | 'change' | 'finance' | 'expense' | 'capital' | 'adjust';
export type AuditVerdictStatus = 'pass' | 'warn' | 'fail';
export type AuditVerdictItem = readonly [AuditVerdictStatus, string, string];

export interface AuditScenario {
  name: string;
  meta: { no: string; unit: string };
  ruleFile: string;
  ruleText: string;
  materials: Array<{ name: string; req: string; fmt: string }>;
  verdicts: Array<{
    title: string;
    tag: AuditVerdictStatus;
    tagText: string;
    items: AuditVerdictItem[];
  }>;
  action: { type: string; text: string };
  opinion: string;
}

export interface AuditConclusion {
  id: string;
  type: string;
  desc: string;
  /** 面向审批人的审核说明；与原文定位、制度依据分离。 */
  explanation?: string;
  status: AuditVerdictStatus;
  ref: string;
  quote: string;
  manual: boolean;
  remarkId?: string;
  ai?: boolean;
  /** A-05 触发的制度规则名（如《账户管理办法》第五条），点击可查看原文。 */
  ruleName?: string;
  /** A-05 规则原文片段（供查看原文弹层展示）。 */
  ruleRef?: string;
}

export const SCENARIOS: Record<AuditSceneKey, AuditScenario> = {
  open: {
    name: '银行账户开户',
    meta: { no: 'SQ-2026-0812', unit: '水务一公司' },
    ruleFile: '《XX集团银行账户管理办法》',
    ruleText: 'XX集团银行账户管理办法（节选）\n\n第五条　开立银行账户须提交开立银行账户申请报告（正式文件）及经主管单位签章的开户申请表。\n第九条　遵循「非必要不开户」原则，已有同类账户的不得重复开立。\n第十二条　开户银行原则上须在集团合作银行白名单内；名单外银行须报集团总部审批。\n第十六条　拟开通银企直联的账户，开户银行应具备银企直联接入条件。',
    materials: [
      { name: '开立银行账户申请报告（正式文件）', req: '必交', fmt: '正式公文 · PDF/Word' },
      { name: '经主管单位签章的开立银行账户申请表', req: '必交', fmt: '盖章原件 · PDF/图片' },
      { name: '法人证书 / 中编办批复文件 / 组织机构代码证', req: '视情况', fmt: '复印件 · PDF/图片' },
      { name: '上级单位批复文件（垂直管理非法人单位）', req: '视情况', fmt: '正式批复 · PDF' }
    ],
    verdicts: [
      { title: '材料完整性检查', tag: 'pass', tagText: '通过', items: [
        ['pass', '《开立银行账户申请报告》已提交，为正式公文格式', '依据《开户管理办法》第五条'],
        ['pass', '经主管单位签章的申请表已提交，签章清晰可辨', '依据《开户管理办法》第五条']
      ]},
      { title: '合规性校验', tag: 'warn', tagText: '存疑', items: [
        ['fail', '目标银行【某城商行城东支行】不在合作银行白名单内，需报集团总部审批', '依据《合作银行白名单管理细则》第三条'],
        ['pass', '目标银行已开通银企直联', '依据《银企直联接入指引》'],
        ['pass', '现有账户中无同类一般存款账户，符合「非必要不开户」原则', '依据《账户管理办法》第九条']
      ]},
      { title: '合理性审核', tag: 'pass', tagText: '通过', items: [
        ['pass', '开户理由符合「一般存款账户 · 新增投融资项目」规范表达（历史案例匹配度 92%）', '基于历史审批案例库语义匹配']
      ]}
    ],
    action: { type: 'refer', text: '转报集团总部审批' },
    opinion: '材料基本完整，合规性存在存疑事项：目标银行【某城商行城东支行】不在合作银行白名单内，根据规定需报集团总部审批；该银行已开通银企直联，开户理由符合「新增投融资项目」规范表达。建议操作：转报集团总部审批。'
  },
  change: {
    name: '账户变更/销户',
    meta: { no: 'SQ-2026-0805', unit: '水务二公司' },
    ruleFile: '《XX集团银行账户管理办法》',
    ruleText: 'XX集团银行账户管理办法（节选）\n\n第十四条　账户变更、撤销须提交备案表及撤户备案报告及相关证明材料。\n第十六条　撤销账户前应清偿开户银行全部债务，账户余额为零、无未达账项；撤销顺序为先一般户后基本户。',
    materials: [
      { name: '中央预算单位银行账户备案表', req: '必交', fmt: '备案表 · PDF/Excel' },
      { name: '变更/撤户备案报告及相关证明材料', req: '必交', fmt: '报告+证明 · PDF/Word' },
      { name: '单位负责人或单位地址变更的证明材料', req: '视情况', fmt: '证明文件 · PDF' }
    ],
    verdicts: [
      { title: '材料完整性检查', tag: 'pass', tagText: '通过', items: [
        ['pass', '备案表与撤户报告均已提交', '依据《账户管理办法》第十四条']
      ]},
      { title: '合规性校验', tag: 'pass', tagText: '通过', items: [
        ['pass', '已清偿开户银行全部债务，账户余额为零', '依据《账户管理办法》第十六条'],
        ['pass', '撤销顺序正确：先撤销一般户，资金已转入基本户', '依据《账户管理办法》第十六条'],
        ['pass', '无未达账项', '依据《账户管理办法》第十六条']
      ]},
      { title: '合理性审核', tag: 'pass', tagText: '通过', items: [
        ['pass', '销户理由充分：对应投融资项目已结项，账户无存续必要', '基于历史审批案例库语义匹配']
      ]}
    ],
    action: { type: 'approve', text: '建议批准' },
    opinion: '材料完整，合规性通过：账户债务已清偿、余额为零、无未达账项，撤销顺序符合「先一般户后基本户」规定，销户理由充分。建议操作：批准。'
  },
  finance: {
    name: '融资申请',
    meta: { no: 'SQ-2026-0798', unit: '水务三公司' },
    ruleFile: '《XX集团融资管理制度》',
    ruleText: 'XX集团融资管理制度（节选）\n\n第八条　融资申请须提交融资申请报告、年度融资预算审批文件、内部决策文件及财务状况说明与偿债能力分析。\n第十一条　融资须纳入年度融资预算。\n第十三条　融资事项须经党委前置研究及董事会决议等内部决策程序。\n第二十条　资产负债率不得超过 65% 警戒线。\n第二十一条　EBITDA 利息保障倍数不得低于 2 倍。\n第二十二条　流动比率偏低时应补充还款计划与现金流匹配说明。',
    materials: [
      { name: '融资申请报告（含额度、用途、期限、还款来源）', req: '必交', fmt: '正式报告 · PDF/Word' },
      { name: '年度融资预算审批文件', req: '必交', fmt: '批复文件 · PDF' },
      { name: '公司章程及内部决策文件（董事会/股东会决议）', req: '必交', fmt: '决议文件 · PDF' },
      { name: '企业财务状况说明及偿债能力分析', req: '必交', fmt: '分析文件 · PDF/Excel' },
      { name: '外部审批/备案文件（如需）', req: '视情况', fmt: '备案文件 · PDF' }
    ],
    verdicts: [
      { title: '材料完整性检查', tag: 'pass', tagText: '通过', items: [
        ['pass', '融资申请报告、预算审批文件、决策文件、偿债能力分析均已提交', '依据《融资管理制度》第八条'],
        ['pass', '近三个会计年度审计报告已随附', '依据《融资管理制度》第八条']
      ]},
      { title: '合规性审核', tag: 'pass', tagText: '通过', items: [
        ['pass', '融资已纳入年度融资预算（额度内）', '依据《融资管理制度》第十一条'],
        ['pass', '内部决策程序完备：党委前置研究 + 董事会决议', '依据《融资管理制度》第十三条'],
        ['pass', '无需外部审批/备案（预算额度内）', '依据《融资管理制度》第十五条']
      ]},
      { title: '财务与偿债能力审核', tag: 'warn', tagText: '存疑', items: [
        ['pass', '资产负债率 58%，未超 65% 警戒线', '依据《融资管理制度》第二十条'],
        ['pass', 'EBITDA 利息保障倍数 3.8 倍，高于 2 倍底线', '依据《融资管理制度》第二十一条'],
        ['warn', '流动比率 1.1 偏低，短期偿债缓冲有限，建议关注还款计划与现金流匹配', '依据《融资管理制度》第二十二条']
      ]}
    ],
    action: { type: 'approve', text: '建议批准 · 附关注条件' },
    opinion: '材料完整，程序合规：融资已纳入年度预算，内部决策程序完备，资产负债率 58% 未超警戒线，EBITDA 利息保障倍数 3.8 倍充足。需关注：流动比率 1.1 偏低，建议要求申请单位补充还款计划与季度现金流匹配说明。建议操作：批准，附关注条件。'
  },
  expense: {
    name: '费用性预算',
    meta: { no: 'SQ-2026-0820', unit: '综合管理部' },
    ruleFile: '《XX集团预算管理制度》',
    ruleText: 'XX集团预算管理制度（节选）\n\n第七条　费用性预算须提交费用预算明细表、各项费用开支标准依据及三公经费单独列示说明。\n第十条　费用发生应有实质业务活动支撑。\n附则　培训费定额标准 550 元/人/天；三公经费须单独列示且不得超标准列支。',
    materials: [
      { name: '费用预算明细表', req: '必交', fmt: '明细表 · Excel' },
      { name: '各项费用开支标准依据', req: '必交', fmt: '标准文件 · PDF/Word' },
      { name: '三公经费单独列示说明', req: '必交', fmt: '说明文件 · Word/PDF' }
    ],
    verdicts: [
      { title: '材料完整性检查', tag: 'pass', tagText: '通过', items: [
        ['pass', '费用预算明细表、开支标准依据、三公经费说明均已提交', '依据《预算管理制度》第七条']
      ]},
      { title: '标准合规性审核', tag: 'pass', tagText: '通过', items: [
        ['pass', '培训费标准 450 元/人/天，在定额标准（550 元）以内', '依据《培训费管理办法》第四条'],
        ['pass', '三公经费单独列示，未发现超标准列支', '依据《三公经费管理办法》第六条']
      ]},
      { title: '必要性审核', tag: 'warn', tagText: '存疑', items: [
        ['warn', '历史同期同类预算执行率仅 72%，建议核减规模或说明提升执行率措施', '基于历史预算执行数据比对'],
        ['pass', '费用发生有实质业务活动支撑（年度轮训计划）', '依据《预算管理制度》第十条']
      ]}
    ],
    action: { type: 'approve', text: '建议批准 · 附核减建议' },
    opinion: '材料完整，标准合规：各项费用在定额标准以内，三公经费已单独列示。需关注：历史同期同类预算执行率仅 72%，建议核减 15% 规模或要求申请部门补充执行保障措施。建议操作：批准，附核减建议。'
  },
  capital: {
    name: '资本性预算',
    meta: { no: 'SQ-2026-0777', unit: '集团信息中心' },
    ruleFile: '《XX集团资本预算管理办法》',
    ruleText: 'XX集团资本预算管理办法（节选）\n\n第六条　资本性预算须提交资本预算支出计划建议、项目可行性研究报告、项目审批/核准/备案文件及经决策机构批准的资本预算执行计划。\n第九条　资金须用于资本预算批复方向，不得用于财务性投资。\n第十四条　预期投资回报率不得低于 6%，投资周期不得超过 5 年。',
    materials: [
      { name: '资本预算支出计划建议', req: '必交', fmt: '计划文件 · Word/PDF' },
      { name: '项目可行性研究报告', req: '必交', fmt: '可研报告 · PDF' },
      { name: '项目审批/核准/备案文件', req: '必交', fmt: '备案文件 · PDF' },
      { name: '经决策机构批准的资本预算执行计划', req: '必交', fmt: '执行计划 · PDF/Word' }
    ],
    verdicts: [
      { title: '材料完整性检查', tag: 'pass', tagText: '通过', items: [
        ['pass', '计划建议、可研报告、备案文件、执行计划均已提交', '依据《资本预算管理办法》第六条']
      ]},
      { title: '投向合规性审核', tag: 'pass', tagText: '通过', items: [
        ['pass', '资金用于资本预算批复方向，未发现用于财务性投资情形', '依据《资本预算管理办法》第九条'],
        ['pass', '项目符合数字化转型战略方向', '依据集团「十五五」规划']
      ]},
      { title: '投资合理性审核', tag: 'pass', tagText: '通过', items: [
        ['pass', '投资规模与同类项目对标处于合理区间（±8%）', '基于同类项目库对标'],
        ['pass', '预期回报率 8.5% 达到 6% 底线要求；投资周期 3 年，未超 5 年上限', '依据《资本预算管理办法》第十四条']
      ]}
    ],
    action: { type: 'approve', text: '建议批准' },
    opinion: '材料完整，投向合规：符合国家战略与集团数字化转型方向；投资规模与同类项目对标合理，预期回报率 8.5% 达到要求，投资周期 3 年在合理区间。建议操作：批准。'
  },
  adjust: {
    name: '预算调整',
    meta: { no: 'SQ-2026-0825', unit: '市场拓展部' },
    ruleFile: '《XX集团预算管理制度》',
    ruleText: 'XX集团预算管理制度（节选）\n\n第十八条　预算调整须提交预算调整申请书、调整理由说明、调整前后预算指标对比及预算委员会审议记录。\n第十九条　调整理由须属实并提供证明材料。\n第二十条　单次调整幅度超过 30% 须报预算委员会专项审议。\n第二十一条　调整须在预算委员会授权范围内，程序完备。\n第二十二条　调整后总预算应保持收支平衡。',
    materials: [
      { name: '预算调整申请书', req: '必交', fmt: '申请书 · Word/PDF' },
      { name: '调整理由说明（内外部环境变化）', req: '必交', fmt: '说明文件 · Word/PDF' },
      { name: '调整前后预算指标对比', req: '必交', fmt: '对比表 · Excel' },
      { name: '预算委员会审议记录', req: '必交', fmt: '会议纪要 · PDF' }
    ],
    verdicts: [
      { title: '材料完整性检查', tag: 'pass', tagText: '通过', items: [
        ['pass', '申请书、理由说明、指标对比、审议记录均已提交', '依据《预算管理制度》第十八条']
      ]},
      { title: '调整必要性审核', tag: 'warn', tagText: '存疑', items: [
        ['pass', '调整理由属实：省级重点项目中标通知书已附', '依据《预算管理制度》第十九条'],
        ['warn', '调整幅度 28% 接近 30% 授权上限，需说明是否存在拆分调整规避约束情形', '依据《预算管理制度》第二十条']
      ]},
      { title: '调整合规性审核', tag: 'pass', tagText: '通过', items: [
        ['pass', '调整在预算委员会授权范围内，审议程序完备', '依据《预算管理制度》第二十一条'],
        ['pass', '调整后总预算仍保持收支平衡', '依据《预算管理制度》第二十二条']
      ]}
    ],
    action: { type: 'approve', text: '建议批准 · 附限制性条件' },
    opinion: '材料完整，程序合规：调整理由（省级重点项目配套宣传）属实，调整后预算保持收支平衡。需关注：调整幅度 28% 接近授权上限，建议在批复中明确「本年度内该项目不得再次申请调增」。建议操作：批准，附限制性条件。'
  }
};

/* 制度文件库（配置弹层可临时更换） */
export const RULE_LIBRARY = [
  '《XX集团银行账户管理办法》',
  '《XX集团融资管理制度》',
  '《XX集团预算管理制度》',
  '《XX集团资本预算管理办法》',
  '《合作银行白名单管理细则》'
] as const;

/* 结论卡状态元信息 */
export const ccStatusMeta: Record<AuditVerdictStatus | 'manual', { cls: string; text: string }> = {
  pass: { cls: 'is-pass', text: '通过' },
  warn: { cls: 'is-warn', text: '存疑' },
  fail: { cls: 'is-fail', text: '不通过' },
  manual: { cls: 'is-warn', text: '批注' }
};

/* 结论卡数据：verdicts → 明细卡（含原文映射 quote） */
function pickQuote(desc: string): string {
  const bracket = desc.match(/【(.+?)】/);
  if (bracket) return bracket[1];
  const cleaned = desc.replace(/[，。；：、「」（）()]/g, ' ').trim();
  return cleaned.split(' ').filter(Boolean).slice(0, 2).join(' ').slice(0, 18) || desc.slice(0, 12);
}

export function buildConclusions(sc: AuditScenario): AuditConclusion[] {
  let seq = 0;
  return sc.verdicts.flatMap(g => g.items.map(it => ({
    id: `cc-${++seq}`,
    type: g.title.replace(/(检查|审核|校验)$/g, ''),
    desc: it[1],
    status: it[0] === 'pass' ? 'pass' : it[0] === 'warn' ? 'warn' : 'fail',
    ref: it[2],
    quote: pickQuote(it[1]),
    manual: false,
    ruleName: (it[2].match(/《(.+?)》/) || [])[1] || '',
    ruleRef: it[2]
  })));
}
