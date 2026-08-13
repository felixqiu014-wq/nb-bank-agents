// 上传审阅元数据注册表：canonical JSON 是唯一数据源，兼容场景只保留最小补充定义。

import rawRegistry from '../../../public/data/agent-metadata-mapping.json';

export interface MetadataField extends Record<string, unknown> {
  label: string;
  key: string;
  type?: string;
  requirement?: string;
  aliases?: string[];
  enumValues?: unknown[];
  visible?: boolean;
  backendOnly?: boolean;
  source?: string;
  scope?: 'table' | 'common';
  tableId?: string;
  note?: string;
  templateNote?: string;
}

export interface MetadataTable extends Record<string, unknown> {
  id: string;
  label: string;
  templateSheet?: string;
  acceptedSources?: string[];
  fields: MetadataField[];
  auxiliary?: boolean;
  scenario?: string;
}

export interface MetadataUploadSlot extends Record<string, unknown> {
  id: string;
  label: string;
  primaryTableId?: string | null;
  relatedTableIds?: string[];
}

export interface MetadataTag extends MetadataField {
  displayLabel?: string;
  metadataRef?: string;
}

export interface MetadataTagGroup {
  name: string;
  tableId?: string;
  tags: MetadataTag[];
}

export interface MetadataAgent extends Record<string, unknown> {
  label: string;
  page?: string;
  analysisPage?: string;
  commonFieldPolicy?: string;
  commonFields?: MetadataField[];
  commonDimensions?: MetadataField[];
  tables: MetadataTable[];
  uploadSlots?: MetadataUploadSlot[];
  sceneRouting?: Record<string, string>;
  tagGroups?: MetadataTagGroup[];
  packageSlots?: string[][];
  ledgerHeaders?: string[];
}

interface MetadataRegistryData {
  version: string;
  agents: Record<string, MetadataAgent>;
}

const FIELD_ALIAS_MAP: Record<string, string[]> = {
  creditBank: ['授信银行', '授信银行名称', '授信机构名称'],
  creditEntity: ['授信主体', '被授信方', '授信单位名称'],
  creditLimit: ['授信总额度', '总授信额度'],
  creditStart: ['授信生效日', '生效日', '授信起始日期'],
  creditEnd: ['授信失效日', '失效日', '授信到期日期'],
  loanBank: ['贷款银行', '借款银行', '放款银行'],
  contractNo: ['合同编号', '借款合同号'],
  contractAmount: ['合同金额', '贷款合同金额'],
  loanAmount: ['贷款金额', '融资金额'],
  startDate: ['起始日', '起息日', '业务起始日'],
  maturityDate: ['到期日', '业务到期日'],
  interestRate: ['利率', '年化利率', '借款利率'],
  financingPurpose: ['融资用途', '资金用途', '借款用途'],
  repaySource: ['还款来源', '还款资金来源', '偿债来源'],
  currency: ['授信币种', '业务币种', '币别'],
  applicationNo: ['申请编号', '申请单号'],
  applicationDate: ['申请日期', '申请时间'],
  applyUnit: ['申请单位', '申报单位'],
  applyDepartment: ['申请部门', '经办部门'],
  handlerContact: ['联系电话', '联系人电话', '联系方式']
};

const reimburseAgent: MetadataAgent = {
  label: '发票报销',
  page: '发票报销.html',
  analysisPage: '发票报销.html',
  tables: [],
  ledgerHeaders: ['发票号码', '开票日期', '发票类型', '销售方名称', '不含税金额', '税额', '价税合计'],
  tagGroups: [
    {
      name: '发票要素',
      tags: [
        ['发票号码', 'invoiceNo'], ['发票代码', 'invoiceCode'], ['开票日期', 'invoiceDate'],
        ['发票类型', 'invoiceType'], ['销售方名称', 'sellerName'], ['购买方名称', 'buyerName'],
        ['不含税金额', 'netAmount'], ['税额', 'taxAmount'], ['价税合计', 'totalAmount']
      ].map(([label, key]) => ({ label, key }))
    },
    {
      name: '支付记录',
      tags: [
        ['支付单号', 'paymentNo'], ['支付日期', 'paymentDate'], ['付款账户', 'payerAccount'],
        ['收款方名称', 'payeeName'], ['支付金额', 'paymentAmount'], ['支付方式', 'paymentMethod']
      ].map(([label, key]) => ({ label, key }))
    }
  ]
};

const registry = normalizeRegistry(rawRegistry);

function agent(target: string): MetadataAgent | null {
  return registry.agents[target] || (target === 'reimburse' ? reimburseAgent : null);
}

