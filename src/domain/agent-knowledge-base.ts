import type { KnowledgeBaseMeta } from '../bot/ai-config-data';
import { parseRuleDocument } from '../bot/rule-knowledge';

export type KnowledgeDocumentStatus = 'ready' | 'processing' | 'failed' | 'local';
export type KnowledgeDocumentCategory = 'business' | 'rule' | 'mapping';

export interface AgentKnowledgeRule {
  id: string;
  article: string;
  text: string;
  group: string;
  enabled: boolean;
  confirmed: boolean;
}

export interface AgentKnowledgeDocument {
  id: string;
  agentKey: string;
  category: KnowledgeDocumentCategory;
  name: string;
  description: string;
  source: string;
  type: string;
  mimeType: string;
  sizeLabel: string;
  updatedAt: string;
  chunks: number;
  status: KnowledgeDocumentStatus;
  previewText: string;
  rules?: AgentKnowledgeRule[];
}

export interface AgentKnowledgeProfile {
  libraryName: string;
  previewTitle: string;
  previewSubtitle: string;
}

export const AGENT_KNOWLEDGE_STORAGE_KEY = 'bon_agent_knowledge_documents_v1';

const previewProfiles: Record<string, AgentKnowledgeProfile> = {
  forecast: { libraryName: '资金预测口径知识库', previewTitle: '资金预测资料预览', previewSubtitle: '查看资金预测 Agent 当前挂载的业务资料与解析片段' },
  financing: { libraryName: '融资业务知识库', previewTitle: '融资业务知识库预览', previewSubtitle: '查看融资管理 Agent 当前挂载的合同、台账与利率资料' },
  analysis: { libraryName: '经营分析口径知识库', previewTitle: '经营分析资料预览', previewSubtitle: '查看经营分析 Agent 当前挂载的报表口径与指标资料' },
  audit: { libraryName: '公司审核知识库', previewTitle: '申请材料知识库预览', previewSubtitle: '查看申请辅助审核 Agent 当前挂载的制度、清单与白名单资料' },
  reimburse: { libraryName: '费用报销知识库', previewTitle: '费用报销资料预览', previewSubtitle: '查看发票报销 Agent 当前挂载的费用制度与校验规则' },
  'upload-review': { libraryName: '文档审阅知识库', previewTitle: '文档审阅资料预览', previewSubtitle: '查看文档审阅 Agent 当前挂载的字段和文档规则' }
};

const extensionLabels: Record<string, string> = {
  md: 'MD', txt: 'TXT', csv: 'CSV', pdf: 'PDF', doc: 'DOC', docx: 'DOCX', xls: 'XLS', xlsx: 'XLSX'
};

function isKnowledgeDocument(value: unknown): value is AgentKnowledgeDocument {
  if (!value || typeof value !== 'object') return false;
  const candidate = value as Partial<AgentKnowledgeDocument>;
  return typeof candidate.id === 'string'
    && typeof candidate.agentKey === 'string'
    && typeof candidate.name === 'string'
    && typeof candidate.description === 'string'
    && typeof candidate.source === 'string'
    && typeof candidate.type === 'string'
    && typeof candidate.mimeType === 'string'
    && typeof candidate.sizeLabel === 'string'
    && typeof candidate.updatedAt === 'string'
    && typeof candidate.chunks === 'number'
    && ['ready', 'processing', 'failed', 'local'].includes(String(candidate.status))
    && typeof candidate.previewText === 'string';
}

function normalizeKnowledgeDocument(value: AgentKnowledgeDocument): AgentKnowledgeDocument {
  const category = (value as Partial<AgentKnowledgeDocument>).category;
  const rules = Array.isArray(value.rules) ? value.rules.filter(rule => rule && typeof rule.id === 'string' && typeof rule.article === 'string' && typeof rule.text === 'string').map(rule => ({ ...rule, enabled: rule.enabled !== false, confirmed: rule.confirmed === true })) : undefined;
  return { ...value, category: category === 'rule' || category === 'mapping' ? category : 'business', rules };
}

export function loadAgentKnowledgeDocuments(): AgentKnowledgeDocument[] {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(AGENT_KNOWLEDGE_STORAGE_KEY) || '[]');
    return Array.isArray(value) ? value.filter(isKnowledgeDocument).map(normalizeKnowledgeDocument) : [];
  } catch {
    return [];
  }
}

export function saveAgentKnowledgeDocuments(documents: AgentKnowledgeDocument[]): void {
  localStorage.setItem(AGENT_KNOWLEDGE_STORAGE_KEY, JSON.stringify(documents));
}

export function getAgentKnowledgeProfile(agentKey: string, agentName = '当前 Agent'): AgentKnowledgeProfile {
  return previewProfiles[agentKey] || {
    libraryName: `${agentName}业务知识库`,
    previewTitle: `${agentName}资料预览`,
    previewSubtitle: `查看${agentName}当前挂载的业务资料与解析片段`
  };
}

export function catalogKnowledgeDocument(agentKey: string, meta: KnowledgeBaseMeta): AgentKnowledgeDocument {
  return {
    id: `catalog-${agentKey}-${meta.id}`,
    agentKey,
    category: meta.type === 'mapping' ? 'mapping' : 'business',
    name: meta.source,
    description: meta.description,
    source: meta.source,
    type: fileExtension(meta.source),
    mimeType: '',
    sizeLabel: '平台目录',
    updatedAt: meta.updatedAt,
    chunks: meta.chunks,
    status: 'ready',
    previewText: `《${meta.label}》\n\n${meta.description}\n\n来源文件：${meta.source}\n更新时间：${meta.updatedAt}\n已建立 ${meta.chunks} 个知识片段。`
  };
}

export function createUploadedKnowledgeDocument(agentKey: string, file: File, description: string, previewText: string, category: KnowledgeDocumentCategory = 'business'): AgentKnowledgeDocument {
  const now = new Date();
  const text = previewText.trim();
  const documentId = `uploaded-${agentKey}-${Date.now()}`;
  const parsedRules = category === 'rule' ? parseRuleDocument(file.name, text).rules.map((rule, index) => ({ ...rule, id: `rule-${documentId}-${index + 1}`, enabled: true, confirmed: false })) : undefined;
  return {
    id: documentId,
    agentKey,
    category,
    name: file.name,
    description: description.trim() || '当前 Agent 上传的业务知识文档。',
    source: file.name,
    type: fileExtension(file.name),
    mimeType: file.type || 'application/octet-stream',
    sizeLabel: formatFileSize(file.size),
    updatedAt: now.toISOString().slice(0, 10),
    chunks: text ? Math.max(1, text.split(/\n{2,}/).filter(Boolean).length) : 0,
    status: 'local',
    previewText: text || '文件已登记到当前 Agent，等待知识库解析服务生成内容预览。',
    rules: parsedRules
  };
}

export function fileExtension(fileName: string): string {
  const extension = fileName.split('.').pop()?.toLowerCase() || 'file';
  return extensionLabels[extension] || extension.toUpperCase();
}

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function knowledgeStatusLabel(status: KnowledgeDocumentStatus): string {
  return ({ ready: '已解析', processing: '解析中', failed: '解析失败', local: '本地待解析' } as Record<KnowledgeDocumentStatus, string>)[status];
}
