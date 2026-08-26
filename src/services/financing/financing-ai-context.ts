// 融资管理 AI 上下文：只向模型提供当前快照的可解释摘要，不暴露完整 Store 或内部来源对象。

import type { FinancingRow, FinancingStore } from '../../types/financing';

export interface FinancingSceneResult {
  schemaVersion: 'scene-result.v1';
  kind: 'answer' | 'clarification' | 'action_candidate' | 'unsupported' | string;
  sceneId: string;
  basedOnRevision: string;
  answer?: string;
  question?: string;
  message?: string;
  actionId?: string;
  arguments?: Record<string, unknown>;
  confirmation?: { required?: boolean };
  preview?: Record<string, unknown>;
  pendingInteraction?: Record<string, unknown>;
  missingFields?: string[];
  references?: Array<Record<string, unknown>>;
  [key: string]: unknown;
}

export interface BuildFinancingSceneTurnOptions {
  utterance: string;
  stateRevision: string;
  activeLedger?: string;
  currentReport?: string;
  pendingInteraction?: Record<string, unknown> | null;
  now?: Date;
}

const FINANCING_FUNCTION_LIST = [
  {
    id: 'financing.lpr.update_rate',
    label: '修改当前某一期限 LPR',
    description: '修改 1 年期或 5 年期以上 LPR。参数 term、ratePercent，执行前必须确认。',
    arguments: [
      { key: 'term', description: 'y1=1 年期；y5=5 年期以上', required: true },
      { key: 'ratePercent', description: '新的百分比，例如 3.5', required: true }
    ]
  },
  {
    id: 'financing.report.rewrite',
    label: '改写融资报告',
    description: '根据自然语言要求生成融资报告候选改写，采纳后才写入报告草稿。',
    arguments: [
      { key: 'instruction', description: '报告修改要求', required: true }
    ]
  }
] as const;

const FINANCING_DATA_CATALOG = [
  { id: 'financing.lpr.current', label: '当前 LPR', operations: ['get_current'], fields: ['effectiveDate', 'y1', 'y5'] },
  { id: 'financing.lpr.history', label: 'LPR 历史', operations: ['get_history'], fields: ['date', 'y1', 'y5', 'note'] },
  { id: 'financing.kpis', label: '融资核心指标', operations: ['get_summary'], fields: ['totalOutstanding', 'weightedCostRate', 'totalCredit', 'currentMonthDue'] },
  { id: 'financing.loans', label: '融资贷款台账', operations: ['get_index', 'find_by_bank', 'find_by_contract', 'highest_rate'], fields: ['rowId', 'bank', 'contractNo', 'balanceWan', 'ratePercent', 'maturityDate'] },
  { id: 'financing.bonds', label: '债券台账', operations: ['get_index'], fields: ['rowId', 'issuer', 'category', 'balance', 'rate', 'dueDate', 'status'] },
  { id: 'financing.others', label: '票据/信用证台账', operations: ['get_index'], fields: ['rowId', 'unit', 'category', 'amount', 'exposure', 'dueDate'] },
  { id: 'financing.credit', label: '授信明细', operations: ['get_summary', 'get_index'], fields: ['rowId', 'creditBank', 'creditLimit', 'creditUsed', 'creditRemain', 'creditEnd'] },
  { id: 'financing.repayments', label: '还款计划', operations: ['get_index', 'get_upcoming'], fields: ['rowId', 'bank', 'repaymentDate', 'principal', 'interest', 'total'] },
  { id: 'financing.alerts', label: '到期预警明细', operations: ['get_summary', 'get_principal', 'get_interest', 'get_next'], fields: ['nextDate', 'principal', 'interest', 'other'] },
  { id: 'financing.bankExposure', label: '银行授信敞口', operations: ['get_summary'], fields: ['bank', 'used', 'remain', 'limit'] },
  { id: 'financing.entities', label: '融资主体分布', operations: ['get_summary'], fields: ['entity', 'amount'] },
  { id: 'financing.report.current', label: '当前融资报告', operations: ['get_current'], fields: ['text'] }
] as const;

