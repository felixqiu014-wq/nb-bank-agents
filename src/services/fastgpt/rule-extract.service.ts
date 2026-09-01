// 规则提取 Service：把制度文档 Sections 交给「AI辅助文档要素审核」工作流提取审核要点，
// 再把工作流返回的 document_metadata_collection 映射为规则模型（article/text/group）。
// 接入顺序说明：前端默认走本地 parseRuleDocument；本服务是「最后接 API」的环节，
// 通过 RULE_EXTRACT_AI_ENABLED 开关启用，启用后配置页上传制度文档即调用工作流。

import { guessGroup } from '../../bot/rule-knowledge';
import type { BotRuleItem } from '../../types/bot';
import { extractWorkflowDocumentPayloads } from '../../pages/upload-review/upload-review-document-model';
import { resolveFastGPTConfig } from './config-loader';
import { parseUploadedDocuments, resolveDocumentParseConfig } from './document-parse.service';
import { uploadChatFile } from './file-upload';

/** 规则提取 AI 开关：false 时前端走本地确定性解析（parseRuleDocument）。 */
export const RULE_EXTRACT_AI_ENABLED = false;

/** 工作流 App ID：对应「AI辅助文档要素审核」（合同审核泛化版）。 */
export const RULE_EXTRACT_APP_ID = '6a85c52859899a62f5546568';

export interface RuleExtractSection {
  sectionId: string;
  text: string;
}

export interface RuleExtractRequest {
  documentId: string;
  filename: string;
  target: string;
  sections: RuleExtractSection[];
}

/** 工作流返回的单个审核项（document_metadata_collection 内部结构）。 */
export interface AiAnnotation {
  tag?: string;
  values?: string[];
  annotation?: string;
  evidence?: { quote?: string } | null;
}

/**
 * 上传制度文档 → 真实文本（「文件上传 + 拆分 section」管道的入口）。
 *  - txt/md/json/csv：浏览器本地读取原文
 *  - PDF/Word/Excel 等二进制：复用 FastGPT 文档解析（document-parse）转 Markdown
 * 失败时抛错，调用方展示错误状态，不再回退 mock 语料库。
 */
export async function parseRuleFileToText(file: File): Promise<string> {
  if (!file) throw new Error('未选择文件');
  if (/\.(txt|md|json|csv)$/i.test(file.name)) {
    return readLocalText(file);
  }
  // 用 document-parse 的配置解析器：补齐默认 chatId（presign 接口要求非空），path 走 vite 代理。
  const config = resolveDocumentParseConfig();
  if (!config.appId) throw new Error('文档解析服务未配置 appId');
  const uploaded = await uploadChatFile(config, file);
  const result = await parseUploadedDocuments({
    uploadedFiles: [{ name: uploaded.name, url: uploaded.url }],
    // 文档解析模板直接返回 Markdown 原文；SSE detail 里是 JSON 数组，用现成提取函数还原正文。
    promptTemplateId: 'uploadReview.documentParseMarkdown',
    collectDetailSections: event => {
      const payloads = extractWorkflowDocumentPayloads(event, {
        fileName: file.name,
        previewUrl: uploaded.url
      });
      return payloads.map(payload => ({
        fileName: payload.fileName || file.name,
        markdown: payload.markdown
      }));
    }
  });
  const markdown = (result.answer || '').trim()
    || result.sections.map(section => section.markdown).join('\n\n');
  if (!markdown) throw new Error('文档解析未返回正文内容');
  return markdown;
}

function readLocalText(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('本地文件读取失败'));
    reader.readAsText(file);
  });
}

/** AI 结果 → 规则草稿：把 tag/evidence 映射为配置页规则模型的 article/text/group。 */
export function annotationsToRules(
  annotations: AiAnnotation[],
  fallbackText = ''
): Array<Pick<BotRuleItem, 'article' | 'text' | 'group'>> {
  return (annotations || [])
    .map(item => {
      const quote = item?.evidence?.quote || '';
      const body = quote.replace(/^第[一二三四五六七八九十百千\d]+条[　\s:：]?/, '').replace(/[。；;]\s*$/, '').trim();
      const article = (quote.match(/^(第[一二三四五六七八九十百千\d]+条)/) || [])[1] || '';
      const values = (item?.values || []).filter(Boolean);
      const text = body || values.join('、') || String(item?.annotation || '').trim() || fallbackText;
      return {
        article,
        text: text ? `${text.replace(/[。；;]\s*$/, '')}。` : '',
        group: groupFromTag(String(item?.tag || ''), text)
      };
    })
    .filter(rule => rule.text);
}

