// 融资上传适配器：按来源将审阅结果合并到台账、合同记录或辅助资料。

import { agentData } from '../../domain/agent-data';
import { readJson, writeJson } from '../../utils/storage';
import { localFinancingRepository } from './local-financing-repository';

export interface UploadMapping {
  key?: string;
  label?: string;
  sourceHeader?: string;
  [key: string]: unknown;
}

export interface UploadField {
  key?: string;
  label?: string;
  value?: unknown;
  normalizedValue?: unknown;
  [key: string]: unknown;
}

export interface UploadFile {
  uploadId?: string;
  fileName?: string;
  name?: string;
  [key: string]: unknown;
}

export interface UploadDocument {
  documentId?: string;
  fileName?: string;
  [key: string]: unknown;
}

export interface UploadTable {
  tableId?: string;
  businessTableId?: string;
  records?: Array<Record<string, unknown>>;
  mappings?: UploadMapping[];
  [key: string]: unknown;
}

export interface FinancingUploadDataset {
  target?: string;
  version?: number;
  files?: UploadFile[];
  tables?: UploadTable[];
  documents?: UploadDocument[];
  remarks?: unknown[];
  extractions?: {
    fields?: UploadField[];
    [key: string]: unknown;
  };
  confirmedAt?: string;
  [key: string]: unknown;
}

export interface FinancingContractRecord extends Record<string, unknown> {
  financingBusinessNo: string;
  contractNo: string;
  finEntity: string;
  loanBank: string;
  financingType: string;
  loanAmount: number | '';
  currency: string;
  startDate: string;
  maturityDate: string;
  guaranteeType: string;
  interestRate: string;
  repaymentMethod: string;
  interestPaymentMethod: string;
  financingStatus: string;
  sourceDocumentId: string;
  sourceFileName: string;
}

export interface FinancingMergeResult {
  data: FinancingUploadDataset | null;
  record?: FinancingContractRecord;
  missing: string[];
  duplicate?: boolean;
}

export interface FinancingAuxiliaryData extends Record<string, unknown> {
  version: number;
  source: string;
  rows: Array<Record<string, unknown>>;
  documents: UploadDocument[];
  files?: UploadFile[];
  updatedAt: string;
}

const DATA_KEY = 'bon_review_confirmed_dataset_v2_financing';
const LEGACY_KEY = 'bon_review_confirmed_dataset_v1';
const AUXILIARY_KEYS: Record<string, string> = {
  lpr: 'bon_financing_lpr_v1',
  'report-template': 'bon_financing_report_template_v1'
};

function readDataset(key: string): FinancingUploadDataset | null {
  return normalizeDataset(readJson<unknown>(key, null));
}

function text(value: unknown): string {
  return String(value ?? '').trim();
}

function normalized(value: unknown): string {
  return text(value).replace(/[,，\s]/g, '');
}

function getField(fields: UploadField[], keys: string[], labels: string[] = []): string {
  const found = fields.find(field => (
    (field.key && keys.includes(field.key))
    || (field.label && labels.includes(field.label))
  ));
  return text(found?.normalizedValue || found?.value);
}

function toNumber(value: unknown): number | '' {
  const raw = normalized(value).replace(/[￥¥元万元亿元%]/g, '');
  const result = Number(raw);
  if (!Number.isFinite(result)) return '';
  if (/亿元/.test(text(value))) return result * 10000;
  if (/元/.test(text(value)) && !/万元/.test(text(value))) return result / 10000;
  return result;
}

export function readCurrentFinancingUpload(): FinancingUploadDataset | null {
  const repositorySnapshot = localFinancingRepository.loadCurrentSnapshot();
  const scoped = normalizeDataset(repositorySnapshot?.data) || readDataset(DATA_KEY);
  if (scoped?.target === 'financing' && !agentData.isSyntheticDataset(scoped)) return scoped;
  const legacy = readDataset(LEGACY_KEY);
  return legacy?.target === 'financing' && !agentData.isSyntheticDataset(legacy) ? legacy : null;
}

function tableId(table: UploadTable): string {
  return table.tableId || table.businessTableId || '';
}

function sourceMode(): string {
  const query = window.__UPLOAD_REVIEW_QUERY__ || window.location.search;
  return new URLSearchParams(query).get('source') || 'sheet';
}