const LEDGER_KEYS = ['loans', 'bonds', 'others', 'credit', 'repayment'];
const MAX_ROWS_PER_LEDGER = 30;

export interface FinancingAiContext {
  source: 'financing-dashboard';
  dataSource: 'review-dataset' | 'empty';
  snapshotId: string;
  confirmedAt: string;
  activeLedger: string;
  kpis: ReturnType<FinancingStore['getKpis']>;
  alerts: ReturnType<FinancingStore['getAlerts']>['totals'];
  credit: Omit<ReturnType<FinancingStore['getCreditSummary']>, 'rows'>;
  lpr: ReturnType<FinancingStore['getLpr']>['current'];
  bankExposure: ReturnType<FinancingStore['getBankExposure']>;
  ledgers: Record<string, {
    label: string;
    rowCount: number;
    truncated: boolean;
    rows: Array<Record<string, string | number | boolean | null>>;
  }>;
}

/**
 * 构造发送给 FastGPT 的融资上下文。
 *
 * 这里刻意不返回 `getState()`、`source.dataset` 或 `sourceRecord`，避免把原始文件、
 * 内部字段和不可控对象直接交给模型；模型只需要 KPI、预警、授信、LPR 和可核对的台账行。
 */
export function buildFinancingAiContext(
  store: FinancingStore,
  activeLedger = 'loans'
): FinancingAiContext {
  const source = store.getState().source;
  const ledgers = Object.fromEntries(
    LEDGER_KEYS.map(key => [key, compactLedger(store, key)])
  );
  const creditSummary = store.getCreditSummary();

  return {
    source: 'financing-dashboard',
    dataSource: source.type,
    snapshotId: source.snapshotId,
    confirmedAt: source.confirmedAt,
    activeLedger,
    kpis: store.getKpis(),
    alerts: store.getAlerts().totals,
    credit: {
      count: creditSummary.count,
      total: creditSummary.total,
      used: creditSummary.used,
      remain: creditSummary.remain
    },
    lpr: store.getLpr().current,
    bankExposure: store.getBankExposure(),
    ledgers
  };
}

function compactLedger(store: FinancingStore, ledgerKey: string): FinancingAiContext['ledgers'][string] {
  const ledger = store.getLedger(ledgerKey, 'all');
  const columns = ledger.allColumns || ledger.columns;
  const rows = ledger.rows.slice(0, MAX_ROWS_PER_LEDGER).map(row => compactRow(row, columns.map(column => column.key)));
  return {
    label: ledger.label,
    rowCount: ledger.rows.length,
    truncated: ledger.rows.length > MAX_ROWS_PER_LEDGER,
    rows
  };
}

function compactRow(row: FinancingRow, columnKeys: string[]): Record<string, string | number | boolean | null> {
  const keys = Array.from(new Set(['__id', ...columnKeys]));
  return Object.fromEntries(
    keys
      .filter(key => key !== 'sourceRecord')
      .map(key => [key, scalarValue(row[key])])
      .filter(([, value]) => value !== undefined)
  ) as Record<string, string | number | boolean | null>;
}

function scalarValue(value: unknown): string | number | boolean | null | undefined {
  if (value == null) return value === null ? null : undefined;
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') return value;
  return undefined;
}