/** tag 名 → 审核要点大类（与前端 RULE_GROUP_ORDER 保持一致）。 */
export function groupFromTag(tag: string, fallbackText: string): string {
  if (/材料|提交|附件|清单|报告|文件|单据/.test(tag)) return '材料完整性';
  if (/审批|决议|审议|报批|程序|备案|决策|前置/.test(tag)) return '流程程序';
  if (/指标|比率|倍数|偿债|负债|流动性|覆盖率/.test(tag)) return '财务指标';
  if (/标准|限额|上限|下限|警戒|%|％|元|倍|率/.test(tag)) return '标准限额';
  return guessGroup(fallbackText);
}

/**
 * 调用「AI辅助文档要素审核」工作流提取规则要点。
 * 走 vite 代理（/api/fastgpt/chat/completions，与 document-parse 一致），dev server 自动携带 API Key。
 * 返回 { documentId, results: [{ sectionId, annotations }] }；
 * 工作流未配置 / 调用失败时抛错，调用方回退本地解析。
 */
/** 规则提取 AI 超时（毫秒）：cloud 慢时单 Section 需 15-30s，超时后回退本地解析。 */
export const RULE_EXTRACT_TIMEOUT_MS = 60_000;

export async function extractRulesFromSections(
  request: RuleExtractRequest,
  fetchImpl: typeof fetch = fetch
): Promise<{ documentId: string; results: Array<{ sectionId: string; annotations: AiAnnotation[] }> }> {
  // 复用 proxy 配置（vite dev 代理携带真实 Key），仅覆盖为规则提取工作流 App ID。
  const config = resolveFastGPTConfig('FASTGPT_CONFIG', { appId: RULE_EXTRACT_APP_ID });
  if (!config.appId) throw new Error('规则提取工作流未配置 appId');
  const controller = new AbortController();
  const timer = globalThis.setTimeout(() => controller.abort(), RULE_EXTRACT_TIMEOUT_MS);
  let response: Response;
  try {
    response = await fetchImpl(`${config.baseUrl}${config.path}`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${config.apiKey}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        chatId: `rule-extract-${Date.now()}`,
        appId: config.appId,
        stream: false,
        detail: true,
        messages: [{ role: 'user', content: JSON.stringify(request) }]
      }),
      signal: controller.signal
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') {
      throw new Error('规则提取超时（超过 60 秒）');
    }
    throw error;
  } finally {
    clearTimeout(timer);
  }
  if (!response.ok) {
    throw new Error(`规则提取工作流调用失败：HTTP ${response.status}`);
  }
  const data = (await response.json()) as {
    responseData?: Array<Record<string, unknown>>;
  };

  // 并行容器结果即各 Section 的 document_metadata_collection 文本，逐个解析。
  const parallel = (data.responseData || []).find(item => Array.isArray(item.parallelResult));
  const results: Array<{ sectionId: string; annotations: AiAnnotation[] }> = [];
  for (const raw of (parallel?.parallelResult as string[] | undefined) || []) {
    const parsed = parseFirstDocumentMetadata(raw);
    if (parsed) results.push(...parsed.results);
  }
  if (!results.length) throw new Error('规则提取工作流未返回 document_metadata_collection');
  return { documentId: '', results };
}

/** 从工作流返回文本中解析 document_metadata_collection（容忍前后杂质/重复片段）。 */
export function parseFirstDocumentMetadata(
  raw: string
): { documentId: string; results: Array<{ sectionId: string; annotations: AiAnnotation[] }> } | null {
  const text = String(raw || '');
  let start = text.indexOf('{');
  while (start >= 0) {
    let depth = 0;
    let inString = false;
    let escape = false;
    for (let index = start; index < text.length; index += 1) {
      const char = text[index];
      if (escape) { escape = false; continue; }
      if (char === '\\') { escape = true; continue; }
      if (char === '"') { inString = !inString; continue; }
      if (inString) continue;
      if (char === '{') depth += 1;
      if (char === '}') depth -= 1;
      if (depth === 0) {
        try {
          const parsed = JSON.parse(text.slice(start, index + 1)) as {
            templateType?: string;
            documentId?: string;
            results?: Array<{ sectionId: string; annotations: AiAnnotation[] }>;
          };
          if (parsed?.templateType === 'document_metadata_collection' && Array.isArray(parsed.results)) {
            return { documentId: parsed.documentId || '', results: parsed.results };
          }
        } catch { /* 跳过非 JSON 片段 */ }
        break;
      }
    }
    start = text.indexOf('{', start + 1);
  }
  return null;
}
