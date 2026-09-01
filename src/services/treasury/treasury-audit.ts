// 司库核对 · 数据审核领域层：合同数据报送校验规则、文件解析与审核结果模型。
// 纯函数 + localStorage 持久化，不依赖 Vue / DOM，可直接单元测试。
// 规则口径来自《司库审核系统 V1.2》原型：文件命名、19 个合同标准字段、
// 必填/日期/数值/枚举/币种/长度六类校验。

/* ---------- 合同标准字段（报送规范） ---------- */

export interface ContractField {
  no: number;
  name: string;
  code: string;
  type: '文本' | '日期' | '数值';
  len: string;
  required: boolean;
  /** 强校验字段：问题记为不通过；弱校验记为警告。 */
  strong: boolean;
  desc: string;
}

export const CONTRACT_FIELDS: ContractField[] = [
  { no: 1, name: '所属集团编码', code: 'COMCODE', type: '文本', len: '18', required: true, strong: true, desc: '所属中央企业集团的18位全国统一社会信用代码' },
  { no: 2, name: '所属集团名称', code: 'COMNAME', type: '文本', len: '100', required: true, strong: true, desc: '全国统一社会信用代码证书上的机构名称' },
  { no: 3, name: '本方单位编码', code: 'ACNTMCODE', type: '文本', len: '18', required: true, strong: true, desc: '开户单位的18位全国统一社会信用代码' },
  { no: 4, name: '本方单位名称', code: 'ACNTMNAME', type: '文本', len: '128', required: true, strong: true, desc: '开户单位的全国统一社会信用代码证书上的机构名称' },
  { no: 5, name: '对方单位名称', code: 'OPPOSITE_COMPNAY', type: '文本', len: '512', required: true, strong: true, desc: '合同交易方单位全称' },
  { no: 6, name: '对方单位税号', code: 'OPPOSITE_COMPNAYCODE', type: '文本', len: '18', required: true, strong: true, desc: '对方单位的18位全国统一社会信用代码' },
  { no: 7, name: '合同编号', code: 'CONTRACT_CODE', type: '文本', len: '128', required: true, strong: true, desc: '合同在业务系统的唯一编码' },
  { no: 8, name: '合同名称', code: 'CONTRACT_NAME', type: '文本', len: '512', required: true, strong: true, desc: '合同名称' },
  { no: 9, name: '合同类型', code: 'CONTRACT_TYPE', type: '文本', len: '3', required: true, strong: false, desc: 'N01-N09、N99' },
  { no: 10, name: '合同标的物', code: 'CONTRACT_SUBJECT', type: '文本', len: '512', required: true, strong: false, desc: '合同标的物名称' },
  { no: 11, name: '结算类型', code: 'BILLING_TYPE', type: '文本', len: '3', required: true, strong: true, desc: 'N01收款/N02付款/N03无收无支' },
  { no: 12, name: '签订日期', code: 'SIGN_DATE', type: '日期', len: '10', required: true, strong: true, desc: 'YYYY-MM-DD格式，不允许9999-12-31' },
  { no: 13, name: '起始日期', code: 'START_DATE', type: '日期', len: '10', required: true, strong: true, desc: 'YYYY-MM-DD格式，不允许9999-12-31' },
  { no: 14, name: '终止日期', code: 'END_DATE', type: '日期', len: '10', required: true, strong: false, desc: 'YYYY-MM-DD格式，无限期填9999-12-31' },
  { no: 15, name: '是否框架合同', code: 'FRAMEWORK_CONTRACT', type: '文本', len: '3', required: true, strong: true, desc: 'T00非框架/T01框架' },
  { no: 16, name: '合同总金额', code: 'CONTRACT_AMOUNT', type: '数值', len: '18,2', required: true, strong: true, desc: '保留小数点后两位，无特殊字符' },
  { no: 17, name: '已结算金额', code: 'SETTLEMENT_AMOUNT', type: '数值', len: '18,2', required: true, strong: false, desc: '保留小数点后两位，无特殊字符' },
  { no: 18, name: '币种', code: 'CURRENCTCODE', type: '文本', len: '3', required: true, strong: true, desc: 'GB/T 12406标准三位字母型代码，大写' },
  { no: 19, name: '数据日期', code: 'DAYIDX', type: '日期', len: '10', required: true, strong: false, desc: 'YYYY-MM-DD格式，不允许9999-12-31' }
];

