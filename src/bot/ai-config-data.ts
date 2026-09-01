import { botConfigs } from './bots.config';
import { v2BotConfigs } from './v2-bot-configs';
import type { BotCapability, BotConfig, BotBasicProfile, BotQuickAction, BotRuleDocument, SavedBotConfig } from '../types/bot';
import { AGENT_DISPLAY_NAMES } from '../domain/agent-identity';

export interface AbilityMeta {
  label: string;
  desc: string;
}

export interface KnowledgeBaseMeta {
  id: string;
  label: string;
  type: 'mapping' | 'business';
  description: string;
  source: string;
  updatedAt: string;
  chunks: number;
  tables?: number;
  fields?: number;
  matched?: number;
}

export interface SavedAIConfig {
  version: 1 | 2;
  bots: Record<string, SavedBotConfig>;
}

// 配置页展示默认机器人和业务页面机器人，来源均为显式模块依赖。
export const allBotConfigs: Record<string, BotConfig> = {
  ...botConfigs,
  ...v2BotConfigs
};

export const abilityMeta: Record<string, AbilityMeta> = {
  'fastgpt-chat': { label: 'AI问答', desc: '允许机器人向 FastGPT 发起问答。' },
  'file-upload': { label: '文件上传', desc: '允许在机器人里选择文件并发送。' },
  'quick-actions': { label: '快捷按钮', desc: '展示资金头寸管理、融资管理助手等快捷入口。' },
  'markdown-render': { label: 'Markdown展示', desc: '让机器人回复支持标题、列表和表格。' },
  'field-annotation': { label: '字段标注', desc: '用于上传审阅页的字段识别和映射。' },
  'local-actions': { label: '页面动作', desc: '可以调用当前页面已有的本地功能。' },
  'task-queue': { label: '任务过程', desc: '展示解析、生成、修改等过程提示。' },
  'scenario-simulation': { label: '沙盘推演', desc: '用于资金头寸管理页的提款、延期等模拟。' },
  'report-edit': { label: '报告修改', desc: '用于融资管理页的报告润色和调整。' }
};

export const botLabels: Record<string, string> = {
  home: '首页助手',
  'upload-review': '字段映射助手',
  forecast: '资金头寸管理',
  financing: '融资管理助手',
  analysis: '数据指标动态看板',
  audit: '方案预审',
  bill: '票据管理助手',
  'treasury-check': '司库核对'
};

