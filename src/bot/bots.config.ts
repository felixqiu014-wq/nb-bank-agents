// 机器人配置中心：后续每个页面只通过 botKey 选择机器人。

import type { BotConfig } from '../types/bot';

export const botConfigs: Record<string, BotConfig> = {
  home: {
    id: 'home',
    ui: {
      title: '财资智能助手',
      subtitle: '引导进入资金头寸管理与融资管理助手',
      avatar: 'assets/bon-logo.png',
      placeholder: '输入：资金头寸管理 / 融资管理助手',
      welcome: '您好，我是财资智能助手，您可以快速进入资金头寸管理或融资管理助手。',
      mode: 'popover',
      placement: 'bottom-right',
      markdown: false,
      upload: true
    },
    transport: {
      type: 'fastgpt',
      configKey: 'FASTGPT_CONFIG',
      stream: false,
      detail: false
    },
    capabilities: ['fastgpt-chat', 'file-upload', 'quick-actions'],
    suggestedQuestions: ['当前页面有哪些可用 Agent？', '如何开始资金头寸管理？', '融资管理助手可以处理哪些问题？'],
    quickActions: [
      { label: '资金头寸管理', type: 'navigate', url: '/#/upload-review?target=forecast', reply: '正在打开资金头寸管理资料入口。' },
      { label: '融资管理助手', type: 'navigate', url: '/#/upload-review?target=financing', reply: '正在打开融资管理助手资料入口。' }
    ]
  },

  'upload-review': {
    id: 'upload-review',
    ui: {
      title: '文档与字段审阅助手',
      subtitle: '辅助表格字段对齐、文档 Section 要素提取和检查未确认项',
      avatar: 'assets/bon-logo.png',
      placeholder: '例如：哪些字段还没标注？',
      welcome: '我可以帮您检查字段映射、按文档 Section 提取元数据，或执行 AI 辅助对齐。',
      mode: 'guide-ball',
      placement: 'canvas-right',
      markdown: true,
      upload: false,
      toolbar: [
        {
          label: 'AI辅助对齐',
          type: 'local',
          action: 'review.annotateCurrentField',
          bindingServiceKey: 'fastgpt.fieldAnnotation',
          promptTemplateId: 'uploadReview.fieldAnnotation',
          inputSchemaId: 'payload/field-annotation-input.schema.json',
          outputSchemaId: 'payload/field-annotation-output.schema.json'
        }
      ]
    },
    transport: {
      type: 'fastgpt',
      configKey: 'FASTGPT_AI_ANNOTATION_CONFIG',
      bindingServiceKey: 'fastgpt.fieldAnnotation',
      stream: true,
      detail: true
    },
    capabilities: ['markdown-render', 'field-annotation', 'local-actions'],
    suggestedQuestions: ['哪些字段还没标注？', '为什么这个字段需要人工确认？', '可以按文档 Section 提取哪些信息？'],
    quickActions: [
      { label: '检查未标注字段', type: 'local', action: 'review.listUnmappedFields' }
    ]
  },

  forecast: {
    id: 'forecast',
    ui: {
      title: '资金头寸管理',
      subtitle: '13周现金流与沙盘推演',
      avatar: 'assets/bon-logo.png',
      placeholder: '例如：如果提款1500万会怎样？',
      welcome: '我可以帮您解释现金流水位、生成沙盘推演或提示风险来源。',
      mode: 'drawer',
      placement: 'bottom-right',
      markdown: true,
      upload: true,
      taskQueue: true,
      toolbar: [
        { label: '一键采纳', type: 'local', action: 'forecast.adoptScenario' },
        { label: '重置沙盘', type: 'local', action: 'forecast.resetScenario' }
      ]
    },
    transport: {
      type: 'fastgpt',
      configKey: 'FASTGPT_CONFIG',
      stream: true,
      detail: true
    },
    capabilities: ['fastgpt-chat', 'file-upload', 'markdown-render', 'task-queue', 'scenario-simulation'],
    suggestedQuestions: ['未来我有一笔租金支出，会对我有什么影响？', '未来我有一笔理财投资，会对我有什么影响？', '未来我有一笔融资，会对我有什么影响？', '情况有变，我要修改我的原始预测值'],
    quickActions: [
      { label: '解释最低水位', type: 'prompt', serviceKey: 'fastgpt.chat', promptTemplateId: 'forecast.explainLowestWatermark' },
      { label: '模拟授信提款', type: 'local', action: 'forecast.simulateCreditDraw', params: { amount: 1500 } },
      { label: '模拟付款延期', type: 'local', action: 'forecast.simulatePaymentDelay', params: { delayDays: 15 } }
    ]
  },

  financing: {
    id: 'financing',
    ui: {
      title: '融资管理助手',
      subtitle: '报告修改、利率敏感性与融资结构解释',
      avatar: 'assets/bon-logo.png',
      placeholder: '例如：补充LPR上行风险',
      welcome: '我可以帮您修改融资报告、解释利率风险或生成复核建议。',
      mode: 'side-panel',
      placement: 'bottom-right',
      markdown: true,
      upload: false,
      taskQueue: true
    },
    transport: {
      type: 'fastgpt',
      configKey: 'FASTGPT_CONFIG',
      stream: true,
      detail: true
    },
    capabilities: ['markdown-render', 'task-queue', 'report-edit', 'fastgpt-chat'],
    suggestedQuestions: ['当前整体的有息负债余额是多少？', '未来三个月内有哪些融资即将到期？是否存在集中兑付风险？', '当前存量融资的加权平均综合成本率是多少？', '各主要授信银行的授信总额、已用额度和剩余可用额度分别是多少？'],
    quickActions: [
      { label: '利率风险更保守', type: 'local', action: 'financing.applyPrompt', promptTemplateId: 'financing.lprRiskConservative', params: { prompt: '把利率风险提示写得更保守一些' } },
      { label: '删除额度预警', type: 'local', action: 'financing.applyPrompt', promptTemplateId: 'financing.removeCreditWarning', params: { prompt: '删除额度预警提示' } },
      { label: '补充3个月还款', type: 'local', action: 'financing.applyPrompt', promptTemplateId: 'financing.addThreeMonthRepayment', params: { prompt: '补充未来3个月还款计划说明' } },
      { label: '生成主管复核建议', type: 'local', action: 'financing.applyPrompt', promptTemplateId: 'financing.managerReviewAdvice', params: { prompt: '补充主管确认建议' } }
    ]
  }
};