export const CONTRACT_TYPE_MAP: Record<string, string> = {
  N01: '采购合同', N02: '销售合同', N03: '服务合同', N04: '工程合同', N05: '租赁合同',
  N06: '融资合同', N07: '劳动合同', N08: '委托合同', N09: '借款合同', N99: '其他'
};
export const BILLING_TYPE_MAP: Record<string, string> = { N01: '收款', N02: '付款', N03: '无收无支' };
export const FRAMEWORK_MAP: Record<string, string> = { T00: '非框架合同', T01: '框架合同' };
export const CURRENCY_LIST = ['CNY', 'USD', 'EUR', 'HKD', 'GBP', 'JPY', 'AUD', 'CAD', 'CHF', 'SGD', 'KRW', 'NZD', 'SEK', 'NOK', 'DKK', 'MOP', 'TWD'];

/** 文件命名规范：央企序号_企业全称_表名_序号_日期.csv */
export const FILE_NAMING_RULE = '央企序号_企业全称_表名_序号_日期.csv';
export const MAX_FILE_SIZE = 50 * 1024 * 1024;

/* ---------- 类型模型 ---------- */

export interface CsvRow {
  /** CSV 中的行号（表头为第 1 行，数据从第 2 行起）。 */
  lineNo: number;
  data: string[];
}

export interface AuditIssue {
  type: 'fail' | 'warn';
  msg: string;
  /** 0 表示文件级问题，其余为 CSV 行号。 */
  line: number;
  field?: string;
}

export interface FileNameCheck {
  pass: boolean;
  errors: string[];
  parsed?: {
    corpCode: string;
    corpName: string;
    tableName: string;
    fileSeq: string;
    dateStr: string;
  };
}

export interface FileValidation {
  issues: AuditIssue[];
  failCount: number;
  warnCount: number;
  passRows: number;
  failRows: number;
  totalRows: number;
  /** 得分 = 通过行数 / 总行数 × 100，保留 1 位小数。 */
  score: number;
  summary: string;
  fileCheck: FileNameCheck;
}

export interface AuditData {
  fileName: string;
  headers: string[];
  rows: CsvRow[];
  totalRows: number;
  validation: FileValidation;
}

export interface FieldMatchItem {
  field: ContractField;
  matched: boolean;
  sourceHeader: string | null;
  sourceIdx: number;
  matchType: 'code' | 'name' | null;
}

export interface FieldMatchResult {
  results: FieldMatchItem[];
  matchedCount: number;
  totalCount: number;
  unmatchedCount: number;
  unmatchedRequired: FieldMatchItem[];
  allRequiredMatched: boolean;
}

/** 单行审核结论（详情表附加三列）。 */
export interface RowResult {
  hasFail: boolean;
  reasons: string;
  sug: string;
}

export interface FieldSuggestion {
  field: string;
  count: number;
  suggestion: string;
}

export type AuditRecordStatus = '已完成' | '审核中';

export interface AuditRecord {
  id: string;
  fileName: string;
  tableName: string;
  corpCode: string;
  corpName: string;
  /** YYYY-MM-DD */
  submitDate: string;
  uploadTime: string;
  totalRows: number;
  passRows: number;
  failRows: number;
  score: number | null;
  status: AuditRecordStatus;
  operator: string;
  /** 本系统内创建的记录内嵌明细数据；历史 mock 记录为空时回退到示例明细。 */
  detail?: {
    headers: string[];
    rows: CsvRow[];
    results: RowResult[];
  };
}

/* ---------- CSV 解析 ---------- */

export function parseCSVLine(line: string): string[] {
  const result: string[] = [];
  let current = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inQuotes) {
      if (ch === '"') {
        if (line[i + 1] === '"') { current += '"'; i++; } else { inQuotes = false; }
      } else { current += ch; }
    } else {
      if (ch === '"') { inQuotes = true; }
      else if (ch === ',') { result.push(current); current = ''; }
      else { current += ch; }
    }
  }
  result.push(current);
  return result;
}

export function parseCsvContent(content: string): { headers: string[]; rows: CsvRow[] } {
  const lines = content.split(/\r?\n/).filter(line => line.trim());
  const headers = lines.length ? parseCSVLine(lines[0]) : [];
  const rows = lines.slice(1).map((line, idx) => ({ lineNo: idx + 2, data: parseCSVLine(line) }));
  return { headers, rows };
}

