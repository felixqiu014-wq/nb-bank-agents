// 申请辅助审核 · 领域层：纯计算与规则，不依赖 Vue / DOM / 存储。
// 输入普通数据，输出普通数据，可直接单元测试。

import { escapeHtml } from '../../utils/text';
import type { AuditConclusion, AuditScenario } from './audit-data';

/** AI 流式回答中提取的审核要素。 */
export interface AuditItem {
  sectionId: string;
  tag: string;
  values: string[];
  annotation: string;
  evidence: unknown;
}

/** 报告注解（导出 / 预览共用）。 */
export interface AuditAnnotation {
  quote: string;
  note: string;
  from: string;
}

/**
 * 从 AI 流式回答中提取审核要素：
 * 支持 document_metadata_collection 结构、单条 section 结构、直接 tag/values 结构，
 * 以及普通文本中内嵌的 JSON 片段；按 tag::values 去重。
 */
export function collectAuditItems(text: string): AuditItem[] {
  const items: AuditItem[] = [];
  const seen = new Set<string>();

  function pushItem(sectionId: string, a: Record<string, unknown>): void {
    if (!a || !a.tag) return;
    const values = Array.isArray(a.values)
      ? a.values.map(v => String(v ?? '').trim()).filter(Boolean)
      : [];
    if (!values.length) return;
    const key = `${a.tag}::${values.join('|')}`;
    if (seen.has(key)) return;
    seen.add(key);
    items.push({
      sectionId: sectionId || '',
      tag: String(a.tag),
      values,
      annotation: String(a.annotation || '').trim(),
      evidence: a.evidence || null
    });
  }

  function pushResult(result: Record<string, unknown>): void {
    if (!Array.isArray(result.annotations)) return;
    result.annotations
      .filter((a): a is Record<string, unknown> => (
        typeof a === 'object' && a !== null
      ))
      .forEach(a => pushItem(String(result.sectionId || ''), a));
  }

  function walk(value: unknown): void {
    // FastGPT detail/responseData 可能把内层 JSON 放在字符串字段中，继续解包一层。
    if (typeof value === 'string') {
      try { walk(JSON.parse(value)); } catch { /* 普通文本不是结构化结果 */ }
      return;
    }
    if (!value || typeof value !== 'object') return;
    if (Array.isArray(value)) { value.forEach(walk); return; }
    const record = value as Record<string, unknown>;
    if (record.templateType === 'document_metadata_collection' && Array.isArray(record.results)) {
      record.results
        .filter((r): r is Record<string, unknown> => typeof r === 'object' && r !== null)
        .forEach(pushResult);
      return;
    }
    if (typeof record.sectionId === 'string' && Array.isArray(record.annotations)) {
      pushResult(record);
      return;
    }
    if (record.tag && Array.isArray(record.values)) {
      pushItem('', record);
      return;
    }
    if (record.result) walk(record.result);
    if (record.schema) walk(record.schema);
    for (const key of Object.keys(record)) {
      const child = record[key];
      if (child && (typeof child === 'object' || typeof child === 'string')) walk(child);
    }
  }

  const raw = String(text || '');
  const candidates: string[] = [];
  // Workflow 有时把 JSON 再序列化成字符串（例如 "{\\\"templateType\\\":...}"），
  // 先保留完整回答，后续最多解包两层，避免把原始 JSON 直接泄漏到 UI。
  if (raw.trim()) candidates.push(raw.trim());
  if (raw.trim().startsWith('{')) candidates.push(raw);
  const fenced = raw.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced) candidates.push(fenced[1]);
  for (let start = raw.indexOf('{'); start >= 0; start = raw.indexOf('{', start + 1)) {
    let depth = 0;
    let inString = false;
    let escape = false;
    for (let i = start; i < raw.length; i += 1) {
      const ch = raw[i];
      if (escape) { escape = false; continue; }
      if (ch === '\\') { escape = true; continue; }
      if (ch === '"') { inString = !inString; continue; }
      if (inString) continue;
      if (ch === '{') depth += 1;
      if (ch === '}') {
        depth -= 1;
        if (depth === 0) {
          candidates.push(raw.slice(start, i + 1));
          break;
        }
      }
    }
  }
  for (const candidate of candidates) {
    try {
      let parsed: unknown = JSON.parse(candidate);
      for (let depth = 0; depth < 2 && typeof parsed === 'string'; depth += 1) {
        parsed = JSON.parse(parsed);
      }
      walk(parsed);
    } catch {
      // 某些 Workflow 返回带反斜杠的 JSON 文本，作为最后兜底尝试反转义。
      try { walk(JSON.parse(candidate.replace(/\\\\"/g, '"').replace(/\\\\\\\\/g, '\\\\'))); }
      catch { /* 忽略非 JSON 候选 */ }
    }
  }
  return items;
}

/** 结论卡 → 报告注解（人工批注 + 非通过项风险）。 */
export function exportAnnotations(conclusions: AuditConclusion[]): AuditAnnotation[] {
  const manual = conclusions
    .filter(c => c.manual)
    .map(c => ({
      quote: (c.ref.match(/「(.+?)」/) || [])[1] || '',
      note: c.desc,
      from: '人工批注'
    }));
  const risks = conclusions
    .filter(c => !c.manual && c.status !== 'pass')
    .map(c => ({ quote: c.quote, note: c.desc, from: c.type }));
  return [...manual, ...risks];
}

/** 报告正文段落：优先使用解析出的文档文本（最多 12 段）；空文本时仅返回调用方显式传入的回退段落。 */
export function reportParas(documentText: string, fallbackDocParas: string[]): string[] {
  const text = String(documentText || '').trim();
  if (text) {
    return text.split(/\n+/)
      .map(s => s.trim())
      .filter(s => s && !s.startsWith('#'))
      .slice(0, 12);
  }
  return fallbackDocParas;
}

/**
 * 组装审批意见报告 HTML（纯字符串，不含 DOM 操作）：
 * 正文段落按批注命中位置内嵌 WPS 风格批注气泡，未命中的批注追加到文末。
 */
export function buildReportHtml(
  scenario: AuditScenario,
  paras: string[],
  annotations: AuditAnnotation[],
  overallText: string
): string {
  const used = new Set<number>();
  let annoSeq = 0;
  const body = paras.map(p => {
    const hit = annotations.findIndex((a, i) => !used.has(i) && a.quote && p.includes(a.quote.slice(0, 10)));
    if (hit >= 0) {
      used.add(hit);
      const a = annotations[hit];
      annoSeq += 1;
      const key = a.quote.slice(0, 10);
      const safeParagraph = escapeHtml(p);
      const safeQuote = escapeHtml(a.quote);
      const safeKey = escapeHtml(key);
      const quoted = safeParagraph.includes(safeQuote)
        ? safeParagraph.split(safeQuote).join(`<mark>${safeQuote}</mark>`)
        : safeParagraph.includes(safeKey)
          ? safeParagraph.split(safeKey).join(`<mark>${safeKey}</mark>`)
          : safeParagraph;
      return `<div class="anno-para">
        <p class="ap-text">${quoted}<sup class="anno-mark">[批注${annoSeq}]</sup></p>
        <aside class="anno-bubble">${escapeHtml(a.note)}<small>${escapeHtml(a.from)} · 财务主管</small></aside>
      </div>`;
    }
    return `<p class="anno-plain">${escapeHtml(p)}</p>`;
  }).join('');
  const rest = annotations.filter((_a, i) => !used.has(i));
  const restHtml = rest.length ? `
    <h4>附：其他批注与关注事项</h4>
    ${rest.map((a) => {
      annoSeq += 1;
      return `<div class="anno-para">
        <p class="ap-text">[批注${annoSeq}] ${a.quote ? `针对原文「${escapeHtml(a.quote)}」：` : ''}</p>
        <aside class="anno-bubble">${escapeHtml(a.note)}<small>${escapeHtml(a.from)} · 财务主管</small></aside>
      </div>`;
    }).join('')}` : '';
  return `
    <h1>${escapeHtml(scenario.name)}审批意见报告</h1>
    <p class="rp-meta">申请编号 ${escapeHtml(scenario.meta.no)} · 申请单位 ${escapeHtml(scenario.meta.unit)} · ${new Date().toLocaleDateString('zh-CN')}</p>
    <h4>一、总体审批意见</h4>
    <p class="rp-opinion">${escapeHtml(overallText.trim() || scenario.opinion)}</p>
    <h4>二、原文与批注（WPS 批注样式）</h4>
    ${body}
    ${restHtml}`;
}
