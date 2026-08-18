import { metadataRegistry, type MetadataField, type MetadataTable } from '../services/metadata/metadata-registry';

export interface AgentMappingField {
  sourceLabel: string;
  targetKey: string;
  mapped: boolean;
  requirement: 'required' | 'optional';
}

export interface AgentMappingTable {
  id: string;
  label: string;
  fields: AgentMappingField[];
}

export interface AgentMappingTemplate {
  id: string;
  name: string;
  source: string;
  version: string;
  updatedAt: string;
  description: string;
  tables: AgentMappingTable[];
}

export const MAPPING_TEMPLATE_STORAGE_KEY = 'bon_agent_mapping_templates_v1';

interface TemplateSpec {
  id: string;
  name: string;
  source: string;
  version: string;
  updatedAt: string;
  description: string;
  mappedRatio: number;
  tableIds?: string[];
}

const templateSpecs: Record<string, TemplateSpec[]> = {
  financing: [
    { id: 'financing-standard', name: '融资管理标准模板', source: '融资管理台账模版.xlsx', version: '2026.08', updatedAt: '2026-08-08', description: '覆盖贷款、授信、还款计划和利率资料。', mappedRatio: 1 },
    { id: 'financing-ledger', name: '融资台账简版模板', source: '融资台账简版.xlsx', version: '2026.07', updatedAt: '2026-07-25', description: '保留融资台账和还款计划的常用字段。', mappedRatio: 0.92, tableIds: ['financingLedger', 'repaymentSchedule', 'lprHistory'] },
    { id: 'financing-legacy', name: '集团历史导入模板', source: '集团历史融资导入模板.xlsx', version: '2025.12', updatedAt: '2026-01-16', description: '兼容旧系统导出的融资字段命名。', mappedRatio: 0.84 }
  ],
  forecast: [
    { id: 'forecast-standard', name: '资金预测标准模板', source: '资金预测标准模板.xlsx', version: '2026.08', updatedAt: '2026-08-09', description: '覆盖余额、应收、应付、票据、授信及预测底表。', mappedRatio: 1 },
    { id: 'forecast-group', name: '集团资金日报模板', source: '集团资金日报.xlsx', version: '2026.07', updatedAt: '2026-07-29', description: '适合集团每日资金汇总和滚动预测。', mappedRatio: 0.95 },
    { id: 'forecast-legacy', name: '历史资金导入模板', source: '历史资金台账.xlsx', version: '2025.12', updatedAt: '2026-02-03', description: '兼容历史余额表和收付款计划字段。', mappedRatio: 0.87 }
  ],
  analysis: [
    { id: 'analysis-standard', name: '经营分析标准模板', source: '经营分析标准模板.xlsx', version: '2026.08', updatedAt: '2026-08-06', description: '覆盖利润、资产负债、现金流和预算指标。', mappedRatio: 1 },
    { id: 'analysis-management', name: '管理报表导入模板', source: '管理报表导入模板.xlsx', version: '2026.06', updatedAt: '2026-06-18', description: '面向月度经营报表的常用字段集合。', mappedRatio: 0.93 },
    { id: 'analysis-legacy', name: '旧版经营报表模板', source: '旧版经营报表.xlsx', version: '2025.11', updatedAt: '2026-01-20', description: '兼容旧版财务系统导出的列名。', mappedRatio: 0.82 }
  ],
  audit: [
    { id: 'audit-standard', name: '申请辅助审核标准模板', source: '申请审核标准模板.xlsx', version: '2026.08', updatedAt: '2026-08-05', description: '覆盖开户、变更、融资和预算申请要素。', mappedRatio: 1 },
    { id: 'audit-application', name: '融资申请专项模板', source: '融资申请专项模板.xlsx', version: '2026.07', updatedAt: '2026-07-22', description: '聚焦融资申请和授信审核字段。', mappedRatio: 0.94, tableIds: ['financingApplication', 'bankWhitelist'] },
    { id: 'audit-legacy', name: '历史审批导入模板', source: '历史审批材料.xlsx', version: '2025.12', updatedAt: '2026-02-12', description: '兼容历史审批材料的字段命名。', mappedRatio: 0.86 }
  ],
  reimburse: [
    { id: 'reimburse-standard', name: '发票报销标准模板', source: '发票报销标准模板.xlsx', version: '2026.08', updatedAt: '2026-08-01', description: '覆盖发票要素、支付记录和报销事项。', mappedRatio: 1 },
    { id: 'reimburse-legacy', name: '历史报销导入模板', source: '历史报销导入模板.xlsx', version: '2025.12', updatedAt: '2026-01-28', description: '兼容历史报销系统的字段命名。', mappedRatio: 0.88 }
  ]
};

type MappingTemplateStorage = Record<string, AgentMappingTemplate[]>;

function cloneTemplate(template: AgentMappingTemplate): AgentMappingTemplate {
  return {
    ...template,
    tables: template.tables.map(table => ({
      ...table,
      fields: table.fields.map(field => ({ ...field }))
    }))
  };
}

function storage(): Storage {
  return window.localStorage;
}

function readStoredTemplates(): MappingTemplateStorage {
  const raw = storage().getItem(MAPPING_TEMPLATE_STORAGE_KEY);
  if (!raw) return {};
  const parsed: unknown = JSON.parse(raw);
  if (!isRecord(parsed)) throw new Error('映射模板配置格式不正确');
  return parsed as MappingTemplateStorage;
}