/* ---------- 文件命名校验 ---------- */

export function validateFileName(name: string): FileNameCheck {
  const pattern = /^(\d{3})_(.+)_(.+)_(\d{2})_(\d{8})\.csv$/;
  const match = name.match(pattern);
  if (!match) {
    return { pass: false, errors: ['文件命名不符合规范'] };
  }
  const [, corpCode, corpName, tableName, fileSeq, dateStr] = match;
  const errors: string[] = [];
  if (!/^\d{3}$/.test(corpCode)) errors.push('央企序号应为3位数字');
  if (!/^\d{2}$/.test(fileSeq)) errors.push('文件序号应为2位数字');
  if (!/^\d{8}$/.test(dateStr)) errors.push('上报数据日期应为YYYYMMDD格式');
  else {
    const y = Number(dateStr.substring(0, 4));
    const m = Number(dateStr.substring(4, 6));
    const d = Number(dateStr.substring(6, 8));
    if (y < 2020 || y > 2099) errors.push('年份不在有效范围');
    if (m < 1 || m > 12) errors.push('月份不在有效范围');
    if (d < 1 || d > 31) errors.push('日期不在有效范围');
  }
  return { pass: errors.length === 0, errors, parsed: { corpCode, corpName, tableName, fileSeq, dateStr } };
}

/** 文件名中的 YYYYMMDD → YYYY-MM-DD。 */
export function formatSubmitDate(dateStr: string): string {
  if (!/^\d{8}$/.test(dateStr)) return dateStr || '--';
  return `${dateStr.substring(0, 4)}-${dateStr.substring(4, 6)}-${dateStr.substring(6, 8)}`;
}

/* ---------- 数据校验 ---------- */

function issueLevel(field: ContractField): AuditIssue['type'] {
  return field.strong ? 'fail' : 'warn';
}