// 配置页展示知识库的挂载关系，数据来源对应旧版配置页的字段映射库和业务知识库目录。
export const knowledgeBaseCatalog: KnowledgeBaseMeta[] = [
  { id: 'field-mapping', label: '字段映射规则库', type: 'mapping', description: '四个场景 Excel 字段映射与导入规范。', source: '四个场景Excel字段映射与导入规范.md', updatedAt: '2026-07-30', chunks: 30, tables: 24, fields: 287, matched: 275 },
  { id: 'metadata-rules', label: '页面元数据规则库', type: 'mapping', description: '目标 Agent 的字段、类型、必填级别与标签定义。', source: 'agent-metadata-mapping.json', updatedAt: '2026-08-04', chunks: 18, tables: 18, fields: 164, matched: 158 },
  { id: 'portal-manual', label: '门户导航知识库', type: 'business', description: '各智能体的使用路径与资料准备指引。', source: '智能体使用手册.md', updatedAt: '2026-07-20', chunks: 13 },
  { id: 'cashflow-rules', label: '资金预测口径知识库', type: 'business', description: '余额、应收应付、票据、授信与安全线规则。', source: '资金预测口径说明.md', updatedAt: '2026-07-26', chunks: 10 },
  { id: 'fx-rules', label: '汇率影响计算规则', type: 'business', description: '外汇敞口与汇率变化对现金流的计算口径。', source: '汇率影响计算规则.md', updatedAt: '2026-07-26', chunks: 5 },
  { id: 'financing-rules', label: '融资业务知识库', type: 'business', description: '融资台账、授信、还款计划与合同要素口径。', source: '融资管理台账模版.xlsx', updatedAt: '2026-08-02', chunks: 24 },
  { id: 'lpr-rules', label: '利率基准资料', type: 'business', description: 'LPR 期限、利率、生效日期与浮动定价规则。', source: 'LPR 利率历史口径.md', updatedAt: '2026-07-30', chunks: 7 },
  { id: 'analysis-rules', label: '经营指标口径库', type: 'business', description: '成本、利润、现金流指标定义与阈值判定口径。', source: '经营指标口径说明.md', updatedAt: '2026-07-25', chunks: 9 },
  { id: 'financial-mapping', label: '财务报表映射', type: 'business', description: '利润表、资产负债表、现金流与预算表映射规范。', source: '财务报表映射规范.docx', updatedAt: '2026-07-25', chunks: 14 },
  { id: 'audit-rules', label: '审核制度知识库', type: 'business', description: '六类申请场景审核制度依据与审批边界。', source: '申请辅助审核-公司制度汇编.docx', updatedAt: '2026-07-28', chunks: 24 },
  { id: 'materials', label: '申请材料清单', type: 'business', description: '开户、变更、融资及预算申请的必交材料。', source: '申请材料清单-开户.md', updatedAt: '2026-07-28', chunks: 5 },
  { id: 'bank-whitelist', label: '银行白名单', type: 'business', description: '合作银行白名单及准入规则。', source: '合作银行白名单.xlsx', updatedAt: '2026-07-30', chunks: 6 },
  { id: 'expense-policy', label: '费用报销知识库', type: 'business', description: '费用标准、报销流程与单据要求。', source: '费用报销制度.docx', updatedAt: '2026-07-22', chunks: 12 },
  { id: 'invoice-rules', label: '发票合规校验规则', type: 'business', description: '发票连号、抬头、金额与支付记录匹配规则。', source: '发票合规校验规则.md', updatedAt: '2026-07-22', chunks: 6 },
  { id: 'treasury-contract-rules', label: '合同数据报送规范库', type: 'business', description: '合同数据审核规范、19 项字段规则与文件命名规范。', source: '合同字段报送规范.pdf', updatedAt: '2026-08-20', chunks: 24 },
  { id: 'treasury-code-rules', label: '司库编码标准库', type: 'business', description: 'GB/T 12406 币种代码、统一社会信用代码与枚举口径。', source: '司库编码标准.md', updatedAt: '2026-08-20', chunks: 8 }
];

const promptDefaults: Record<string, { system: string; variable: string; userExample: string }> = {
  home: { system: '你是财资智能助手，只基于已确认的业务上下文回答。', variable: '', userExample: '请解释当前页面的关键入口，并告诉我如何开始资金头寸管理。' },
  'upload-review': { system: '你是文档与字段审阅助手，只按目标页面声明的字段规则进行归一，并按文档 Section 保留原文证据。', variable: '', userExample: '请检查当前表格中尚未确认的字段，并说明需要人工复核的原因。' },
  forecast: { system: '你是资金头寸管理，回答必须区分预测值、人工调整值与已确认事实。', variable: '', userExample: '如果未来 15 天有一笔 100 万付款延期，对最低水位有什么影响？' },
  financing: { system: '你是融资管理助手，优先引用融资台账、授信和还款计划中的已确认数据。', variable: '', userExample: '请说明未来三个月的还款压力，并提示利率风险。' },
  analysis: { system: '你是数据指标动态看板，回答需绑定当前图表锚点，并给出指标口径。', variable: '', userExample: '请解释本月毛利率下降的主要原因，并给出下一步建议。' },
  audit: { system: '你是方案预审，只依据当前场景的材料清单、制度规则和白名单回答。', variable: '', userExample: '开户申请缺少一项材料时，审核意见应该如何表达？' },
  reimburse: { system: '你是报销复核助手，只依据费用制度、发票校验规则与当前单据事实回答。', variable: '', userExample: '这张发票为什么被打回？' },
  bill: { system: '你是票据管理助手，只依据当前票据台账和已确认的业务事实回答。', variable: '', userExample: '请列出未来 30 天内到期的票据，并按承兑人汇总。' },
  'treasury-check': {
    system: '你是司库数据审核智能助手，基于已确认的业务上下文和规范，对合同数据进行全面审核。审核范围包括：\n1. 字段完整性校验：检查所有必填字段是否已填写\n2. 字段格式校验：检查日期格式（YYYY-MM-DD）、数值格式（不含逗号）、币种代码（大写三位字母）等\n3. 枚举值校验：检查合同类型（N01-N09、N99）、结算类型（N01/N02/N03）、框架标识（T00/T01）等\n4. 业务规则校验：已结算金额≤合同总金额、框架合同标识正确等\n5. 命名规范校验：文件名是否符合「央企序号_企业全称_表名_序号_日期.csv」格式\n\n请逐项检查并输出审核结果，标注每个字段的问题类型和具体原因。',
    variable: '',
    userExample: '请帮我检查合同数据的字段完整性和格式是否正确'
  }
};