/** 构造统一 Agent 请求；完整快照只供 Workflow Tool 使用，MainAgent 只接收 request.utterance。 */
export function buildFinancingSceneTurn(
  store: FinancingStore,
  options: BuildFinancingSceneTurnOptions
): Record<string, unknown> {
  const now = options.now || new Date();
  const context = buildFinancingAiContext(store, options.activeLedger || 'loans');
  const alerts = store.getAlerts();
  const history = store.getLpr().history || [];
  const resources: Record<string, { completeness: string; data: unknown }> = {
    'financing.lpr.current': {
      completeness: context.lpr.date || context.lpr.y1 || context.lpr.y5 ? 'complete' : 'empty',
      data: {
        effectiveDate: context.lpr.date,
        y1: percentNumber(context.lpr.y1),
        y5: percentNumber(context.lpr.y5)
      }
    },
    'financing.lpr.history': {
      completeness: history.length ? 'complete' : 'empty',
      data: {
        records: history.slice(0, 60).map((row, index) => ({
          seq: index + 1,
          date: textValue(row[0]),
          y1: textValue(row[1]),
          y5: textValue(row[2]),
          note: textValue(row[3])
        }))
      }
    },
    'financing.kpis': {
      completeness: context.dataSource === 'empty' ? 'empty' : 'complete',
      data: context.kpis
    },
    'financing.loans': ledgerRecords(context.ledgers.loans),
    'financing.bonds': ledgerRecords(context.ledgers.bonds),
    'financing.others': ledgerRecords(context.ledgers.others),
    'financing.credit': ledgerRecords(context.ledgers.credit),
    'financing.repayments': ledgerRecords(context.ledgers.repayment),
    'financing.alerts': {
      completeness: alerts.principal.rows.length || alerts.interest.rows.length || alerts.other.rows.length ? 'complete' : 'empty',
      data: {
        totals: alerts.totals,
        nextDate: alerts.nextDate,
        principal: alerts.principal,
        interest: alerts.interest,
        other: alerts.other
      }
    },
    'financing.bankExposure': {
      completeness: context.bankExposure.length ? 'complete' : 'empty',
      data: { records: context.bankExposure }
    },
    'financing.entities': {
      completeness: context.ledgers.loans?.rowCount || context.ledgers.bonds?.rowCount ? 'complete' : 'empty',
      data: { records: store.getEntityDistribution().slice(0, 50) }
    },
    'financing.report.current': {
      completeness: options.currentReport?.trim() ? 'complete' : 'empty',
      data: { text: String(options.currentReport || '') }
    }
  };
  return {
    protocolVersion: 'scene-turn.v1',
    request: {
      requestId: `financing-${now.getTime()}-${Math.random().toString(16).slice(2)}`,
      sceneId: 'financing',
      utterance: String(options.utterance || '').trim(),
      sentAt: now.toISOString()
    },
    runtime: {
      stateRevision: options.stateRevision,
      stage: 'dashboard',
      focus: { activeLedger: options.activeLedger || 'loans' },
      pendingInteraction: options.pendingInteraction || null
    },
    functionList: FINANCING_FUNCTION_LIST,
    dataCatalog: FINANCING_DATA_CATALOG,
    sceneSnapshot: {
      snapshotId: context.snapshotId || 'financing-empty',
      basedOnRevision: options.stateRevision,
      generatedAt: now.toISOString(),
      resources
    }
  };
}

/** FastGPT 最终回答可能是纯文本、JSON 或 Markdown JSON 代码块，统一在前端按 unknown 解析。 */
export function parseFinancingSceneResult(value: unknown): FinancingSceneResult | null {
  const raw = String(value || '').trim();
  if (!raw) return null;
  const candidates = [raw];
  const fenced = raw.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced?.[1]) candidates.push(fenced[1]);
  const objectText = firstJsonObject(raw);
  if (objectText) candidates.push(objectText);
  for (const candidate of candidates) {
    try {
      const parsed: unknown = JSON.parse(candidate);
      const result = unwrapSceneResult(parsed);
      if (result) return result;
    } catch {
      // 普通聊天允许直接返回自然语言，不视为解析错误。
    }
  }
  return null;
}