export function validateFile(fileName: string, headers: string[], dataRows: CsvRow[]): FileValidation {
  const issues: AuditIssue[] = [];
  const fileCheck = validateFileName(fileName);

  if (!fileCheck.pass) {
    fileCheck.errors.forEach(e => issues.push({ type: 'fail', msg: `文件命名：${e}`, line: 0 }));
  }

  // 表头校验
  headers.forEach((h, index) => {
    const normalized = h.replace(/^"|"$/g, '').trim();
    const field = CONTRACT_FIELDS.find(f => f.code === normalized);
    if (!field) {
      issues.push({ type: 'warn', msg: `第${index + 1}列表头 "${h}" 不在规范字段中`, line: 0 });
    }
  });

  CONTRACT_FIELDS.forEach(f => {
    if (!headers.includes(f.code)) {
      issues.push({ type: issueLevel(f), msg: `缺少必填字段 "${f.name}(${f.code})"`, line: 0 });
    }
  });

  // 逐行字段校验
  dataRows.forEach(row => {
    const colMap: Record<string, string> = {};
    headers.forEach((h, i) => { colMap[h] = row.data[i] || ''; });

    CONTRACT_FIELDS.forEach(f => {
      const val = colMap[f.code] || '';

      if (f.required && !val) {
        issues.push({ type: issueLevel(f), msg: `[${f.name}] 为必填字段，值为空`, line: row.lineNo, field: f.name });
        return;
      }
      if (!val) return;

      if (f.code === 'SIGN_DATE' || f.code === 'START_DATE' || f.code === 'DAYIDX') {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(val)) {
          issues.push({ type: issueLevel(f), msg: `[${f.name}] 日期格式错误，应为 YYYY-MM-DD，当前值：${val}`, line: row.lineNo, field: f.name });
        } else if (val === '9999-12-31') {
          issues.push({ type: 'fail', msg: `[${f.name}] 不允许使用 9999-12-31`, line: row.lineNo, field: f.name });
        }
      }

      if (f.code === 'END_DATE') {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(val)) {
          issues.push({ type: 'warn', msg: `[${f.name}] 日期格式错误，应为 YYYY-MM-DD`, line: row.lineNo, field: f.name });
        }
      }

      if (f.code === 'CONTRACT_AMOUNT' || f.code === 'SETTLEMENT_AMOUNT') {
        if (!/^-?\d+(\.\d+)?$/.test(val) || val.includes(',')) {
          issues.push({ type: issueLevel(f), msg: `[${f.name}] 数值格式错误，不应包含特殊字符，当前值：${val}`, line: row.lineNo, field: f.name });
        }
      }

      if (f.code === 'CONTRACT_TYPE') {
        const normalized = val.replace(/\(.*\)/, '').trim();
        if (!Object.keys(CONTRACT_TYPE_MAP).includes(normalized)) {
          issues.push({ type: 'warn', msg: `[${f.name}] 合同类型代码无效，应为 N01-N09 或 N99，当前值：${val}`, line: row.lineNo, field: f.name });
        }
      }

      if (f.code === 'BILLING_TYPE') {
        const normalized = val.replace(/\(.*\)/, '').trim();
        if (!Object.keys(BILLING_TYPE_MAP).includes(normalized)) {
          issues.push({ type: 'fail', msg: `[${f.name}] 结算类型代码无效，应为 N01/N02/N03，当前值：${val}`, line: row.lineNo, field: f.name });
        }
      }

      if (f.code === 'FRAMEWORK_CONTRACT') {
        const normalized = val.replace(/\(.*\)/, '').trim();
        if (!Object.keys(FRAMEWORK_MAP).includes(normalized)) {
          issues.push({ type: 'fail', msg: `[${f.name}] 框架合同标识无效，应为 T00/T01，当前值：${val}`, line: row.lineNo, field: f.name });
        }
      }

      if (f.code === 'CURRENCTCODE') {
        if (val !== val.toUpperCase()) {
          issues.push({ type: 'fail', msg: `[${f.name}] 币种应为大写，当前值：${val}`, line: row.lineNo, field: f.name });
        } else if (!CURRENCY_LIST.includes(val)) {
          issues.push({ type: 'fail', msg: `[${f.name}] 币种代码不在 GB/T 12406 标准范围内，当前值：${val}`, line: row.lineNo, field: f.name });
        }
      }

      // 文本长度限制：枚举类字段允许「代码(中文注释)」写法，长度按代码值计算
      if (f.type === '文本' && f.len) {
        const lengthVal = val.replace(/\(.*\)/, '').trim();
        if (lengthVal.length > parseInt(f.len, 10)) {
          issues.push({ type: issueLevel(f), msg: `[${f.name}] 字段长度${lengthVal.length}超过限制${f.len}`, line: row.lineNo, field: f.name });
        }
      }
    });
  });

  const failCount = issues.filter(i => i.type === 'fail').length;
  const warnCount = issues.filter(i => i.type === 'warn').length;

  // 行级通过判定：存在 fail 问题即不通过
  const rowIssues: Record<number, { fail: number; warn: number }> = {};
  issues.forEach(i => {
    if (i.line > 0) {
      if (!rowIssues[i.line]) rowIssues[i.line] = { fail: 0, warn: 0 };
      if (i.type === 'fail') rowIssues[i.line].fail++;
      else rowIssues[i.line].warn++;
    }
  });

  let passRows = 0;
  let failRows = 0;
  dataRows.forEach(r => {
    const ri = rowIssues[r.lineNo] || { fail: 0, warn: 0 };
    if (ri.fail > 0) failRows++;
    else passRows++;
  });

  const totalRows = dataRows.length;
  const score = totalRows > 0 ? Math.round((passRows / totalRows) * 1000) / 10 : 0;

  return {
    issues,
    failCount,
    warnCount,
    passRows,
    failRows,
    totalRows,
    score,
    summary: `共${totalRows}条数据，通过${passRows}条，未通过${failRows}条，得分${score}`,
    fileCheck
  };
}

/* ---------- 字段匹配（导入表头 ↔ 合同标准字段） ---------- */