function mergeTables(
  previous: FinancingUploadDataset | null,
  incoming: FinancingUploadDataset
): FinancingUploadDataset {
  const next: FinancingUploadDataset = {
    ...(previous || {}),
    target: 'financing',
    version: 3
  };
  const oldTables = previous?.tables || [];
  const newTables = incoming.tables || [];
  const replaceIds = new Set(newTables.map(tableId).filter(Boolean));
  const kept = oldTables.filter(table => !replaceIds.has(tableId(table)));
  next.tables = [...kept, ...newTables].map((table, tableIndex) => ({ tableIndex, ...table }));
  next.files = uniqueBy(
    [...(previous?.files || []), ...(incoming.files || [])],
    file => text(file.uploadId || file.fileName || file.name)
  );
  next.documents = uniqueBy(
    [...(previous?.documents || []), ...(incoming.documents || [])],
    document => text(document.documentId || document.fileName)
  );
  next.remarks = [...(previous?.remarks || []), ...(incoming.remarks || [])];
  next.extractions = {
    ...(previous?.extractions || {}),
    ...(incoming.extractions || {}),
    fields: [
      ...(previous?.extractions?.fields || []),
      ...(incoming.extractions?.fields || [])
    ]
  };
  next.confirmedAt = new Date().toISOString();
  return next;
}

export function contractFieldsToRecord(
  fields: UploadField[],
  documents: UploadDocument[] = []
): FinancingContractRecord {
  const record: FinancingContractRecord = {
    financingBusinessNo: getField(fields, ['financingBusinessNo'], ['融资业务编号']),
    contractNo: getField(fields, ['contractNo'], ['借款合同编号', '合同编号', '借款合同号']),
    finEntity: getField(fields, ['finEntity'], ['业务单位', '融资主体', '借款主体']),
    loanBank: getField(fields, ['loanBank'], ['金融机构名称', '贷款银行']),
    financingType: getField(fields, ['financingType'], ['融资类别']),
    loanAmount: toNumber(getField(fields, ['loanAmount'], ['业务金额', '借款合同金额', '融资金额'])),
    currency: getField(fields, ['currency'], ['业务币种', '币种']) || 'CNY',
    startDate: getField(fields, ['startDate'], ['业务起息日', '起始日', '放款日']),
    maturityDate: getField(fields, ['maturityDate'], ['业务到期日', '到期日']),
    guaranteeType: getField(fields, ['guaranteeType'], ['担保方式']),
    interestRate: getField(fields, ['interestRate'], ['利率(%)', '利率', '当前年化借款利率(%)']),
    repaymentMethod: getField(fields, ['repaymentMethod'], ['还款方式']),
    interestPaymentMethod: getField(fields, ['interestPaymentMethod'], ['付息方式']),
    financingStatus: '存续',
    sourceDocumentId: documents[0]?.documentId || '',
    sourceFileName: documents[0]?.fileName || ''
  };
  if (!record.financingBusinessNo) record.financingBusinessNo = record.contractNo;
  return record;
}

export function contractCompleteness(record: FinancingContractRecord): string[] {
  const required = ['contractNo', 'finEntity', 'loanBank', 'loanAmount', 'startDate', 'maturityDate', 'interestRate'];
  return required.filter(key => {
    const value = record[key];
    return value === '' || value == null || (typeof value === 'number' && Number.isNaN(value));
  });
}

function appendContractRecord(
  previous: FinancingUploadDataset | null,
  incoming: FinancingUploadDataset
): FinancingMergeResult {
  const record = contractFieldsToRecord(
    incoming.extractions?.fields || [],
    incoming.documents || []
  );
  const missing = contractCompleteness(record);
  if (missing.length) return { data: null, record, missing };

  const old = previous || emptyDataset();
  const tables = old.tables || [];
  const ledger = tables.find(table => tableId(table) === 'financingLedger');
  const nextLedger: UploadTable = ledger
    ? { ...ledger, records: [...(ledger.records || [])] }
    : { tableId: 'financingLedger', records: [] };
  const records = nextLedger.records || [];
  const duplicateIndex = records.findIndex(item => (
    item.contractNo
    && item.contractNo === record.contractNo
    && item.finEntity === record.finEntity
  ));
  if (duplicateIndex >= 0) records[duplicateIndex] = { ...records[duplicateIndex], ...record };
  else records.push(record);
  nextLedger.records = records;

  return {
    data: mergeTables(old, { ...incoming, tables: [nextLedger] }),
    record,
    missing,
    duplicate: duplicateIndex >= 0
  };
}

