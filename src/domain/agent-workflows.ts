export type AgentWorkflowStatus = '已登记' | '配置中';

export interface AgentWorkflow {
  id: string;
  name: string;
  description: string;
  configKey: string;
  appId: string;
  status: AgentWorkflowStatus;
}

export const AGENT_WORKFLOWS: Record<string, AgentWorkflow[]> = {
  financing: [
    { id: 'financing-assistant', name: '融资管理统一 Agent 工作流', description: '回答融资台账、利率风险、还款计划和额度使用问题。', configKey: 'FASTGPT_CONFIG', appId: '6a4f4746aebdf656a81e7e4a', status: '已登记' },
    { id: 'financing-report-edit', name: '融资分析报告改写工作流', description: '根据当前报告草案生成可复核的修改版本。', configKey: 'FASTGPT_CONFIG', appId: '6a4f4746aebdf656a81e7e4a', status: '配置中' }
  ],
  forecast: [
    { id: 'forecast-assistant', name: '资金预测统一 Agent 工作流', description: '解释现金流水位、执行沙盘推演并提示风险来源。', configKey: 'FASTGPT_CONFIG', appId: '6a4f4746aebdf656a81e7e4a', status: '已登记' }
  ],
  analysis: [
    { id: 'analysis-assistant', name: '经营分析统一 Agent 工作流', description: '围绕经营指标、成本、利润和现金流看板进行追问。', configKey: 'FASTGPT_CONFIG', appId: '6a4f4746aebdf656a81e7e4a', status: '已登记' }
  ],
  bill: [
    { id: 'bill-assistant', name: '票据管理统一 Agent 工作流', description: '回答票据台账、到期预警和状态流转类问题。', configKey: 'FASTGPT_CONFIG', appId: '6a4f4746aebdf656a81e7e4a', status: '已登记' }
  ],
  audit: [
    { id: 'audit-review', name: '申请辅助审核工作流', description: '结合申请材料和制度规则，生成可复核的审核结论草案。', configKey: 'FASTGPT_AUDIT_REVIEW_CONFIG', appId: '6a71895979d0eaf9ea6c1e69', status: '已登记' },
    { id: 'audit-document-parse', name: '审核材料解析工作流', description: '将 PDF、Word 等非表格材料解析为可审阅的文档片段。', configKey: 'FASTGPT_DOCUMENT_PARSE_CONFIG', appId: '6a505d3f3e30ab52bf66085a', status: '已登记' },
    { id: 'audit-document-metadata', name: '审核文档元数据工作流', description: '从文档片段中提取字段、候选值和原文依据。', configKey: 'FASTGPT_DOCUMENT_METADATA_CONFIG', appId: '6a703a672cd48dc6df8d3374', status: '已登记' },
    { id: 'audit-field-annotation', name: '审核字段标注工作流', description: '识别申请材料中的字段关系并生成字段标注结果。', configKey: 'FASTGPT_AI_ANNOTATION_CONFIG', appId: '6a703a672cd48dc6df8d3374', status: '已登记' }
  ],
  reimburse: [
    { id: 'reimburse-assistant', name: '发票报销统一 Agent 工作流', description: '解答复核结论、打回原因和费用标准类问题。', configKey: 'FASTGPT_CONFIG', appId: '6a4f4746aebdf656a81e7e4a', status: '已登记' }
  ]
};