export function performFieldMatching(headers: string[]): FieldMatchResult {
  const results: FieldMatchItem[] = CONTRACT_FIELDS.map(field => {
    const matchedByCodeIdx = headers.indexOf(field.code);
    const matchedByNameIdx = headers.indexOf(field.name);
    const sourceIdx = matchedByCodeIdx >= 0 ? matchedByCodeIdx : matchedByNameIdx;
    const matched = sourceIdx >= 0;
    return {
      field,
      matched,
      sourceHeader: matched ? headers[sourceIdx] : null,
      sourceIdx: matched ? sourceIdx : -1,
      matchType: matchedByCodeIdx >= 0 ? 'code' : (matchedByNameIdx >= 0 ? 'name' : null)
    };
  });

  const matchedCount = results.filter(r => r.matched).length;
  const unmatchedResults = results.filter(r => !r.matched);
  const unmatchedRequired = results.filter(r => !r.matched && r.field.required);

  return {
    results,
    matchedCount,
    totalCount: results.length,
    unmatchedCount: unmatchedResults.length,
    unmatchedRequired,
    allRequiredMatched: unmatchedRequired.length === 0
  };
}

/* ---------- 审核结论（未通过原因 / 整改建议） ---------- */

const FIELD_SUGGESTION_MAP: Record<string, string> = {
  合同类型: '修正合同类型代码为N01-N09或N99',
  签订日期: '修正日期格式为YYYY-MM-DD',
  起始日期: '修正日期格式为YYYY-MM-DD',
  数据日期: '修正日期格式为YYYY-MM-DD',
  币种: '将币种代码改为大写标准代码',
  结算类型: '修正结算类型为N01/N02/N03',
  对方单位税号: '补充18位社会信用代码',
  合同总金额: '移除数值中的特殊字符',
  已结算金额: '移除数值中的特殊字符',
  是否框架合同: '修正为T00/T01标准代码'
};

export function genRowSuggestion(issues: AuditIssue[]): string {
  const fields = new Set<string>();
  issues.forEach(i => { if (i.field) fields.add(i.field); });
  const suggestions: string[] = [];
  fields.forEach(f => {
    suggestions.push(FIELD_SUGGESTION_MAP[f] || `修正${f}字段数据格式`);
  });
  return suggestions.join('；');
}

/** 由校验结果生成逐行审核结论。 */
export function buildRowResults(audit: AuditData): RowResult[] {
  const failIssuesByLine = new Map<number, AuditIssue[]>();
  audit.validation.issues.forEach(issue => {
    if (issue.line > 0 && issue.type === 'fail') {
      const list = failIssuesByLine.get(issue.line) || [];
      list.push(issue);
      failIssuesByLine.set(issue.line, list);
    }
  });

  return audit.rows.map(row => {
    const issues = failIssuesByLine.get(row.lineNo) || [];
    const hasFail = issues.length > 0;
    return {
      hasFail,
      reasons: hasFail ? issues.map(iss => iss.msg).join('；') : '',
      sug: hasFail ? genRowSuggestion(issues) : '数据符合规范要求'
    };
  });
}

/** 整改建议汇总（按字段分类）。 */
export function buildFieldSuggestions(validation: FileValidation): FieldSuggestion[] {
  const fieldFailMap = new Map<string, number>();
  validation.issues.forEach(issue => {
    if (issue.line > 0 && issue.type === 'fail') {
      const field = issue.field || '未知字段';
      fieldFailMap.set(field, (fieldFailMap.get(field) || 0) + 1);
    }
  });
  return Array.from(fieldFailMap.entries()).map(([field, count]) => ({
    field,
    count,
    suggestion: FIELD_SUGGESTION_MAP[field] || `修正${field}字段数据格式`
  }));
}

export function summarizeRowResults(results: RowResult[]): { passRows: number; failRows: number; score: number } {
  const failRows = results.filter(r => r.hasFail).length;
  const passRows = results.length - failRows;
  const score = results.length > 0 ? Math.round((passRows / results.length) * 1000) / 10 : 0;
  return { passRows, failRows, score };
}

/* ---------- 导出 CSV ---------- */

export function buildDetailCsv(detail: { headers: string[]; rows: CsvRow[]; results: RowResult[] }): string {
  const headerLine = ['序号', ...detail.headers.map(h => {
    const f = CONTRACT_FIELDS.find(x => x.code === h);
    return f ? `${f.name}(${h})` : h;
  }), '整体审核结果', '未通过原因', '整改建议'].join(',');

  const escapeCell = (value: string) => `"${(value || '').replace(/"/g, '""')}"`;
  const lines = detail.rows.map((row, i) => {
    const rd = detail.results[i] || { hasFail: false, reasons: '', sug: '数据符合规范要求' };
    const cells = [
      String(i + 1),
      ...row.data.map(d => escapeCell(d)),
      rd.hasFail ? '未通过' : '通过',
      escapeCell(rd.reasons || ''),
      escapeCell(rd.sug || '')
    ];
    return cells.join(',');
  });

  // BOM 头保证 Excel 打开中文不乱码
  return '﻿' + [headerLine, ...lines].join('\n');
}

