export type AgentCategory = '核算' | '资金' | '经营分析' | '内控' | '定制';

export const AGENT_CATEGORY_ORDER: readonly AgentCategory[] = ['核算', '资金', '经营分析', '内控', '定制'];

export const AGENT_DISPLAY_NAMES: Record<string, string> = {
  financing: '融资管理助手',
  forecast: '资金头寸管理',
  analysis: '数据指标动态看板',
  bill: '票据管理助手',
  audit: '方案预审',
  reimburse: '费用报销智审',
  recon: '供应商协同对账',
  voucher: '智能制证助手',
  payroll: '薪酬核对助手',
  wealth: '理财管理助手',
  fx: '汇率管理驾驶舱',
  ask: '经营问数智能洞察',
  tax: '税务健康度分析',
  budget: '预算执行红绿灯',
  'payment-compliance': '付款合规风控',
  'supplier-check': '供应商穿透核查',
  'clause-score': '财务条款合规打分',
  'annual-report': '年报复核',
  announcement: '公告预检',
  'annual-release': '年报宣发',
  'three-meeting': '三会智能助理',
  'soe-brief': '国企快报',
  'treasury-check': '司库核对'
};

export const AGENT_CATEGORY_BY_KEY: Record<string, AgentCategory> = {
  recon: '核算',
  voucher: '核算',
  payroll: '核算',
  financing: '资金',
  forecast: '资金',
  bill: '资金',
  wealth: '资金',
  fx: '资金',
  analysis: '经营分析',
  ask: '经营分析',
  tax: '经营分析',
  budget: '经营分析',
  'payment-compliance': '内控',
  'supplier-check': '内控',
  'clause-score': '内控',
  reimburse: '内控',
  audit: '定制',
  'annual-report': '定制',
  announcement: '定制',
  'annual-release': '定制',
  'three-meeting': '定制',
  'soe-brief': '定制',
  'treasury-check': '定制'
};

export function displayAgentName(agentKey: string, currentName: string): string {
  return AGENT_DISPLAY_NAMES[agentKey] || currentName;
}
