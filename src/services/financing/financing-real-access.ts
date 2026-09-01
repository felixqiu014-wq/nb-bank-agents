/**
 * 融资管理真实 AI 接入收口（financing-real-access）。
 *
 * 真实契约探测结论（详见 v3/docs/ai-real-financing-contract.md）：
 * - 统一 Agent App（6a789d39f05a37532ede5d95）返回**稳定** scene-result.v1 契约：
 *   answer（带 references）与 action_candidate（带 confirmation / preview /
 *   basedOnRevision / actionSchemaId / argumentSources）均命中外壳；
 * - 报告改写 App（6a4f4746aebdf656a81e7e4）返回**稳定** Markdown 报告草案文本
 *   （修改说明 + 修改后报告），无 JSON 外壳，既有 streamFinancingReportEdit 直接消费。
 *
 * 本文件职责：
 * 1. 复用统一 output-parser-registry 的 scene-result.v1 parser（不复制解析逻辑）；
 * 2. 业务模型 → AiResultContent mapper（chat / report 变体，契约 §3.7.4）；
 * 3. revision-guard 确认链：二次 revision 校验 + AiAuditEntry 审计记录（契约 §4.3/§4.5）。
 *
 * 边界（计划 §2 / 契约 §5）：
 * - 任何 LPR / 报告采纳动作必须人工确认、二次 revision 校验、审计，禁止自动写 Store；
 * - 解析失败 / 契约漂移时返回 null（由调用方走 error/待确认），不静默回退成成功业务结果。
 */

import { parseOutput } from '../../registry/output-parser-registry';
import { canConfirm } from '../../ai/ai-gate';
import { isRecord, text } from '../../utils/coerce';
import { readJson, writeJson } from '../../utils/storage';
import type {
  AiAuditEntry,
  AiEvidence,
  AiReportDraft,
  AiResultChatContent,
  AiResultReportContent
} from '../../types/ai-result';
import {
  formatFinancingSceneAnswer,
  type FinancingSceneResult
} from './financing-ai-context';

/* =======================================================================
 * 1. 输出解析：复用统一 output-parser-registry（全局 scene-result.v1 parser）
 * ======================================================================= */

/**
 * 委托统一输出解析器解析场景结果。
 *
 * 与全局 scene-result.v1 parser 语义一致：命中 `schemaVersion: 'scene-result.v1'`
 * 外壳（含 answer 内嵌 JSON / result 解壳等兼容层级）时返回结构化结果；
 * 自然语言 / 契约漂移时返回 null——由调用方直接展示原文或走 error/待确认，
 * 绝不把未知输出静默当作成功业务结果。
 */
export function parseFinancingSceneResultViaRegistry(
  value: unknown
): FinancingSceneResult | null {
  return parseOutput<FinancingSceneResult>('scene-result.v1', value);
}

/* =======================================================================
 * 2. 业务模型 → AiResultContent mapper（契约 §3.7.4：宿主 adapter 纯函数）
 * ======================================================================= */

/**
 * FinancingSceneResult → chat 变体内容（映射 Financing action_candidate / answer，契约 §7.4 F3）。
 * summary 为消息正文；action_candidate 时附带 chatAction（确认由 Gate(bot-card) 承载，
 * 卡片内不重复按钮）；answer 的 references 映射为 evidence（kind='source'）。
 */
export function sceneResultToChatContent(
  result: FinancingSceneResult
): AiResultChatContent {
  const content: AiResultChatContent = {
    variant: 'chat',
    summary: formatFinancingSceneAnswer(result),
    evidence: referencesToEvidence(result.references)
  };
  if (result.kind === 'action_candidate' && result.actionId) {
    content.chatAction = {
      actionId: result.actionId,
      description: describeFinancingAction(result),
      args: result.arguments
    };
  }
  return content;
}

/** 报告改写草案 → report 变体内容（映射 FinancingReportModal，契约 §7.4 F2）。 */
export interface ReportDraftToContentInput {
  draftId: string;
  baseText: string;
  draftText: string;
  instruction?: string;
  diffSummary?: string;
}