/* ---------- 示例数据（含各类典型问题） ---------- */

const MOCK_CSV_ROWS: string[][] = [
  // 1: 完全合规
  ['91330100MA2XXXX001', '中国核工业集团有限公司', '91330100MA2XXXX001', '中国核工业集团有限公司', '杭州某某科技有限公司', '91330100MA2XXXX002', 'HT20240001', '软件开发服务采购合同', 'N01(采购合同)', '企业管理软件开发', 'N02(付款)', '2024-01-15', '2024-01-20', '2025-01-19', 'T00(非框架)', '580000.00', '0.00', 'CNY', '2024-07-31'],
  // 2: 合同类型代码无效（弱校验）
  ['91330100MA2XXXX001', '中国核工业集团有限公司', '91330100MA2XXXX001', '中国核工业集团有限公司', '上海某某工程公司', '91310100MA2YYYY003', 'HT20240002', '办公楼建设工程合同', 'N10(应为N04)', '办公楼土建工程', 'N02(付款)', '2024-02-01', '2024-02-01', '2024-12-31', 'T00(非框架)', '12000000.00', '3000000.00', 'CNY', '2024-07-31'],
  // 3: 签订日期非法
  ['91330100MA2XXXX001', '中国核工业集团有限公司', '91330100MA2XXXX001', '中国核工业集团有限公司', '北京某某咨询公司', '91110100MA2ZZZZ004', 'HT20240003', '管理咨询服务合同', 'N03(服务合同)', '管理咨询', 'N02(付款)', '9999-12-31', '2024-03-01', '2024-08-31', 'T00(非框架)', '350000.00', '0.00', 'CNY', '2024-07-31'],
  // 4: 币种小写
  ['91330100MA2XXXX001', '中国核工业集团有限公司', '91330100MA2XXXX001', '中国核工业集团有限公司', '深圳某某贸易公司', '91440300MA2WWWW005', 'HT20240004', '原材料采购合同', 'N01(采购合同)', '钢材', 'N02(付款)', '2024-03-15', '2024-03-15', '2024-09-14', 'T00(非框架)', '2850000.00', '2850000.00', 'cny', '2024-07-31'],
  // 5: 缺少必填（对方单位税号）
  ['91330100MA2XXXX001', '中国核工业集团有限公司', '91330100MA2XXXX001', '中国核工业集团有限公司', '广州某某物流有限公司', '', 'HT20240005', '物流运输合同', 'N03(服务合同)', '货物运输', 'N02(付款)', '2024-04-01', '2024-04-01', '2024-10-01', 'T00(非框架)', '680000.00', '0.00', 'CNY', '2024-07-31'],
  // 6: 结算类型无效
  ['91330100MA2XXXX001', '中国核工业集团有限公司', '91330100MA2XXXX001', '中国核工业集团有限公司', '成都某某设备制造公司', '91510100MA2VVVV006', 'HT20240006', '设备采购合同', 'N01(采购合同)', '发电设备', 'N05(应为N01-N03)', '2024-04-10', '2024-04-10', '2026-04-09', 'T00(非框架)', '8500000.00', '1200000.00', 'CNY', '2024-07-31'],
  // 7: 框架合同金额为 0（合规）
  ['91330100MA2XXXX001', '中国核工业集团有限公司', '91330100MA2XXXX001', '中国核工业集团有限公司', '武汉某某设计研究院', '91420100MA2UUUU007', 'HT20240007', '设计框架协议', 'N03(服务合同)', '工程设计', 'N02(付款)', '2024-05-01', '2024-05-01', '2026-04-30', 'T01(框架合同)', '0.00', '0.00', 'CNY', '2024-07-31'],
  // 8: 合规
  ['91330100MA2XXXX001', '中国核工业集团有限公司', '91330100MA2XXXX001', '中国核工业集团有限公司', '南京某某检测中心', '91320100MA2TTTT008', 'HT20240008', '产品检测服务合同', 'N03(服务合同)', '产品质量检测', 'N02(付款)', '2024-05-15', '2024-05-15', '2025-05-14', 'T00(非框架)', '180000.00', '90000.00', 'CNY', '2024-07-31'],
  // 9: 合同类型代码无效（弱校验）
  ['91330100MA2XXXX001', '中国核工业集团有限公司', '91330100MA2XXXX001', '中国核工业集团有限公司', '天津某某港口公司', '91120100MA2SSSS009', 'HT20240009', '港口服务合同', 'N10(无效代码)', '港口装卸服务', 'N02(付款)', '2024-06-01', '2024-06-01', '2025-05-31', 'T00(非框架)', '520000.00', '260000.00', 'CNY', '2024-07-31'],
  // 10: 金额含逗号
  ['91330100MA2XXXX001', '中国核工业集团有限公司', '91330100MA2XXXX001', '中国核工业集团有限公司', '重庆某某建设公司', '91500100MA2RRRR010', 'HT20240010', '市政工程合同', 'N04(工程合同)', '道路建设', 'N02(付款)', '2024-06-15', '2024-06-15', '2025-12-31', 'T00(非框架)', '1,580,000.00', '790000.00', 'CNY', '2024-07-31']
];