function table(target: string, tableId: string): MetadataTable | null {
  return agent(target)?.tables.find(item => item.id === tableId) || null;
}

function fieldsForTable(target: string, tableId: string): MetadataField[] {
  const currentAgent = agent(target);
  const currentTable = table(target, tableId);
  if (!currentAgent || !currentTable) return [];

  const ownFields = currentTable.fields.map(field => ({
    ...field,
    scope: 'table' as const,
    tableId
  }));
  const useCommon = [
    'prepend-to-each-table',
    'prepend-to-scene-table-except-context',
    'separate-fallback-group'
  ].includes(currentAgent.commonFieldPolicy || '');
  if (!useCommon) return ownFields;
  if (
    currentAgent.commonFieldPolicy === 'prepend-to-scene-table-except-context'
    && !currentTable.scenario
  ) return ownFields;

  const ownKeys = new Set(ownFields.map(field => field.key));
  const commonFields = [
    ...(currentAgent.commonFields || []),
    ...(currentAgent.commonDimensions || [])
  ]
    .filter(field => field.source !== 'context' && !ownKeys.has(field.key))
    .map(field => ({ ...field, scope: 'common' as const, tableId }));
  return [...ownFields, ...commonFields];
}

function tagGroupsForTable(target: string, tableId: string): MetadataTagGroup[] {
  const currentTable = table(target, tableId);
  if (!currentTable) return agent(target)?.tagGroups || [];
  const fields = fieldsForTable(target, tableId);
  const labelCounts = new Map<string, number>();
  fields.forEach(field => labelCounts.set(field.label, (labelCounts.get(field.label) || 0) + 1));

  const toTag = (field: MetadataField): MetadataTag => ({
    ...field,
    displayLabel: (labelCounts.get(field.label) || 0) > 1
      ? `${field.label}（${field.visible === false || field.backendOnly ? '后台' : '台账'}）`
      : field.label,
    metadataRef: `${target}:${tableId}:${field.key}`,
    aliases: aliasesOf(field),
    enumValues: field.enumValues || [],
    visible: field.visible !== false,
    backendOnly: field.backendOnly === true,
    note: field.note || field.templateNote || ''
  });

  const tableFields = fields.filter(field => field.scope === 'table');
  const commonFields = fields.filter(field => field.scope === 'common');
  const groups: MetadataTagGroup[] = [{
    name: currentTable.label,
    tableId,
    tags: tableFields.map(toTag)
  }];
  if (commonFields.length) {
    groups.push({ name: '通用字段', tableId, tags: commonFields.map(toTag) });
  }
  return groups;
}

function tableIdForSheet(target: string, sheetName: string, fallback = ''): string {
  const normalized = normalizeAlias(sheetName);
  const currentTable = agent(target)?.tables.find(item => (
    normalizeAlias(item.templateSheet || item.label) === normalized
  ));
  return currentTable?.id || fallback;
}

function matchField(target: string, tableId: string, sourceHeader: string): MetadataField | null {
  const normalized = normalizeAlias(sourceHeader);
  if (!normalized) return null;
  const matches = fieldsForTable(target, tableId)
    .map(field => {
      const names = [field.label, ...aliasesOf(field)];
      const exactLabel = normalizeAlias(field.label) === normalized;
      const aliasMatch = names.some(name => normalizeAlias(name) === normalized);
      const suffixMatch = !aliasMatch && names.some(name => {
        const candidate = normalizeAlias(name);
        return candidate
          && stripDateSuffix(candidate) === stripDateSuffix(normalized)
          && candidate !== normalized;
      });
      if (!aliasMatch && !suffixMatch) return null;
      const visibilityScore = field.visible === false || field.backendOnly ? 0 : 1;
      return {
        field,
        score: (exactLabel ? 3 : field.scope === 'table' ? 2 : 1) + visibilityScore
      };
    })
    .filter((item): item is { field: MetadataField; score: number } => Boolean(item))
    .sort((left, right) => right.score - left.score);
  if (!matches.length) return null;
  const top = matches[0];
  const conflict = matches.some(item => (
    item.score === top.score && item.field.key !== top.field.key
  ));
  return conflict ? null : top.field;
}

