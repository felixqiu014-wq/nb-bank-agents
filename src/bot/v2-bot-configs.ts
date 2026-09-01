// 业务页面机器人配置。通过正常模块导出共享，不再依赖 window 全局注册。

import type { BotConfig } from '../types/bot';

export const v2BotConfigs: Record<string, BotConfig> = {
    forecast: {
      id: 'forecast',
      ui: {
        title: '资金头寸管理',
        subtitle: '修改预测基线，或进行沙盘推演提问；我会先识别并确认您的意图。',
        avatar: 'assets/bon-logo.png',
        placeholder: '如：把给供应商A的100万付款推迟15天',
        welcome: '您好，我是资金头寸管理。请选择核心功能，或直接输入您的问题。',
        mode: 'popover',
        placement: 'bottom-right',
        markdown: true,
        upload: false
      },
      transport: { type: 'fastgpt', configKey: 'FASTGPT_CONFIG', stream: true, detail: false },
      capabilities: ['fastgpt-chat', 'quick-actions', 'markdown-render', 'scenario-simulation'],
      suggestedQuestions: ['未来我有一笔租金支出，会对我有什么影响？', '未来我有一笔理财投资，会对我有什么影响？', '未来我有一笔融资，会对我有什么影响？', '情况有变，我要修改我的原始预测值'],
      quickActions: [
        { label: '✏️ 修改我的预测值', type: 'reply', reply: '请告诉我哪笔费用（如租金、应收款）在未来会增减，例如：「把给供应商A的100万付款推迟15天」，我会识别意图并请您确认后更新基线。' },
        { label: '🧪 沙盘推演提问', type: 'reply', reply: '请提出您的假设，例如：「我账上有500万，想买一个3个月的理财，会影响资金使用吗？」我会结合预测水位与安全线为您测算。' },
        { label: '未来我有一笔租金支出，会对我有什么影响？', type: 'prompt' },
        { label: '未来我有一笔理财投资，会对我有什么影响？', type: 'prompt' },
        { label: '未来我有一笔融资，会对我有什么影响？', type: 'prompt' },
        { label: '情况有变，我要修改我的原始预测值', type: 'prompt' }
      ]
    },

    financing: {
      id: 'financing',
      ui: {
        title: '融资管理助手',
        subtitle: '可对话触发补传文件、补录信息、修改信息；我会先识别并确认您的意图。',
        avatar: 'assets/bon-logo.png',
        placeholder: '输入问题，或说「修改…」「补录…」',
        welcome: '您好，我是融资管理助手。可以先从下方快捷入口快速开始，也可以直接对话让我补传文件、补录或修改信息。',
        mode: 'popover',
        placement: 'bottom-right',
        markdown: true,
        upload: false
      },
      transport: { type: 'fastgpt', configKey: 'FASTGPT_CONFIG', stream: true, detail: false },
      capabilities: ['fastgpt-chat', 'quick-actions', 'markdown-render', 'report-edit'],
      suggestedQuestions: ['当前整体的有息负债余额是多少？', '未来三个月内有哪些融资即将到期？是否存在集中兑付风险？', '当前存量融资的加权平均综合成本率是多少？', '各主要授信银行的授信总额、已用额度和剩余可用额度分别是多少？'],
      quickActions: []
    },

    analysis: {
      id: 'analysis',
      ui: {
        title: '数据指标动态看板',
        subtitle: '点击图表锁定锚点，再选择追问或手动提问。',
        avatar: 'assets/bon-logo.png',
        placeholder: '输入自然语言问题…',
        welcome: '您好，我是数据指标动态看板。点击看板中的图表或卡片锁定分析对象，再选择追问按钮，或直接输入您的问题。',
        mode: 'popover',
        placement: 'bottom-right',
        markdown: true,
        upload: false
      },
      transport: { type: 'fastgpt', configKey: 'FASTGPT_CONFIG', stream: true, detail: false },
      capabilities: ['fastgpt-chat', 'quick-actions', 'markdown-render'],
      suggestedQuestions: ['当前面板怎么用？', '本月毛利率下降的主要原因是什么？', '哪些指标出现了异常变化？'],
      quickActions: [
        { label: '当前面板怎么用？', type: 'reply', reply: '① 点击左侧图表 / 卡片锁定分析对象（AI 保持静默）；② 在右栏选择追问按钮，或直接在这里输入问题。锚点上下文会随问题一起带给我。' }
      ]
    },

    bill: {
      id: 'bill',
      ui: {
        title: '票据管理助手',
        subtitle: '回答票据台账、到期预警与状态流转类问题。',
        avatar: 'assets/bon-logo.png',
        placeholder: '如：本月有哪些票据到期？',
        welcome: '您好，我是票据管理助手。可以查看本月到期、逾期票据、已贴现明细和承兑人集中度。',
        mode: 'popover',
        placement: 'bottom-right',
        markdown: true,
        upload: false
      },
      transport: { type: 'fastgpt', configKey: 'FASTGPT_CONFIG', stream: true, detail: false },
      capabilities: ['fastgpt-chat', 'quick-actions', 'markdown-render'],
      quickActions: [
        { label: '本月有哪些票据到期？', type: 'prompt' },
        { label: '哪些票据已经逾期？', type: 'prompt' },
        { label: '承兑人集中度最高的是谁？', type: 'prompt' }
      ]
    },

    reimburse: {
      id: 'reimburse',
      ui: {
        title: '报销复核助手',
        subtitle: '解答复核结论、打回原因与费用标准；可追问具体报销单。',
        avatar: 'assets/bon-logo.png',
        placeholder: '如：这张发票为什么被打回？',
        welcome: '您好，我是报销复核助手。点击左侧报销单查看复核详情，或问我某张发票为什么存疑、被打回。',
        mode: 'popover',
        placement: 'bottom-right',
        markdown: true,
        upload: false
      },
      transport: { type: 'fastgpt', configKey: 'FASTGPT_CONFIG', stream: true, detail: false },
      capabilities: ['fastgpt-chat', 'quick-actions', 'markdown-render'],
      suggestedQuestions: ['哪些报销单被 AI 打回了？', '业务招待费的报销标准是多少？', '发票连号是什么意思？', '打回后可以重新提交吗？'],
      quickActions: [
        { label: '哪些报销单被 AI 打回了？', type: 'prompt' },
        { label: '业务招待费的报销标准是多少？', type: 'prompt' },
        { label: '发票连号是什么意思？', type: 'prompt' },
        { label: '打回后可以重新提交吗？', type: 'prompt' }
      ]
    },

    audit: {
      id: 'audit',
      ui: {
        title: '方案预审',
        subtitle: '解答材料清单、审核规则与制度依据；可提示缺失材料。',
        avatar: 'assets/bon-logo.png',
        placeholder: '如：开户需要哪些材料？白名单怎么维护？',
        welcome: '您好，我是方案预审。可以问我当前场景的必交材料、校验规则或制度依据，例如「开户需要哪些材料？」',
        mode: 'popover',
        placement: 'bottom-right',
        markdown: true,
        upload: false
      },
      transport: { type: 'fastgpt', configKey: 'FASTGPT_CONFIG', stream: true, detail: false },
      capabilities: ['fastgpt-chat', 'quick-actions', 'markdown-render'],
      suggestedQuestions: ['银行账户开户需要提交哪些材料？', '目标银行不在白名单内怎么处理？', '融资申请审核关注哪些财务指标？', '审批意见可以人工修改吗？'],
      quickActions: [
        { label: '银行账户开户需要提交哪些材料？', type: 'prompt' },
        { label: '目标银行不在白名单内怎么处理？', type: 'prompt' },
        { label: '融资申请审核关注哪些财务指标？', type: 'prompt' },
        { label: '审批意见可以人工修改吗？', type: 'prompt' }
      ]
    },

    'treasury-check': {
      id: 'treasury-check',
      ui: {
        title: '司库核对',
        subtitle: '解答合同数据报送审核口径，如命名规范、字段校验与得分规则。',
        avatar: 'assets/bon-logo.png',
        placeholder: '如：合同类型代码有哪些合法值？',
        welcome: '您好，我是司库核对助手。可以问我合同数据报送的文件命名、必填字段、枚举代码、币种与日期格式等审核口径。',
        mode: 'popover',
        placement: 'bottom-right',
        markdown: true,
        upload: false
      },
      transport: { type: 'fastgpt', configKey: 'FASTGPT_CONFIG', stream: true, detail: false },
      capabilities: ['fastgpt-chat', 'quick-actions', 'markdown-render'],
      suggestedQuestions: ['合同数据文件的命名规范是什么？', '哪些字段是必填的？', '币种代码有什么要求？', '审核得分是怎么计算的？'],
      quickActions: [
        { label: '合同类型代码有哪些合法值？', type: 'prompt' },
        { label: '文件命名有什么要求？', type: 'prompt' },
        { label: '哪些字段是必填的？', type: 'prompt' },
        { label: '审核得分怎么计算？', type: 'prompt' }
      ]
    }
};