export const SAMPLE_FILE_NAME = '001_中国核工业集团有限公司_合同_01_20240731.csv';

/** 构造示例文件的解析结果（等价于上传示例 CSV 后的解析）。 */
export function buildSampleAuditData(): AuditData {
  const headers = CONTRACT_FIELDS.map(f => f.code);
  const rows: CsvRow[] = MOCK_CSV_ROWS.map((r, i) => ({ lineNo: i + 2, data: [...r] }));
  const validation = validateFile(SAMPLE_FILE_NAME, headers, rows);
  return { fileName: SAMPLE_FILE_NAME, headers, rows, totalRows: rows.length, validation };
}

/** 历史 mock 记录的详情明细：示例数据 + 逐行真实校验结论。 */
export function buildMockDetailData(): { headers: string[]; rows: CsvRow[]; results: RowResult[] } {
  const sample = buildSampleAuditData();
  return { headers: sample.headers, rows: sample.rows, results: buildRowResults(sample) };
}

/* ---------- 历史审核记录 ---------- */

const BUILTIN_HISTORY: AuditRecord[] = [
  { id: 'h1', fileName: '001_中国核工业集团有限公司_合同_01_20240731.csv', tableName: '合同', corpCode: '001', corpName: '中国核工业集团有限公司', submitDate: '2024-07-31', uploadTime: '2024-08-01 09:23', totalRows: 156, passRows: 152, failRows: 4, score: 97.4, status: '已完成', operator: '张明' },
  { id: 'h2', fileName: '001_中国核工业集团有限公司_合同_02_20240731.csv', tableName: '合同', corpCode: '001', corpName: '中国核工业集团有限公司', submitDate: '2024-07-31', uploadTime: '2024-08-01 09:25', totalRows: 89, passRows: 89, failRows: 0, score: 100, status: '已完成', operator: '张明' },
  { id: 'h3', fileName: '002_中国石油天然气集团有限公司_合同_01_20240731.csv', tableName: '合同', corpCode: '002', corpName: '中国石油天然气集团有限公司', submitDate: '2024-07-31', uploadTime: '2024-08-01 10:15', totalRows: 312, passRows: 298, failRows: 14, score: 95.5, status: '已完成', operator: '李华' },
  { id: 'h4', fileName: '003_国家电网有限公司_合同_01_20240731.csv', tableName: '合同', corpCode: '003', corpName: '国家电网有限公司', submitDate: '2024-07-31', uploadTime: '2024-08-02 14:02', totalRows: 245, passRows: 240, failRows: 5, score: 97.9, status: '已完成', operator: '王芳' },
  { id: 'h5', fileName: '001_中国核工业集团有限公司_合同_01_20240630.csv', tableName: '合同', corpCode: '001', corpName: '中国核工业集团有限公司', submitDate: '2024-06-30', uploadTime: '2024-07-01 08:45', totalRows: 142, passRows: 138, failRows: 4, score: 97.2, status: '已完成', operator: '张明' },
  { id: 'h6', fileName: '004_中国工商银行股份有限公司_合同_01_20240731.csv', tableName: '合同', corpCode: '004', corpName: '中国工商银行股份有限公司', submitDate: '2024-07-31', uploadTime: '2024-08-03 16:30', totalRows: 78, passRows: 62, failRows: 16, score: 79.5, status: '已完成', operator: '赵强' },
  { id: 'h7', fileName: '005_中国农业银行股份有限公司_合同_01_20240731.csv', tableName: '合同', corpCode: '005', corpName: '中国农业银行股份有限公司', submitDate: '2024-07-31', uploadTime: '2024-08-04 11:20', totalRows: 95, passRows: 0, failRows: 0, score: null, status: '审核中', operator: '刘伟' },
  { id: 'h8', fileName: '006_中国银行股份有限公司_合同_01_20240731.csv', tableName: '合同', corpCode: '006', corpName: '中国银行股份有限公司', submitDate: '2024-07-31', uploadTime: '2024-08-04 13:55', totalRows: 201, passRows: 201, failRows: 0, score: 100, status: '已完成', operator: '陈静' }
];