export function saveMergedFinancingData(
  incomingValue: unknown,
  mode = sourceMode(),
  previousOverride?: FinancingUploadDataset | null
): FinancingMergeResult {
  const incoming = normalizeDataset(incomingValue) || emptyDataset();
  const previous = previousOverride === undefined
    ? readCurrentFinancingUpload()
    : previousOverride;
  let result: FinancingMergeResult;
  if (mode === 'contract' && !(incoming.tables || []).length) {
    result = appendContractRecord(previous, incoming);
  } else if (mode === 'other' && !(incoming.tables || []).length) {
    result = { data: mergeTables(previous, { ...incoming, tables: [] }), missing: [] };
  } else {
    result = { data: mergeTables(previous, incoming), missing: [] };
  }

  if (result.data) {
    localFinancingRepository.saveSnapshot(result.data as Record<string, unknown>);
  } else if (previous) {
    localFinancingRepository.saveSnapshot(previous as Record<string, unknown>);
  }
  return result;
}

export function readFinancingAuxiliary(source: string): FinancingAuxiliaryData | null {
  const key = AUXILIARY_KEYS[source];
  if (!key) return null;
  const value = readJson<unknown>(key, null);
  if (!isRecord(value)) return null;
  return {
    ...value,
    version: typeof value.version === 'number' ? value.version : 1,
    source: text(value.source) || source,
    rows: Array.isArray(value.rows) ? value.rows.filter(isRecord) : [],
    documents: Array.isArray(value.documents)
      ? value.documents.filter(isRecord).map(document => ({ ...document }))
      : [],
    files: Array.isArray(value.files)
      ? value.files.filter(isRecord).map(file => ({ ...file }))
      : [],
    updatedAt: text(value.updatedAt)
  };
}

export function saveFinancingAuxiliary(
  source: string,
  incomingValue: unknown
): FinancingAuxiliaryData | null {
  const key = AUXILIARY_KEYS[source];
  if (!key) return null;
  const incoming = normalizeDataset(incomingValue) || emptyDataset();
  const previous = readFinancingAuxiliary(source) || {
    version: 1,
    source,
    rows: [],
    documents: [],
    files: [],
    updatedAt: ''
  };
  const next: FinancingAuxiliaryData = {
    ...previous,
    source,
    updatedAt: new Date().toISOString(),
    documents: uniqueBy(
      [...previous.documents, ...(incoming.documents || [])],
      document => text(document.documentId || document.fileName)
    ),
    files: [...(previous.files || []), ...(incoming.files || [])]
  };

  if (source === 'lpr') {
    const rows = buildLprRows(incoming);
    if (rows.length) next.rows = [...previous.rows, ...rows];
  } else if (source === 'report-template') {
    next.template = {
      name: incoming.files?.[0]?.fileName
        || incoming.documents?.[0]?.fileName
        || '融资分析报告模板',
      files: incoming.files || [],
      documents: incoming.documents || [],
      extractions: incoming.extractions || { fields: [] }
    };
  }
  writeJson(key, next);
  return next;
}

function buildLprRows(incoming: FinancingUploadDataset): Array<Record<string, unknown>> {
  const rows: Array<Record<string, unknown>> = [];
  (incoming.tables || [])
    .filter(table => tableId(table) === 'lprHistory')
    .forEach(table => {
      (table.records || []).forEach(record => {
        const mappings = table.mappings || [];
        const findMapping = (patterns: RegExp[]): UploadMapping | undefined => mappings.find(mapping => {
          const value = normalizeHeader(mapping.label || mapping.sourceHeader || mapping.key);
          return patterns.some(pattern => pattern.test(value));
        });
        const dateMapping = findMapping([/生效/, /发布日期/, /执行日期/, /起始日/, /日期/]);
        const oneYearMapping = findMapping([/1年期/, /1y/, /一年期/]);
        const fiveYearMapping = findMapping([/5年期/, /5y/, /五年期/]);
        const term = fieldValue(record, mappings, ['lprTerm'], ['LPR期限', '期限品种', '1年期/5年期']);
        const valueText = fieldValue(record, mappings, ['lprValue'], ['LPR利率值', 'LPR', '基准利率', '报价利率']);
        const effectiveDate = fieldValue(record, mappings, ['effectiveDate'], ['生效日期', '发布日期', '执行日期'])
          || mappingValue(record, dateMapping);
        const spreadBp = fieldValue(record, mappings, ['spreadBp'], ['浮动点差', '加点', '减点', 'BP']);
        const nextRepriceDate = fieldValue(record, mappings, ['nextRepriceDate'], ['下次重定价日', '重定价日期', '利率调整日']);
        if (oneYearMapping || fiveYearMapping) {
          if (oneYearMapping) rows.push(lprRow('1年期', mappingValue(record, oneYearMapping), effectiveDate));
          if (fiveYearMapping) rows.push(lprRow('5年期以上', mappingValue(record, fiveYearMapping), effectiveDate));
        } else if (term || valueText || effectiveDate) {
          rows.push({
            term,
            value: numberValue(valueText),
            valueText,
            effectiveDate,
            spreadBp: numberValue(spreadBp),
            nextRepriceDate
          });
        }
      });
    });

  const fields = incoming.extractions?.fields || [];
  if (!rows.length && fields.length) {
    const findField = (keys: string[], pattern: RegExp): UploadField | undefined => fields.find(field => (
      (field.key && keys.includes(field.key)) || pattern.test(text(field.label))
    ));
    const termField = findField(['lprTerm'], /LPR期限|期限品种/);
    const valueField = findField(['lprValue'], /LPR利率|基准利率|报价利率/);
    const dateField = findField(['effectiveDate'], /生效日期|发布日期|执行日期/);
    if (termField || valueField || dateField) {
      const valueText = text(valueField?.normalizedValue || valueField?.value);
      rows.push({
        term: text(termField?.normalizedValue || termField?.value),
        value: numberValue(valueText),
        valueText,
        effectiveDate: text(dateField?.normalizedValue || dateField?.value)
      });
    }
  }
  return rows;
}