const knowledgeDefaults: Record<string, string[]> = {
  home: ['portal-manual'],
  'upload-review': ['field-mapping', 'metadata-rules'],
  forecast: ['cashflow-rules', 'fx-rules', 'metadata-rules'],
  financing: ['financing-rules', 'lpr-rules', 'metadata-rules'],
  analysis: ['analysis-rules', 'financial-mapping', 'metadata-rules'],
  audit: ['audit-rules', 'materials', 'bank-whitelist'],
  reimburse: ['expense-policy', 'invoice-rules'],
  bill: ['metadata-rules'],
  'treasury-check': ['treasury-contract-rules', 'treasury-code-rules']
};

const runtimeDefaults: Record<string, { temperature: number; contextWindow: number; maxTokens: number }> = {
  home: { temperature: 0.2, contextWindow: 4096, maxTokens: 1024 },
  'upload-review': { temperature: 0.1, contextWindow: 6144, maxTokens: 1536 },
  forecast: { temperature: 0.2, contextWindow: 8192, maxTokens: 2048 },
  financing: { temperature: 0.2, contextWindow: 8192, maxTokens: 2048 },
  analysis: { temperature: 0.15, contextWindow: 8192, maxTokens: 2048 },
  audit: { temperature: 0.1, contextWindow: 6144, maxTokens: 1536 },
  reimburse: { temperature: 0.1, contextWindow: 6144, maxTokens: 1536 },
  bill: { temperature: 0.15, contextWindow: 8192, maxTokens: 2048 },
  'treasury-check': { temperature: 0.1, contextWindow: 6144, maxTokens: 1536 }
};

const basicProfileDefaults: Record<string, BotBasicProfile> = {
  home: { detail: '以连续对话为入口，提供门户导航和业务咨询。' },
  'upload-review': { detail: '接收文档并完成字段识别、映射和异常标注。' },
  financing: { detail: '形成融资结构、到期安排和利率风险提示。' },
  forecast: { detail: '生成滚动现金水位、沙盘推演和风险预警。' },
  analysis: { detail: '从成本、利润和现金流看板定位经营变化。' },
  audit: { detail: '校验申请材料和制度规则，生成可复核的审批意见。' },
  reimburse: { detail: '核对发票、支付记录和报销事项，输出异常清单。' },
  bill: { detail: '查看票据台账、到期安排和承兑风险。' },
  'treasury-check': { detail: '校验司库合同报送数据的字段完整性与规范口径，输出逐行审核结论、未通过原因与整改建议。' }
};

export const STORAGE_KEY = 'bon_ai_config_page_v1';

