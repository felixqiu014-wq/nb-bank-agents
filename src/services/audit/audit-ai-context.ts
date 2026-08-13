// 申请辅助审核 AI 上下文：只传审核状态摘要，不把原始文件对象或完整页面状态交给模型。

export interface AuditAiContextInput {
  scene: string;
  step: number;
  fileNames?: string[];
  conclusions?: Array<{
    type?: string;
    status?: string;
    desc?: string;
    manual?: boolean;
  }>;
  documentReady?: boolean;
  confirmed?: boolean;
}

export interface AuditAiContext {
  source: 'audit-dashboard';
  scene: string;
  step: number;
  documentReady: boolean;
  confirmed: boolean;
  materialCount: number;
  fileNames: string[];
  conclusionCount: number;
  conclusions: Array<{
    type: string;
    status: string;
    desc: string;
    manual: boolean;
  }>;
}

export function buildAuditAiContext(input: AuditAiContextInput): AuditAiContext {
  const fileNames = (input.fileNames || []).filter(Boolean).slice(0, 20);
  const conclusions = (input.conclusions || []).slice(0, 30).map(item => ({
    type: String(item.type || '未分类'),
    status: String(item.status || 'unknown'),
    desc: String(item.desc || '').slice(0, 500),
    manual: Boolean(item.manual)
  }));
  return {
    source: 'audit-dashboard',
    scene: String(input.scene || ''),
    step: Number.isFinite(input.step) ? input.step : 0,
    documentReady: Boolean(input.documentReady),
    confirmed: Boolean(input.confirmed),
    materialCount: fileNames.length,
    fileNames,
    conclusionCount: conclusions.length,
    conclusions
  };
}