function fieldValue(
  record: Record<string, unknown>,
  mappings: UploadMapping[],
  keys: string[],
  labels: string[] = []
): string {
  const mapping = mappings.find(item => (
    (item.key && keys.includes(item.key))
    || (item.label && labels.includes(item.label))
    || (item.sourceHeader && labels.includes(item.sourceHeader))
  ));
  return mappingValue(record, mapping);
}

function mappingValue(record: Record<string, unknown>, mapping?: UploadMapping): string {
  if (!mapping) return '';
  return text(
    (mapping.key ? record[mapping.key] : undefined)
    ?? (mapping.sourceHeader ? record[mapping.sourceHeader] : undefined)
  );
}

function lprRow(term: string, valueText: string, effectiveDate: string): Record<string, unknown> {
  return { term, value: numberValue(valueText), valueText, effectiveDate };
}

function numberValue(value: unknown): number | null {
  const result = Number(text(value).replace(/[,，\s%]/g, ''));
  return Number.isFinite(result) ? result : null;
}

function normalizeHeader(value: unknown): string {
  return text(value).replace(/[\s_（）()]/g, '').toLowerCase();
}

function emptyDataset(): FinancingUploadDataset {
  return {
    target: 'financing',
    version: 3,
    tables: [],
    files: [],
    documents: [],
    remarks: [],
    extractions: { fields: [] }
  };
}

function normalizeDataset(value: unknown): FinancingUploadDataset | null {
  if (!isRecord(value)) return null;
  return {
    ...value,
    target: text(value.target),
    version: typeof value.version === 'number' ? value.version : undefined,
    files: normalizeRecords<UploadFile>(value.files),
    tables: normalizeTables(value.tables),
    documents: normalizeRecords<UploadDocument>(value.documents),
    remarks: Array.isArray(value.remarks) ? value.remarks : [],
    extractions: normalizeExtractions(value.extractions),
    confirmedAt: text(value.confirmedAt)
  };
}

function normalizeTables(value: unknown): UploadTable[] {
  if (!Array.isArray(value)) return [];
  return value.filter(isRecord).map(table => ({
    ...table,
    tableId: text(table.tableId),
    businessTableId: text(table.businessTableId),
    records: Array.isArray(table.records) ? table.records.filter(isRecord) : [],
    mappings: Array.isArray(table.mappings)
      ? table.mappings.filter(isRecord).map(mapping => ({ ...mapping }))
      : []
  }));
}

function normalizeExtractions(value: unknown): FinancingUploadDataset['extractions'] {
  if (!isRecord(value)) return { fields: [] };
  return {
    ...value,
    fields: Array.isArray(value.fields)
      ? value.fields.filter(isRecord).map(field => ({ ...field }))
      : []
  };
}

function normalizeRecords<T extends Record<string, unknown>>(value: unknown): T[] {
  return Array.isArray(value)
    ? value.filter(isRecord).map(item => ({ ...item }) as T)
    : [];
}

function uniqueBy<T>(items: T[], keyOf: (item: T) => string): T[] {
  const seen = new Set<string>();
  return items.filter(item => {
    const key = keyOf(item);
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export const financingUpload = {
  readCurrent: readCurrentFinancingUpload,
  readAuxiliary: readFinancingAuxiliary,
  contractFieldsToRecord,
  contractCompleteness,
  saveMergedData: saveMergedFinancingData,
  saveAuxiliary: saveFinancingAuxiliary
};