export function reportDraftToReportContent(
  input: ReportDraftToContentInput
): AiResultReportContent {
  const report: AiReportDraft = {
    draftId: input.draftId,
    baseText: input.baseText,
    draftText: input.draftText,
    diffSummary: input.diffSummary,
    instruction: input.instruction
  };
  return { variant: 'report', report };
}

/* =======================================================================
 * 3. revision-guard 确认链：二次校验 + 审计（契约 §4.3/§4.4/§4.5）
 * ======================================================================= */

export type FinancingRevisionVerdict =
  | { ok: true }
  | { ok: false; reason: 'stale' };

/**
 * revision-guard 二次校验（fail-closed，复用 ai-gate 的 canConfirm）。
 * - 空 basedOnRevision **或** 空 currentRevision → stale（空值一律视为不匹配，
 *   避免 '' === '' 通过 canConfirm 等值比较的误判）；
 * - 两者非空但不一致 → stale（确认被禁用，引导重新生成）；
 * - 一致 → ok（可执行人工确认后的写入）。
 */
export function financingRevisionVerdict(
  basedOnRevision: string | undefined,
  currentRevision: string
): FinancingRevisionVerdict {
  if (!basedOnRevision || !currentRevision) {
    return { ok: false, reason: 'stale' };
  }
  const verdict = canConfirm({
    strength: 'revision-guard',
    basedOnRevision,
    currentRevision: () => currentRevision
  });
  return verdict.ok ? { ok: true } : { ok: false, reason: 'stale' };
}

/** 每次确认生成唯一 confirmationId（rollback 的目标，契约 §4.2）。 */
export function createFinancingConfirmationId(): string {
  return `conf-${Date.now()}-${Math.random().toString(16).slice(2, 10)}`;
}

/** 审计存储：POC 阶段 localStorage 介质（契约未决项 6，A3/A4 迁移业务 Store）。 */
export const FINANCING_AUDIT_STORAGE_KEY = 'bon_financing_audit_v3';
/** 审计保留上限：防止 localStorage 无限膨胀。 */
const MAX_AUDIT_ENTRIES = 200;

export interface BuildFinancingAuditEntryInput {
  kind: AiAuditEntry['kind'];
  resultId: string;
  confirmationId?: string;
  supersededResultId?: string;
  before?: unknown;
  after?: unknown;
  reason?: string;
  basedOnRevision?: string;
  by?: string;
  at?: string;
}

/** 构造审计条目（契约 §4.5：至少含 by / at / before / after / reason / basedOnRevision）。 */
export function buildFinancingAuditEntry(
  input: BuildFinancingAuditEntryInput
): AiAuditEntry {
  return {
    kind: input.kind,
    resultId: input.resultId,
    supersededResultId: input.supersededResultId,
    confirmationId: input.confirmationId,
    by: input.by || 'local-user',
    at: input.at || new Date().toISOString(),
    before: input.before,
    after: input.after,
    reason: input.reason,
    basedOnRevision: input.basedOnRevision
  };
}

/** 读取融资审计记录（防御性归一化，非 AiAuditEntry 条目被过滤）。 */
export function readFinancingAudit(storage: Storage = window.localStorage): AiAuditEntry[] {
  const entries = readJson<unknown>(FINANCING_AUDIT_STORAGE_KEY, null, storage);
  return Array.isArray(entries) ? entries.filter(isAuditEntry) : [];
}

/* =======================================================================
 * 确认链审计决策纯函数（宿主可测；页面只负责写审计，不自行拼审计语义）
 * ======================================================================= */

/**
 * LPR 动作执行结果 → 审计条目决策（契约 §4.5）。
 *
 * 仅 `actionOk === true` 产生 `kind='confirm'`（含 after）；
 * 执行失败产生 `kind='reject'`（无 after），reason 明确「未写入 Store」——
 * 失败绝不冒充成功确认。
 */
export interface LprActionAuditInput {
  actionOk: boolean;
  actionMessage: string;
  result: FinancingSceneResult;
  resultId: string;
  confirmationId: string;
  term: string;
  ratePercent: number;
  before?: unknown;
}