export function formatFinancingSceneAnswer(result: FinancingSceneResult): string {
  if (result.kind === 'clarification') return result.question || '请补充完成该操作所需的信息。';
  if (result.kind === 'unsupported') return result.message || '当前融资管理助手暂不支持该请求。';
  if (result.kind !== 'answer') return result.message || '';
  const answer = String(result.answer || '').trim();
  if (!answer) return '当前没有可展示的数据。';
  let data: unknown = answer;
  try { data = JSON.parse(answer); } catch { return answer; }
  if (!isRecord(data)) return answer;
  const readerId = String(result.references?.[0]?.readerId || '');
  if (readerId === 'financing.lpr.current') {
    return `当前 LPR：1 年期 ${percentText(data.y1)}，5 年期以上 ${percentText(data.y5)}${data.effectiveDate ? `，生效日 ${String(data.effectiveDate)}` : ''}。`;
  }
  if (readerId === 'financing.kpis') {
    return `当前存量融资 ${amountText(data.totalOutstanding)} 万元，加权平均成本率 ${percentText(data.weightedCostRate)}，授信总额 ${amountText(data.totalCredit)} 万元，本月到期规模 ${amountText(data.currentMonthDue)} 万元。`;
  }
  if (readerId === 'financing.report.current' && typeof data.text === 'string') return data.text;
  if (readerId === 'financing.loans' && Array.isArray(data.records)) {
    const lines = data.records.slice(0, 10).map((row, index) => {
      if (!isRecord(row)) return '';
      return `${index + 1}. ${textValue(row.bank, '未识别机构')} · ${textValue(row.contractNo, '无合同号')} · 余额 ${amountText(row.balanceWan)} 万元 · 利率 ${percentText(row.ratePercent)}`;
    }).filter(Boolean);
    return lines.length ? lines.join('\n') : '当前没有匹配的贷款记录。';
  }
  return `\`\`\`json\n${JSON.stringify(data, null, 2)}\n\`\`\``;
}

function unwrapSceneResult(value: unknown): FinancingSceneResult | null {
  if (!isRecord(value)) return null;
  if (value.schemaVersion === 'scene-result.v1' && typeof value.kind === 'string') {
    return value as unknown as FinancingSceneResult;
  }
  return unwrapSceneResult(value.result);
}

function firstJsonObject(value: string): string | null {
  for (let start = value.indexOf('{'); start >= 0; start = value.indexOf('{', start + 1)) {
    let depth = 0;
    let inString = false;
    let escaped = false;
    for (let index = start; index < value.length; index += 1) {
      const character = value[index];
      if (escaped) { escaped = false; continue; }
      if (character === '\\') { escaped = true; continue; }
      if (character === '"') { inString = !inString; continue; }
      if (inString) continue;
      if (character === '{') depth += 1;
      if (character === '}') depth -= 1;
      if (depth === 0) return value.slice(start, index + 1);
    }
  }
  return null;
}

/** 台账资源：直接使用 AI Context 已裁剪的紧凑行（不含 sourceRecord），保留行级标量字段。 */
function ledgerRecords(ledger: { rows: Array<Record<string, string | number | boolean | null>>; truncated?: boolean } | undefined): {
  completeness: string;
  data: { records: Array<Record<string, string | number | boolean | null>> };
} {
  const rows = ledger?.rows || [];
  return {
    completeness: rows.length ? (ledger?.truncated ? 'partial' : 'complete') : 'empty',
    data: { records: rows.map(row => ({ ...row })) }
  };
}

function percentNumber(value: unknown): number | null {
  const match = String(value ?? '').match(/[+-]?\d+(?:\.\d+)?/);
  if (!match) return null;
  const parsed = Number(match[0]);
  return Number.isFinite(parsed) ? parsed : null;
}

function percentText(value: unknown): string {
  const parsed = percentNumber(value);
  return parsed == null ? '--' : `${parsed.toLocaleString('zh-CN', { maximumFractionDigits: 4 })}%`;
}

function amountText(value: unknown): string {
  const parsed = Number(value);
  return Number.isFinite(parsed)
    ? parsed.toLocaleString('zh-CN', { maximumFractionDigits: 2 })
    : '--';
}

function textValue(value: unknown, fallback = ''): string {
  const text = String(value ?? '').trim();
  return text || fallback;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