function writeStoredTemplates(value: MappingTemplateStorage): void {
  storage().setItem(MAPPING_TEMPLATE_STORAGE_KEY, JSON.stringify(value, null, 2));
}

function baseTemplatesForAgent(agentKey: string): AgentMappingTemplate[] {
  const specs = templateSpecs[agentKey] || [{
    id: `${agentKey}-standard`,
    name: '业务标准模板',
    source: '业务标准模板.xlsx',
    version: '2026.08',
    updatedAt: '2026-08-01',
    description: '按当前 Agent 元数据定义的标准字段模板。',
    mappedRatio: 1
  }];
  return specs.map(spec => createTemplate(agentKey, spec));
}

function metadataTables(agentKey: string): MetadataTable[] {
  const agent = metadataRegistry.agent(agentKey);
  if (!agent) return [];
  if (agent.tables.length) return agent.tables;
  return (agent.tagGroups || []).map(group => ({
    id: group.tableId || group.name,
    label: group.name,
    fields: group.tags
  }));
}

function mappedForField(tableIndex: number, fieldIndex: number, ratio: number): boolean {
  if (ratio >= 1) return true;
  const bucket = ((tableIndex + 1) * 11 + fieldIndex * 7) % 100;
  return bucket < ratio * 100;
}

function createTemplate(agentKey: string, spec: TemplateSpec): AgentMappingTemplate {
  const tableIds = spec.tableIds ? new Set(spec.tableIds) : null;
  const tables = metadataTables(agentKey)
    .filter(table => !tableIds || tableIds.has(table.id))
    .map((table, tableIndex) => ({
      id: table.id,
      label: table.label,
      fields: table.fields.map((field: MetadataField, fieldIndex) => ({
        sourceLabel: field.label,
        targetKey: field.key,
        mapped: mappedForField(tableIndex, fieldIndex, spec.mappedRatio),
        requirement: (field.requirement === 'required' ? 'required' : 'optional') as AgentMappingField['requirement']
      }))
    }));

  return { ...spec, tables };
}

export function mappingTemplatesForAgent(agentKey: string): AgentMappingTemplate[] {
  const baseTemplates = baseTemplatesForAgent(agentKey);
  const stored = readStoredTemplates()[agentKey] || [];
  const baseIds = new Set(baseTemplates.map(template => template.id));
  const overrides = new Map(stored.filter(template => baseIds.has(template.id)).map(template => [template.id, template]));
  const customTemplates = stored.filter(template => !baseIds.has(template.id));
  return [
    ...baseTemplates.map(template => cloneTemplate(overrides.get(template.id) || template)),
    ...customTemplates.map(cloneTemplate)
  ];
}

export function isSystemMappingTemplate(agentKey: string, templateId: string): boolean {
  return baseTemplatesForAgent(agentKey).some(template => template.id === templateId);
}

export function saveMappingTemplate(agentKey: string, template: AgentMappingTemplate): void {
  const saved = readStoredTemplates();
  const templates = saved[agentKey] ? [...saved[agentKey]] : [];
  const index = templates.findIndex(item => item.id === template.id);
  const next = cloneTemplate({ ...template, updatedAt: new Date().toISOString().slice(0, 10) });
  if (index >= 0) templates[index] = next;
  else templates.push(next);
  writeStoredTemplates({ ...saved, [agentKey]: templates });
}

export function deleteMappingTemplate(agentKey: string, templateId: string): void {
  if (isSystemMappingTemplate(agentKey, templateId)) throw new Error('系统模板不能删除，请先复制为自定义模板');
  const saved = readStoredTemplates();
  writeStoredTemplates({
    ...saved,
    [agentKey]: (saved[agentKey] || []).filter(template => template.id !== templateId)
  });
}

export function resetMappingTemplate(agentKey: string, templateId: string): void {
  if (!isSystemMappingTemplate(agentKey, templateId)) throw new Error('只有系统模板可以恢复基线');
  const saved = readStoredTemplates();
  writeStoredTemplates({
    ...saved,
    [agentKey]: (saved[agentKey] || []).filter(template => template.id !== templateId)
  });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function mappingTemplateStats(template: AgentMappingTemplate) {
  const fields = template.tables.flatMap(table => table.fields);
  const mappedFields = fields.filter(field => field.mapped).length;
  const requiredFields = fields.filter(field => field.requirement === 'required');
  const optionalFields = fields.filter(field => field.requirement === 'optional');
  const requiredMappedFields = requiredFields.filter(field => field.mapped).length;
  const optionalMappedFields = optionalFields.filter(field => field.mapped).length;
  return {
    tableCount: template.tables.length,
    totalFields: fields.length,
    mappedFields,
    coverage: fields.length ? Math.round((mappedFields / fields.length) * 100) : 0,
    requiredFields: requiredFields.length,
    requiredMappedFields,
    requiredCoverage: requiredFields.length ? Math.round((requiredMappedFields / requiredFields.length) * 100) : 100,
    missingRequiredFields: requiredFields.length - requiredMappedFields,
    optionalFields: optionalFields.length,
    optionalMappedFields,
    optionalCoverage: optionalFields.length ? Math.round((optionalMappedFields / optionalFields.length) * 100) : 100,
    missingOptionalFields: optionalFields.length - optionalMappedFields,
    canRun: requiredFields.length === requiredMappedFields
  };
}

export function refreshMappingTemplateCoverage(template: AgentMappingTemplate) {
  return mappingTemplateStats(template);
}