export function normalizeBotConfig(bot: BotConfig): SavedBotConfig {
  const ui = bot.ui;
  const defaultGreeting = ui.welcome || '打开助手';
  const runtime = runtimeDefaults[bot.id] || runtimeDefaults.home;
  return {
    id: bot.id,
    avatar: ui.avatar || 'assets/bon-logo.png',
    name: ui.title || '智能助手',
    subtitle: ui.subtitle || '',
    greetings: [defaultGreeting],
    welcome: ui.welcome || '您好，我可以帮您处理当前页面的问题。',
    basicProfile: { ...(basicProfileDefaults[bot.id] || basicProfileDefaults.home) },
    abilities: Object.fromEntries(bot.capabilities.map(item => [item, true])),
    ui: {
      placeholder: ui.placeholder || '输入问题，回车发送…',
      mode: ui.mode || 'popover',
      placement: ui.placement || 'bottom-right',
      markdown: ui.markdown ?? true,
      upload: ui.upload ?? false,
      taskQueue: ui.taskQueue ?? false,
      maxFileSize: ui.maxFileSize || 20,
      suggestionLimit: ui.suggestionLimit || 4
    },
    prompt: promptDefaults[bot.id] || promptDefaults.home,
    runtime: {
      provider: 'FastGPT',
      configKey: bot.transport.configKey || 'FASTGPT_CONFIG',
      appId: bot.transport.appId || '',
    model: bot.transport.model || 'qwen3-32b',
      temperature: bot.transport.temperature ?? runtime.temperature,
      maxTokens: bot.transport.maxTokens ?? runtime.maxTokens,
      contextWindow: bot.transport.contextWindow ?? runtime.contextWindow,
      historyTurns: bot.transport.historyTurns ?? 8,
      stream: bot.transport.stream ?? false,
      detail: bot.transport.detail ?? false
    },
    knowledgeBaseIds: [...(knowledgeDefaults[bot.id] || [])],
    ruleDocs: [],
    mappingCoverageUpdatedAt: undefined,
    suggestedQuestions: [...(bot.suggestedQuestions || [])],
    quickActions: (bot.quickActions || []).map((action, index) => ({ ...action, enabled: action.enabled ?? true, id: action.id || `action-${index + 1}` } as BotQuickAction))
  };
}

export function composePrompt(prompt: SavedBotConfig['prompt']): string {
  return [prompt.system.trim(), prompt.variable.trim()].filter(Boolean).join('\n\n');
}

export function mergeBotConfig(base: SavedBotConfig, saved: Partial<SavedBotConfig>): SavedBotConfig {
  return {
    ...base,
    ...saved,
    id: asString(saved.id) || base.id,
    avatar: asString(saved.avatar) || base.avatar,
    name: AGENT_DISPLAY_NAMES[base.id] || asString(saved.name) || base.name,
    subtitle: typeof saved.subtitle === 'string' ? saved.subtitle : base.subtitle,
    greetings: Array.isArray(saved.greetings) && saved.greetings.length
      ? saved.greetings.filter(isString)
      : base.greetings,
    welcome: asString(saved.welcome) || base.welcome,
    basicProfile: normalizeBasicProfile(base.basicProfile, saved.basicProfile),
    abilities: { ...base.abilities, ...(isAbilityMap(saved.abilities) ? saved.abilities : {}) },
    ui: normalizeUiConfig(base.ui, saved.ui),
    prompt: normalizePromptConfig(base.prompt, saved.prompt),
    runtime: normalizeRuntimeConfig(base.runtime, saved.runtime),
    knowledgeBaseIds: Array.isArray(saved.knowledgeBaseIds)
      ? saved.knowledgeBaseIds.filter(isString)
      : base.knowledgeBaseIds,
    ruleDocs: normalizeRuleDocs(saved.ruleDocs, base.ruleDocs || []),
    mappingTemplateId: isString(saved.mappingTemplateId) ? saved.mappingTemplateId : base.mappingTemplateId,
    mappingCoverageUpdatedAt: isString(saved.mappingCoverageUpdatedAt) ? saved.mappingCoverageUpdatedAt : base.mappingCoverageUpdatedAt,
    suggestedQuestions: normalizeSuggestedQuestions(saved.suggestedQuestions, base.suggestedQuestions),
    quickActions: normalizeQuickActions(saved.quickActions, base.quickActions)
  };
}

