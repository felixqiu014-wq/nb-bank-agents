// 映射知识库：前端模拟「上传映射文件 → 解析字段映射」。
// JSON / TXT / CSV 做真实解析，Excel 等二进制文件按文件名关键词匹配映射语料库
// （语料与 public/data/forecast-mapping-templates.json 的归一字段保持一致）。

import type { BotMappingItem } from '../types/bot';

export type MappingSeed = Pick<BotMappingItem, 'sheet' | 'source' | 'target'>;

interface MappingCorpus {
  keywords: string[];
  mappings: MappingSeed[];
}

/* 映射语料库：source 为原始列名，target 为归一字段 key。 */
const MAPPING_CORPUS: MappingCorpus[] = [
  {
    keywords: ['余额', '科目', '资金'],
    mappings: [
      { sheet: '科目余额表', source: '会计期间', target: 'balanceDate' },
      { sheet: '科目余额表', source: '科目名称', target: 'accountName' },
      { sheet: '科目余额表', source: '期末余额', target: 'bookBalance' }
    ]
  },
  {
    keywords: ['应收', '回款'],
    mappings: [
      { sheet: '应收账款账龄明细表', source: '客户名称', target: 'customerName' },
      { sheet: '应收账款账龄明细表', source: '单据编号', target: 'businessNo' },
      { sheet: '应收账款账龄明细表', source: '应收金额', target: 'receivableAmount' },
      { sheet: '应收账款账龄明细表', source: '预计回款日', target: 'expectedReceiveDate' },
      { sheet: '应收账款账龄明细表', source: '回款状态', target: 'receivableStatus' }
    ]
  },
  {
    keywords: ['应付', '付款'],
    mappings: [
      { sheet: '应付账款账龄明细表', source: '供应商名称', target: 'vendorName' },
      { sheet: '应付账款账龄明细表', source: '单据编号', target: 'businessNo' },
      { sheet: '应付账款账龄明细表', source: '应付金额', target: 'payableAmount' },
      { sheet: '应付账款账龄明细表', source: '计划付款日', target: 'plannedPayDate' },
      { sheet: '应付账款账龄明细表', source: '付款状态', target: 'payableStatus' }
    ]
  },
  {
    keywords: ['融资', '借款', '贷款', '授信'],
    mappings: [
      { sheet: '融资台账', source: '借款主体', target: 'borrower' },
      { sheet: '融资台账', source: '贷款银行', target: 'lenderBank' },
      { sheet: '融资台账', source: '借款余额', target: 'loanBalance' },
      { sheet: '融资台账', source: '执行利率', target: 'execRate' },
      { sheet: '融资台账', source: '到期日', target: 'dueDate' }
    ]
  },
  {
    keywords: [],
    mappings: [
      { sheet: '通用数据表', source: '日期', target: 'bizDate' },
      { sheet: '通用数据表', source: '名称', target: 'itemName' },
      { sheet: '通用数据表', source: '金额', target: 'amount' },
      { sheet: '通用数据表', source: '状态', target: 'status' }
    ]
  }
];

/** 解析入口：优先真实解析文本内容，否则按文件名关键词匹配语料库。 */
export function parseMappingDocument(fileName: string, text?: string): MappingSeed[] {
  const fromText = text ? extractMappings(text) : [];
  if (fromText.length) return fromText;
  const corpus = MAPPING_CORPUS.find(item => item.keywords.some(kw => fileName.includes(kw)))
    || MAPPING_CORPUS[MAPPING_CORPUS.length - 1];
  return corpus.mappings.map(item => ({ ...item }));
}

/** 文本映射提取：JSON（{key,label} / {source,target} 数组）或行式「源字段,目标字段」。 */
function extractMappings(text: string): MappingSeed[] {
  const raw = String(text || '').trim();
  if (!raw) return [];
  if (raw.startsWith('{') || raw.startsWith('[')) return extractFromJson(raw);
  return raw.split(/\r?\n/).map(line => {
    const parts = line.split(/[,，\t]|→|=>|\|/).map(part => part.trim()).filter(Boolean);
    if (parts.length < 2) return null;
    return { sheet: '文本映射', source: parts[0], target: parts[1] };
  }).filter((item): item is MappingSeed => item !== null);
}

function extractFromJson(raw: string): MappingSeed[] {
  try {
    const value: unknown = JSON.parse(raw);
    const found: MappingSeed[] = [];
    walkJson(value, 'JSON 映射', found);
    return found;
  } catch {
    return [];
  }
}

function walkJson(value: unknown, sheet: string, found: MappingSeed[]): void {
  if (Array.isArray(value)) {
    value.forEach(item => {
      if (isRecord(item)) {
        const source = typeof item.label === 'string' ? item.label
          : typeof item.source === 'string' ? item.source : '';
        const target = typeof item.key === 'string' ? item.key
          : typeof item.target === 'string' ? item.target : '';
        if (source && target) found.push({ sheet, source, target });
      }
    });
    return;
  }
  if (isRecord(value)) {
    Object.entries(value).forEach(([key, item]) => walkJson(item, key, found));
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
