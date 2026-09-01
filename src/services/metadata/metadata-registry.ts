// 上传审阅元数据注册表：canonical JSON 是唯一数据源，兼容场景只保留最小补充定义。

import rawRegistry from '../../../public/data/agent-metadata-mapping.json';
import { isRecord, stringValue } from '../../utils/coerce';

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

export type MetadataTagCategory = 'core' | 'secondary' | 'external';

export interface MetadataTag extends MetadataField {
  displayLabel?: string;
  metadataRef?: string;
  /** 核心标签参与计算；次要标签只保留给后续前端展示。 */
  tagCategory?: MetadataTagCategory;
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

/**
 * 计算链路实际读取的字段。标签分类只在上传审阅 UI 使用，不改变 records 的字段键。
 * 未列入的已识别字段默认归入“次要标签”，避免把展示字段误送入计算口径。
 */
const CALCULATION_TAG_KEYS: Record<string, Set<string>> = {
  financing: new Set([
    'finEntity', 'loanBank', 'contractNo', 'financingType', 'contractAmount', 'loanAmount', 'currency',
    'financingFee', 'startDate', 'maturityDate', 'interestRate', 'paidPrincipal', 'paidInterest',
    'outstandingBalance', 'nextRepayDate', 'nextPrincipalAmount', 'nextInterestDate', 'nextInterestAmount',
    'financingStatus', 'overdueDays', 'overdueRate', 'overdueInterest', 'instrumentType', 'businessAmount',
    'businessAmountBase', 'outstandingBalanceBase', 'currentInterestRate', 'payableInterest',
    'creditBank', 'creditLimit', 'creditUsed', 'creditRemain', 'creditStart', 'creditEnd',
    'repaymentDate', 'principalAmount', 'interestAmount', 'totalAmount', 'lprTerm', 'lprValue',
    'effectiveDate', 'spreadBp', 'nextRepriceDate', 'guaranteeLimit', 'guaranteeUsed', 'guaranteeRemain',
    'instrumentNo', 'bondIssuer', 'bondShortName', 'remainingPrincipalBalance'
  ]),
  forecast: new Set([
    'balanceDate', 'accountName', 'usageMark', 'bookBalance', 'restrictedFund', 'availableBalance',
    'receivableAmount', 'expectedReceiveDate', 'payableAmount', 'plannedPayDate', 'payPriority',
    'billAmount', 'billMaturity', 'discountableBalance', 'creditLimit', 'creditUsed', 'approvedUndrawn',
    'creditEnd', 'date', 'expectedDate', 'flowType', 'flowDirection', 'detailItem', 'amount',
    'sourceTable', 'evidence', 'adjustable', 'arrivalDate', 'foreignAmount', 'exchangeRate',
    'localAmount', 'exchangeImpact', 'impactDirection'
  ]),
  analysis: new Set([
    'period', 'revenue', 'operatingCost', 'adminExpense', 'salesExpense', 'rdExpense', 'financeExpense',
    'nonOperatingIncome', 'nonOperatingExpense', 'incomeTaxExpense', 'netProfit', 'periodAmount',
    'costBehavior', 'openingBalance', 'endingBalance', 'monetaryFund', 'arBalance', 'inventory',
    'apBalance', 'shortTermLoan', 'dueWithinYearDebt', 'netAssets', 'currentAssets', 'fixedAsset',
    'fixedAssetOpening', 'nonCurrentAssets', 'totalAssets', 'currentLiabilities', 'nonCurrentLiabilities',
    'openingCash', 'opCashIn', 'opCashOut', 'opCashNet', 'capexCashOut', 'investingCashNet',
    'financingCashNet', 'exchangeImpact', 'endingCash', 'budgetAmount'
  ]),
  reimburse: new Set([
    'claimId', 'amount', 'category', 'invoiceNo', 'invoiceDate', 'invoiceAmount', 'paymentNo',
    'paymentDate', 'paymentAmount', 'attendees', 'hotelRate', 'contractFiled', 'budgetUsedPct',
    'rank', 'tripDestination', 'invoiceLocation', 'approvalStatus', 'menuItems', 'monthlyTotal',
    'monthlyCap', 'singleCap'
  ]),
  bill: new Set([
    'billType', 'billNo', 'amount', 'issueDate', 'dueDate', 'drawerName', 'payeeName', 'acceptorName',
    'receiveDate', 'bizOrderNo', 'status', 'handleMethod', 'discountDate', 'collectionDate', 'paidDate'
  ]),
  audit: new Set([
    'targetBank', 'accountType', 'directBankLink', 'openReason', 'hasSimilarAccount', 'noDirectLinkReason',
    'accountActionType', 'targetAccount', 'accountBalance', 'outstandingItems', 'debtSettled',
    'transferTargetAccount', 'accountActionReason', 'finAmount', 'finPurpose', 'finTerm', 'repaySource',
    'decisionNo', 'includedInBudget', 'externalApprovalNo', 'financingCost', 'fundingGap', 'debtAssetRatio',
    'consecutiveLossYears', 'opCashNet', 'netAssets', 'ebitdaCoverage', 'currentRatio', 'quickRatio',
    'budgetItem', 'budgetAmount', 'expenseStandard', 'threePublicRatio', 'performanceTarget',
    'historicalExecutionRate', 'investmentProject', 'investmentAmount', 'investmentTerm', 'expectedRoi',
    'filingNo', 'approvedDirection', 'benchmarkAmount', 'adjustmentItem', 'amountBefore', 'amountAfter',
    'adjustmentAmount', 'adjustmentRate', 'adjustmentReason', 'committeeDecisionNo', 'balancedAfterAdjustment',
    'bankName', 'bankLevel', 'validFrom', 'validTo', 'directLinkStatus'
  ])
};

function tagCategoryFor(target: string, field: MetadataField): MetadataTagCategory {
  const declared = String(field.tagCategory || '').trim();
  if (declared === 'core' || declared === 'secondary') return declared;
  return CALCULATION_TAG_KEYS[target]?.has(field.key) ? 'core' : 'secondary';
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
  label: '费用报销智审',
  page: '#/reimburse',
  analysisPage: '#/reimburse',
  // reimburseClaims 表：与 T11 单表预聚合示例（sheet「报销单」）及 parseReimburseClaims 消费键对齐。
  // 有表定义后 currentBusinessTableId/tableIdForSheet 才能返回 reimburseClaims，
  // mapping draft（bon_mapping_draft_v2_reimburse::reimburseClaims::...）才能被读取，
  // 确认写回 records 才使用业务键而非 field_N。
  tables: [
    {
      id: 'reimburseClaims',
      label: '报销单',
      acceptedSources: ['xlsx', 'xls', 'csv'],
      fields: [
        { order: 1, label: '报销单号', key: 'claimId', aliases: ['报销单号', '报销单编号', '单据编号'], type: 'string', requirement: 'required' },
        { order: 2, label: '报销人', key: 'person', aliases: ['报销人', '申请人', '报销人姓名'], type: 'string', requirement: 'required' },
        { order: 3, label: '部门', key: 'dept', aliases: ['部门', '所属部门', '报销部门'], type: 'string', requirement: 'required' },
        { order: 4, label: '报销事项', key: 'item', aliases: ['报销事项', '事项', '费用说明'], type: 'string', requirement: 'required' },
        { order: 5, label: '报销金额(元)', key: 'amount', aliases: ['报销金额', '报销金额(元)', '金额'], type: 'amount', requirement: 'required' },
        { order: 6, label: '费用类别', key: 'category', aliases: ['费用类别', '类别', '费用类型'], type: 'string', requirement: 'required' },
        { order: 7, label: '发票号码', key: 'invoiceNo', aliases: ['发票号码', '发票号', '票号'], type: 'string', requirement: 'optional' },
        { order: 8, label: '开票日期', key: 'invoiceDate', aliases: ['开票日期', '发票日期'], type: 'date', requirement: 'optional' },
        { order: 9, label: '销售方名称', key: 'sellerName', aliases: ['销售方名称', '销售方', '开票方'], type: 'string', requirement: 'optional' },
        { order: 10, label: '发票金额(元)', key: 'invoiceAmount', aliases: ['发票金额', '发票金额(元)', '价税合计'], type: 'amount', requirement: 'optional' },
        { order: 11, label: '支付单号', key: 'paymentNo', aliases: ['支付单号', '付款单号'], type: 'string', requirement: 'optional' },
        { order: 12, label: '支付日期', key: 'paymentDate', aliases: ['支付日期', '付款日期'], type: 'date', requirement: 'optional' },
        { order: 13, label: '收款方名称', key: 'payeeName', aliases: ['收款方名称', '收款方', '收款人'], type: 'string', requirement: 'optional' },
        { order: 14, label: '支付金额(元)', key: 'paymentAmount', aliases: ['支付金额', '支付金额(元)', '付款金额'], type: 'amount', requirement: 'optional' },
        { order: 15, label: '备注', key: 'note', aliases: ['备注', '说明', '报销说明'], type: 'string', requirement: 'optional' },
        { order: 16, label: '招待人数', key: 'attendees', aliases: ['招待人数', '用餐人数', '参加人数'], type: 'number', requirement: 'conditional' },
        { order: 17, label: '住宿单价', key: 'hotelRate', aliases: ['住宿单价', '住宿费/晚', '酒店单价'], type: 'amount', requirement: 'conditional' },
        { order: 18, label: '合同备案', key: 'contractFiled', aliases: ['合同备案', '合同是否备案'], type: 'boolean', requirement: 'conditional' },
        { order: 19, label: '预算执行率', key: 'budgetUsedPct', aliases: ['预算执行率', '预算使用率'], type: 'percentage', requirement: 'optional' },
        { order: 20, label: '职级', key: 'rank', aliases: ['职级', '人员级别'], type: 'string', requirement: 'optional' },
        { order: 21, label: '职级描述', key: 'rankLabel', aliases: ['职级描述', '人员级别描述'], type: 'string', requirement: 'optional' },
        { order: 22, label: '出差目的地', key: 'tripDestination', aliases: ['出差目的地', '出差地'], type: 'string', requirement: 'conditional' },
        { order: 23, label: '发票开具地', key: 'invoiceLocation', aliases: ['发票开具地', '发票所在地'], type: 'string', requirement: 'conditional' },
        { order: 24, label: '审批状态', key: 'approvalStatus', aliases: ['审批状态', '审批流程状态'], type: 'enum', requirement: 'optional', enumValues: ['已终结', '审批中'] },
        { order: 25, label: '审批发起人', key: 'approvalInitiator', aliases: ['审批发起人', '申请发起人'], type: 'string', requirement: 'optional' },
        { order: 26, label: '菜单项', key: 'menuItems', aliases: ['菜单项', '菜品明细'], type: 'string', requirement: 'conditional' },
        { order: 27, label: '月度累计报销', key: 'monthlyTotal', aliases: ['月度累计报销', '月累计报销金额'], type: 'amount', requirement: 'optional' },
        { order: 28, label: '月度上限', key: 'monthlyCap', aliases: ['月度上限', '月度限额'], type: 'amount', requirement: 'optional' },
        { order: 29, label: '单笔上限', key: 'singleCap', aliases: ['单笔上限', '单笔限额'], type: 'amount', requirement: 'optional' }
      ]
    },
    {
      // 电子发票影像：图片文件按扩展名匹配本表，元数据字段=发票提取要素（与 invoice-*.png 真实发票示例标签一致）
      id: 'reimburseInvoice',
      label: '电子发票',
      acceptedSources: ['jpg', 'jpeg', 'png', 'webp', 'bmp', 'gif'],
      fields: [
        { order: 1, label: '发票号码', key: 'invoiceNo', aliases: ['发票号码', '发票号', '票号'], type: 'string', requirement: 'required' },
        { order: 2, label: '开票日期', key: 'invoiceDate', aliases: ['开票日期', '发票日期'], type: 'date', requirement: 'required' },
        { order: 3, label: '发票金额(元)', key: 'invoiceAmount', aliases: ['发票金额', '发票金额(元)', '价税合计'], type: 'amount', requirement: 'required' },
        { order: 4, label: '销售方名称', key: 'sellerName', aliases: ['销售方名称', '销售方', '开票方'], type: 'string', requirement: 'required' },
        { order: 5, label: '乘车人', key: 'person', aliases: ['乘车人', '报销人', '购买方'], type: 'string', requirement: 'optional' },
        { order: 6, label: '乘车时间', key: 'rideTime', aliases: ['乘车时间', '行程时间', '出行时间'], type: 'string', requirement: 'optional' },
        { order: 7, label: '行程起点', key: 'rideFrom', aliases: ['行程起点', '起点', '上车点'], type: 'string', requirement: 'optional' },
        { order: 8, label: '行程终点', key: 'rideTo', aliases: ['行程终点', '终点', '下车点'], type: 'string', requirement: 'optional' },
        { order: 9, label: '报销事项', key: 'item', aliases: ['报销事项', '事项', '费用说明'], type: 'string', requirement: 'optional' },
        { order: 10, label: '备注', key: 'note', aliases: ['备注', '说明'], type: 'string', requirement: 'optional' }
      ]
    }
  ],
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
    tagCategory: tagCategoryFor(target, field),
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

/** 某表的可匹配别名集合（表自身字段 label + aliases + 全局别名映射）。 */
function tableAliasSet(target: string, tableId: string): Set<string> {
  const currentTable = table(target, tableId);
  if (!currentTable) return new Set();
  return new Set(
    currentTable.fields
      .flatMap(field => [field.label, ...(field.aliases || []), ...(FIELD_ALIAS_MAP[field.key] || [])])
      .map(normalizeAlias)
      .filter(Boolean)
  );
}

/**
 * 按列头集合推断业务表（financing 多 Sheet 入口：表头即表身份，不依赖 sheet 名/槽位）。
 * 统计每个候选表中「列头能匹配到该表字段别名」的数量，取匹配最多的表；
 * 规则：至少匹配 2 列才改判；与 fallback（默认表）分数相同或更少时保持 fallback，
 * 避免把列头与默认表高度重合的文件（本币/外币贷款表结构一致）误改判。
 */
function tableIdForColumns(target: string, columns: unknown[] = [], fallback = ''): string {
  const normalizedColumns = columns
    .map(value => normalizeAlias(value))
    .filter(Boolean);
  if (!normalizedColumns.length) return fallback;
  let best = '';
  let bestScore = 0;
  (agent(target)?.tables || []).forEach(table => {
    const aliases = tableAliasSet(target, table.id);
    const score = normalizedColumns.filter(column => aliases.has(column)).length;
    if (score > bestScore) {
      bestScore = score;
      best = table.id;
    }
  });
  if (bestScore < 2) return fallback;
  if (fallback) {
    const fallbackScore = normalizedColumns
      .filter(column => tableAliasSet(target, fallback).has(column))
      .length;
    if (bestScore <= fallbackScore) return fallback;
  }
  return best;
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
    label: stringValue(value.label),
    page: stringValue(value.page),
    commonFieldPolicy: stringValue(value.commonFieldPolicy),
    commonFields: normalizeFields(value.commonFields),
    commonDimensions: normalizeFields(value.commonDimensions),
    tables: normalizeTables(value.tables),
    uploadSlots: normalizeSlots(value.uploadSlots),
    sceneRouting: isRecord(value.sceneRouting)
      ? Object.fromEntries(Object.entries(value.sceneRouting).map(([key, item]) => [key, stringValue(item)]))
      : undefined
  };
}

function normalizeTables(value: unknown): MetadataTable[] {
  if (!Array.isArray(value)) return [];
  return value.filter(isRecord).map(item => ({
    ...item,
    id: stringValue(item.id),
    label: stringValue(item.label),
    templateSheet: stringValue(item.templateSheet) || undefined,
    acceptedSources: stringArray(item.acceptedSources),
    fields: normalizeFields(item.fields),
    auxiliary: typeof item.auxiliary === 'boolean' ? item.auxiliary : undefined,
    scenario: stringValue(item.scenario) || undefined
  }));
}

function normalizeFields(value: unknown): MetadataField[] {
  if (!Array.isArray(value)) return [];
  return value.filter(isRecord).map(item => ({
    ...item,
    label: stringValue(item.label),
    key: stringValue(item.key),
    type: stringValue(item.type) || undefined,
    requirement: stringValue(item.requirement) || undefined,
    aliases: stringArray(item.aliases),
    enumValues: Array.isArray(item.enumValues) ? item.enumValues : [],
    visible: typeof item.visible === 'boolean' ? item.visible : undefined,
    backendOnly: typeof item.backendOnly === 'boolean' ? item.backendOnly : undefined,
    source: stringValue(item.source) || undefined,
    note: stringValue(item.note) || undefined,
    templateNote: stringValue(item.templateNote) || undefined
  }));
}

function normalizeSlots(value: unknown): MetadataUploadSlot[] {
  if (!Array.isArray(value)) return [];
  return value.filter(isRecord).map(item => ({
    ...item,
    id: stringValue(item.id),
    label: stringValue(item.label),
    primaryTableId: item.primaryTableId == null ? null : stringValue(item.primaryTableId),
    relatedTableIds: stringArray(item.relatedTableIds)
  }));
}

function stringArray(value: unknown): string[] {
  return Array.isArray(value) ? value.map(stringValue).filter(Boolean) : [];
}

export const metadataRegistry = {
  ready: Promise.resolve(registry),
  get: compatibleAgent,
  agent,
  table,
  fieldsForTable,
  tagGroupsForTable,
  tableIdForSheet,
  tableIdForColumns,
  matchField,
  version: (): string => registry.version
};