function normalizeRuleDocs(value: unknown, fallback: BotRuleDocument[]): BotRuleDocument[] {
  if (!Array.isArray(value)) return fallback;
  return value.filter(item => isRecord(item) && typeof item.fileName === 'string' && (item.status === 'parsing' || item.status === 'done') && Array.isArray(item.rules)).map(item => ({
    id: typeof item.id === 'string' ? item.id : `rule-doc-${item.fileName}`,
    fileName: item.fileName as string,
    docName: typeof item.docName === 'string' ? item.docName : item.fileName as string,
    size: typeof item.size === 'number' ? item.size : 0,
    uploadedAt: typeof item.uploadedAt === 'string' ? item.uploadedAt : '',
    status: item.status as BotRuleDocument['status'],
    rules: item.rules as BotRuleDocument['rules']
  }));
}

export function loadConfig(): SavedAIConfig {
  const bots = Object.fromEntries(
    Object.entries(allBotConfigs).map(([key, bot]) => [key, normalizeBotConfig(bot)])
  );
  const saved = readSavedConfig(localStorage.getItem(STORAGE_KEY));
  Object.entries(saved?.bots || {}).forEach(([key, value]) => {
    if (bots[key]) bots[key] = mergeBotConfig(bots[key], value);
  });
  return { version: 2, bots };
}

function readSavedConfig(raw: string | null): { bots: Record<string, Partial<SavedBotConfig>> } | null {
  if (!raw) return null;
  try {
    const value: unknown = JSON.parse(raw);
    if (!isRecord(value) || !isRecord(value.bots)) return null;
    const bots: Record<string, Partial<SavedBotConfig>> = {};
    Object.entries(value.bots).forEach(([key, bot]) => {
      if (!isRecord(bot)) return;
      bots[key] = {
        id: asString(bot.id) || undefined,
        avatar: asString(bot.avatar) || undefined,
        name: asString(bot.name) || undefined,
        subtitle: typeof bot.subtitle === 'string' ? bot.subtitle : undefined,
        greetings: Array.isArray(bot.greetings) ? bot.greetings.filter(isString) : undefined,
        welcome: asString(bot.welcome) || undefined,
        basicProfile: isRecord(bot.basicProfile) ? bot.basicProfile as unknown as SavedBotConfig['basicProfile'] : undefined,
        abilities: isAbilityMap(bot.abilities) ? bot.abilities : undefined,
        ui: isRecord(bot.ui) ? bot.ui as SavedBotConfig['ui'] : undefined,
        prompt: isRecord(bot.prompt) ? bot.prompt as SavedBotConfig['prompt'] : undefined,
        runtime: isRecord(bot.runtime) ? bot.runtime as SavedBotConfig['runtime'] : undefined,
        knowledgeBaseIds: Array.isArray(bot.knowledgeBaseIds) ? bot.knowledgeBaseIds.filter(isString) : undefined,
        ruleDocs: Array.isArray(bot.ruleDocs) ? bot.ruleDocs as BotRuleDocument[] : undefined,
        mappingTemplateId: isString(bot.mappingTemplateId) ? bot.mappingTemplateId : undefined,
        mappingCoverageUpdatedAt: isString(bot.mappingCoverageUpdatedAt) ? bot.mappingCoverageUpdatedAt : undefined,
        suggestedQuestions: Array.isArray(bot.suggestedQuestions) ? bot.suggestedQuestions.filter(isString) : undefined,
        quickActions: Array.isArray(bot.quickActions) ? bot.quickActions as BotQuickAction[] : undefined
      };
    });
    return { bots };
  } catch {
    return null;
  }
}