function compatibleAgent(target: string): MetadataAgent | null {
  const currentAgent = agent(target);
  if (!currentAgent) return null;
  const packageSlots = (currentAgent.uploadSlots || []).map((slot, index) => {
    const currentTable = slot.primaryTableId ? table(target, slot.primaryTableId) : null;
    const accepted = currentTable?.acceptedSources?.join(' / ') || 'PDF / Word / Excel';
    return [
      String(index + 1).padStart(2, '0'),
      slot.label,
      currentTable?.label || '补充业务资料',
      accepted
    ];
  });
  return {
    ...currentAgent,
    analysisPage: currentAgent.page || currentAgent.analysisPage || '',
    packageSlots: packageSlots.length ? packageSlots : currentAgent.packageSlots,
    tagGroups: target === 'financing'
      ? currentAgent.tables
        .filter(item => item.templateSheet || !item.auxiliary)
        .map(item => tagGroupsForTable(target, item.id)[0])
        .filter((group): group is MetadataTagGroup => Boolean(group))
      : currentAgent.tagGroups
  };
}

function aliasesOf(field: MetadataField): string[] {
  return [...(field.aliases || []), ...(FIELD_ALIAS_MAP[field.key] || [])];
}

function normalizeAlias(value: unknown): string {
  return String(value || '').toLowerCase().replace(/[\s_/（）()\-—:：]+/g, '');
}

function stripDateSuffix(value: string): string {
  return value.replace(/(日|日期)$/, '');
}

function normalizeRegistry(value: unknown): MetadataRegistryData {
  if (!isRecord(value)) return { version: 'unknown', agents: {} };
  const agents: Record<string, MetadataAgent> = {};
  if (isRecord(value.agents)) {
    Object.entries(value.agents).forEach(([key, rawAgent]) => {
      const normalized = normalizeAgent(rawAgent);
      if (normalized) agents[key] = normalized;
    });
  }
  return {
    version: typeof value.version === 'string' ? value.version : 'unknown',
    agents
  };
}

function normalizeAgent(value: unknown): MetadataAgent | null {
  if (!isRecord(value)) return null;
  return {
    ...value,
    label: text(value.label),
    page: text(value.page),
    commonFieldPolicy: text(value.commonFieldPolicy),
    commonFields: normalizeFields(value.commonFields),
    commonDimensions: normalizeFields(value.commonDimensions),
    tables: normalizeTables(value.tables),
    uploadSlots: normalizeSlots(value.uploadSlots),
    sceneRouting: isRecord(value.sceneRouting)
      ? Object.fromEntries(Object.entries(value.sceneRouting).map(([key, item]) => [key, text(item)]))
      : undefined
  };
}

function normalizeTables(value: unknown): MetadataTable[] {
  if (!Array.isArray(value)) return [];
  return value.filter(isRecord).map(item => ({
    ...item,
    id: text(item.id),
    label: text(item.label),
    templateSheet: text(item.templateSheet) || undefined,
    acceptedSources: stringArray(item.acceptedSources),
    fields: normalizeFields(item.fields),
    auxiliary: typeof item.auxiliary === 'boolean' ? item.auxiliary : undefined,
    scenario: text(item.scenario) || undefined
  }));
}

function normalizeFields(value: unknown): MetadataField[] {
  if (!Array.isArray(value)) return [];
  return value.filter(isRecord).map(item => ({
    ...item,
    label: text(item.label),
    key: text(item.key),
    type: text(item.type) || undefined,
    requirement: text(item.requirement) || undefined,
    aliases: stringArray(item.aliases),
    enumValues: Array.isArray(item.enumValues) ? item.enumValues : [],
    visible: typeof item.visible === 'boolean' ? item.visible : undefined,
    backendOnly: typeof item.backendOnly === 'boolean' ? item.backendOnly : undefined,
    source: text(item.source) || undefined,
    note: text(item.note) || undefined,
    templateNote: text(item.templateNote) || undefined
  }));
}

function normalizeSlots(value: unknown): MetadataUploadSlot[] {
  if (!Array.isArray(value)) return [];
  return value.filter(isRecord).map(item => ({
    ...item,
    id: text(item.id),
    label: text(item.label),
    primaryTableId: item.primaryTableId == null ? null : text(item.primaryTableId),
    relatedTableIds: stringArray(item.relatedTableIds)
  }));
}

function stringArray(value: unknown): string[] {
  return Array.isArray(value) ? value.map(text).filter(Boolean) : [];
}

function text(value: unknown): string {
  return typeof value === 'string' ? value : value == null ? '' : String(value);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export const metadataRegistry = {
  ready: Promise.resolve(registry),
  get: compatibleAgent,
  agent,
  table,
  fieldsForTable,
  tagGroupsForTable,
  tableIdForSheet,
  matchField,
  version: (): string => registry.version
};