const AUDIT_RECORDS_STORAGE_KEY = 'bon_treasury_audit_records_v1';

function isAuditRecord(value: unknown): value is AuditRecord {
  if (!value || typeof value !== 'object') return false;
  const candidate = value as Partial<AuditRecord>;
  return typeof candidate.id === 'string'
    && typeof candidate.fileName === 'string'
    && typeof candidate.corpName === 'string'
    && typeof candidate.submitDate === 'string'
    && typeof candidate.totalRows === 'number'
    && (candidate.status === '已完成' || candidate.status === '审核中');
}

/** 读取历史审核记录：本地新增记录在前，内置示例记录在后。 */
export function loadAuditRecords(storage: Storage = window.localStorage): AuditRecord[] {
  let saved: AuditRecord[] = [];
  try {
    const value: unknown = JSON.parse(storage.getItem(AUDIT_RECORDS_STORAGE_KEY) || '[]');
    saved = Array.isArray(value) ? value.filter(isAuditRecord) : [];
  } catch {
    saved = [];
  }
  const builtinIds = new Set(BUILTIN_HISTORY.map(r => r.id));
  const custom = saved.filter(r => !builtinIds.has(r.id));
  return [...custom, ...BUILTIN_HISTORY.map(r => ({ ...r }))];
}

/** 保存本地新增的审核记录（内置示例记录不落盘）。 */
export function saveAuditRecords(records: AuditRecord[], storage: Storage = window.localStorage): void {
  const builtinIds = new Set(BUILTIN_HISTORY.map(r => r.id));
  const custom = records.filter(r => !builtinIds.has(r.id));
  storage.setItem(AUDIT_RECORDS_STORAGE_KEY, JSON.stringify(custom));
}

/** 由上传解析结果创建一条新审核记录（初始为「审核中」）。 */
export function createAuditRecord(audit: AuditData, operator: string): AuditRecord {
  const fileCheck = audit.validation.fileCheck;
  const results = buildRowResults(audit);
  return {
    id: `audit-${Date.now()}`,
    fileName: audit.fileName,
    tableName: fileCheck.parsed?.tableName || '合同',
    corpCode: fileCheck.parsed?.corpCode || '--',
    corpName: fileCheck.parsed?.corpName || '--',
    submitDate: fileCheck.parsed ? formatSubmitDate(fileCheck.parsed.dateStr) : '--',
    uploadTime: new Date().toLocaleString('zh-CN', { hour12: false }),
    totalRows: audit.validation.totalRows,
    passRows: 0,
    failRows: 0,
    score: null,
    status: '审核中',
    operator,
    detail: { headers: audit.headers, rows: audit.rows, results }
  };
}

/** 异步审核完成：按内嵌明细结论汇总通过/未通过/得分。 */
export function finalizeAuditRecord(record: AuditRecord): AuditRecord {
  if (!record.detail) return { ...record, status: '已完成' };
  const summary = summarizeRowResults(record.detail.results);
  return {
    ...record,
    status: '已完成',
    passRows: summary.passRows,
    failRows: summary.failRows,
    score: summary.score
  };
}

/** 读取记录详情明细：本系统创建的记录用内嵌数据，历史 mock 记录回退到示例明细。 */
export function detailDataOf(record: AuditRecord): { headers: string[]; rows: CsvRow[]; results: RowResult[] } {
  if (record.detail) return record.detail;
  return buildMockDetailData();
}