function isAbilityMap(value: unknown): value is Record<BotCapability, boolean> {
  return isRecord(value) && Object.values(value).every(item => typeof item === 'boolean');
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isString(value: unknown): value is string {
  return typeof value === 'string';
}

function asString(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function normalizeUiConfig(base: SavedBotConfig['ui'], saved: Partial<SavedBotConfig['ui']> | undefined): SavedBotConfig['ui'] {
  return {
    ...base,
    ...saved,
    placeholder: asString(saved?.placeholder) || base.placeholder,
    mode: asString(saved?.mode) || base.mode,
    placement: asString(saved?.placement) || base.placement,
    markdown: typeof saved?.markdown === 'boolean' ? saved.markdown : base.markdown,
    upload: typeof saved?.upload === 'boolean' ? saved.upload : base.upload,
    taskQueue: typeof saved?.taskQueue === 'boolean' ? saved.taskQueue : base.taskQueue,
    maxFileSize: asPositiveNumber(saved?.maxFileSize, base.maxFileSize),
    suggestionLimit: asPositiveNumber(saved?.suggestionLimit, base.suggestionLimit)
  };
}

function normalizePromptConfig(base: SavedBotConfig['prompt'], saved: Partial<SavedBotConfig['prompt']> | undefined): SavedBotConfig['prompt'] {
  const rawSystem = asString(saved?.system) || base.system;
  const hasSavedVariable = typeof saved?.variable === 'string';
  const split = splitFastGptPrompt(rawSystem);
  return {
    system: hasSavedVariable ? rawSystem : split.system,
    variable: hasSavedVariable ? saved.variable as string : split.variable,
    userExample: asString(saved?.userExample) || base.userExample
  };
}

function splitFastGptPrompt(prompt: string): { system: string; variable: string } {
  const lines = prompt.split(/\r?\n/);
  const attentionIndex = lines.findIndex(line => /^\s*Attention\s*:?[\s]*$/i.test(line));
  if (attentionIndex < 0) return { system: prompt, variable: '' };
  return {
    system: lines.slice(0, attentionIndex).join('\n').trim(),
    variable: lines.slice(attentionIndex + 1).join('\n').trim()
  };
}

function normalizeBasicProfile(base: SavedBotConfig['basicProfile'], saved: Partial<SavedBotConfig['basicProfile']> | undefined): SavedBotConfig['basicProfile'] {
  return { detail: asString(saved?.detail) || base.detail };
}

function normalizeRuntimeConfig(base: SavedBotConfig['runtime'], saved: Partial<SavedBotConfig['runtime']> | undefined): SavedBotConfig['runtime'] {
  return {
    ...base,
    ...saved,
    provider: asString(saved?.provider) || base.provider,
    configKey: asString(saved?.configKey) || base.configKey,
    appId: typeof saved?.appId === 'string' ? saved.appId : base.appId,
    model: asString(saved?.model) || base.model,
    temperature: clampNumber(saved?.temperature, base.temperature, 0, 2),
    maxTokens: asPositiveNumber(saved?.maxTokens, base.maxTokens),
    contextWindow: asPositiveNumber(saved?.contextWindow, base.contextWindow),
    historyTurns: asPositiveNumber(saved?.historyTurns, base.historyTurns),
    stream: typeof saved?.stream === 'boolean' ? saved.stream : base.stream,
    detail: typeof saved?.detail === 'boolean' ? saved.detail : base.detail
  };
}

function normalizeQuickActions(saved: BotQuickAction[] | undefined, base: BotQuickAction[]): BotQuickAction[] {
  if (!Array.isArray(saved)) return base;
  return saved
    .filter(item => isRecord(item) && isString(item.label))
    .map((item, index) => ({ ...item, id: isString(item.id) ? item.id : `action-${index + 1}`, enabled: item.enabled !== false } as BotQuickAction));
}

function normalizeSuggestedQuestions(saved: string[] | undefined, base: string[]): string[] {
  if (!Array.isArray(saved)) return [...base];
  return saved.map(question => question.trim()).filter(Boolean);
}

function asPositiveNumber(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : fallback;
}

function clampNumber(value: unknown, fallback: number, min: number, max: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, value));
}