export function lprActionAuditEntry(input: LprActionAuditInput): AiAuditEntry {
  const termLabel = termLabelText(input.term);
  const common = {
    resultId: input.resultId,
    confirmationId: input.confirmationId,
    basedOnRevision: input.result.basedOnRevision,
    before: { term: input.term, before: input.before }
  };
  if (input.actionOk) {
    return buildFinancingAuditEntry({
      kind: 'confirm',
      ...common,
      after: { term: input.term, ratePercent: input.ratePercent },
      reason: `采纳 LPR 更新候选（${termLabel} ${input.ratePercent}%）`
    });
  }
  return buildFinancingAuditEntry({
    kind: 'reject',
    ...common,
    reason: `LPR 更新候选执行失败，未写入 Store：${input.actionMessage}`
  });
}

/**
 * revision 失效（stale）审计条目（契约 §4.3 stale 语义）。
 * 校验失败时不执行动作、不写 confirm；以 reject 记录可解释原因
 * （候选基于的 revision 与当前 revision），不冒充成功。
 */
export interface StaleRevisionAuditInput {
  result: FinancingSceneResult;
  resultId: string;
  confirmationId: string;
  currentRevision: string;
  actionLabel: string;
}

export function staleRevisionAuditEntry(input: StaleRevisionAuditInput): AiAuditEntry {
  return buildFinancingAuditEntry({
    kind: 'reject',
    resultId: input.resultId,
    confirmationId: input.confirmationId,
    basedOnRevision: input.result.basedOnRevision,
    reason: `revision 已变化（候选基于 ${input.result.basedOnRevision || '空'}，当前 ${input.currentRevision || '空'}），${input.actionLabel}未执行（stale），请重新发起`
  });
}

/** 追加一条审计记录（容量裁剪，最早条目优先淘汰）。 */
export function writeFinancingAudit(
  entry: AiAuditEntry,
  storage: Storage = window.localStorage
): void {
  const entries = readFinancingAudit(storage);
  entries.push(entry);
  writeJson(FINANCING_AUDIT_STORAGE_KEY, entries.slice(-MAX_AUDIT_ENTRIES), storage);
}

/* =======================================================================
 * 内部工具
 * ======================================================================= */

function isAuditEntry(value: unknown): value is AiAuditEntry {
  return isRecord(value)
    && (value.kind === 'confirm' || value.kind === 'reject'
      || value.kind === 'retry' || value.kind === 'rollback')
    && typeof value.resultId === 'string';
}

function referencesToEvidence(
  references: FinancingSceneResult['references']
): AiEvidence[] | undefined {
  if (!Array.isArray(references) || !references.length) return undefined;
  const evidence: AiEvidence[] = [];
  references.forEach((ref, index) => {
    const readerId = isRecord(ref) ? text(ref.readerId, '') : '';
    if (!readerId) return;
    evidence.push({
      id: `financing-ref-${index}`,
      kind: 'source',
      text: readerId,
      location: readerId,
      origin: 'ai'
    });
  });
  return evidence.length ? evidence : undefined;
}

function describeFinancingAction(result: FinancingSceneResult): string {
  if (result.actionId === 'financing.lpr.update_rate') {
    const term = result.arguments?.term;
    const rate = result.arguments?.ratePercent;
    const termLabel = term === 'y1' ? '1 年期' : term === 'y5' ? '5 年期以上' : String(term ?? '--');
    return rate == null
      ? `修改 ${termLabel} LPR`
      : `将 ${termLabel} LPR 调整为 ${rate}%`;
  }
  if (result.actionId === 'financing.report.rewrite') {
    const instruction = String(result.arguments?.instruction || '').trim();
    return instruction ? `改写融资报告：${instruction}` : '改写融资报告';
  }
  return String(result.actionId || '');
}

function termLabelText(term: string): string {
  return term === 'y1' ? '1 年期' : term === 'y5' ? '5 年期以上' : String(term || '--');
}
