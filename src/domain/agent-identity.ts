export type AgentCategory = '资金' | '经营分析' | '定制';

export const AGENT_CATEGORY_ORDER: readonly AgentCategory[] = ['资金', '经营分析', '定制'];

export const AGENT_DISPLAY_NAMES: Record<string, string> = {
  financing: '融资管理助手',
  forecast: '资金头寸管理',
  analysis: '数据指标动态看板',
  bill: '票据管理助手',
  audit: '方案预审'
};

export const AGENT_CATEGORY_BY_KEY: Record<string, AgentCategory> = {
  financing: '资金',
  forecast: '资金',
  bill: '资金',
  analysis: '经营分析',
  audit: '定制'
};

export function displayAgentName(agentKey: string, currentName: string): string {
  return AGENT_DISPLAY_NAMES[agentKey] || currentName;
}
