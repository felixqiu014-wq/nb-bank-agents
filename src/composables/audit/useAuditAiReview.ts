// 申请辅助审核 · AI 编排：AI 辅助审批 / 增量解析 / checklist 规则匹配。
// 自 AuditView 下沉（代码量审查报告疑点 1），View 只保留场景编排与事件绑定。

import { ref, type Ref } from 'vue';
import type { AuditConclusion } from '../../services/audit/audit-data';
import type { ChecklistGroup } from '../../bot/checklist-bridge';
import { collectAuditItems } from '../../services/audit/audit-domain';

/** 审阅面板内核能力子集（兼容 View 侧 UploadReviewPanelApi 超集）。 */
export interface AuditReviewPanelApi {
  getDocumentSections: () => {
    sections: Array<{ sectionId: string; text: string }>;
    documentId: string;
    fileName: string;
    ready: boolean;
  };
  getDocumentText: () => { text: string; fileName: string };
}

export interface UseAuditAiReviewOptions {
  conclusions: Ref<AuditConclusion[]>;
  toast: (message: string) => void;
  panelReady: Ref<boolean>;
  getPanel: () => AuditReviewPanelApi | null;
  actionLabel: Ref<string>;
  actionChip: Ref<HTMLElement | null>;
  overallText: Ref<HTMLElement | null>;
  pendingDocText: Ref<string>;
  invalidateAuditConfirmation: () => void;
  restoreAuditConfirmation: (documentId: string, fileName: string, showToast?: boolean) => boolean;
  requestFocusText: (text: string) => void;
  getChecklist: () => ChecklistGroup[];
}

export interface UseAuditAiReviewController {
  aiReviewRunning: Ref<boolean>;
  runAiReview: () => Promise<void>;
  runAuditReviewWithSections: (sections: Array<{ sectionId: string; text: string }>) => Promise<void>;
  /** 取消未完成的 AI 审批并清理临时状态（场景切换 / 重审 / 卸载时调用）。 */
  cancel: () => void;
  /** 删除某条 AI 结论时同步清理内部卡片缓存（结论卡删除按钮回调）。 */
  removeAiCard: (id: string) => void;
  /** 读取 AI 编排内部记录的上次审批文档标识（确认快照回退用）。 */
  getPendingDocument: () => { documentId: string; fileName: string };
}

/** 清洗 AI 批注中的「审核说明」前缀，保留纯说明文本。 */
export function cleanExplanation(value: unknown): string {
  return String(value ?? '').replace(/^审核说明\s*[：:]\s*/, '').trim();
}

export function useAuditAiReview(options: UseAuditAiReviewOptions): UseAuditAiReviewController {
  const {
    conclusions,
    toast,
    panelReady,
    getPanel,
    actionLabel,
    actionChip,
    overallText,
    pendingDocText,
    invalidateAuditConfirmation,
    restoreAuditConfirmation,
    requestFocusText,
    getChecklist
  } = options;

  const aiReviewRunning = ref(false);
  let auditAbortController: AbortController | null = null;
  let auditReviewRunId = 0;
  let pendingAuditDocId = '';
  let pendingAuditFileName = '';
  let aiCards: AuditConclusion[] = [];
  let aiSeenItems = new Set<string>();
  let aiSeq = 0;
  let aiParseTimer: ReturnType<typeof setTimeout> | undefined;
  let aiCurrentAnswer = '';
  let aiFocusedFirst = false;
  let aiManualCards: AuditConclusion[] = [];

  /* ---------- L1 联动：AI 结论按已确认要点清单标注触发规则 ---------- */
  const checklistCursor = new Map<string, number>();

  /** 结论归入清单大类，按轮询顺序标注可点击的制度规则（demo 级启发式，无真实请求）。 */
  function annotateWithChecklist(): void {
    const checklist = getChecklist();
    if (!checklist.length) return;
    checklistCursor.clear();
    aiCards.forEach(card => {
      if (card.ruleName) return;
      const group = matchChecklistGroup(card.type);
      const rules = group.rules;
      const index = (checklistCursor.get(group.group) || 0) % rules.length;
      checklistCursor.set(group.group, index + 1);
      const rule = rules[index];
      if (rule) {
        card.ruleName = rule.docName.replace(/[《》]/g, '');
        card.ruleRef = `${rule.article}　${rule.text}`;
      }
    });
  }

  function matchChecklistGroup(type: string): ChecklistGroup {
    const checklist = getChecklist();
    return checklist.find(group => group.group === type)
      || checklist.find(group => group.group.includes(type) || type.includes(group.group))
      || checklist[0];
  }

  function scheduleAiIncrementalParse(): void {
    if (aiParseTimer) return;
    // 捕获发起定时器时的 run 标识：定时器回调只有在仍是最新一次 run 时才允许写状态，
    // 避免上一轮 run 遗留的定时器在新 run 期间把旧解析结果写进 conclusions（结论闪退/竞态）。
    const runToken = auditReviewRunId;
    aiParseTimer = setTimeout(() => {
      aiParseTimer = undefined;
      if (runToken !== auditReviewRunId) return;
      const items = collectAuditItems(aiCurrentAnswer);
      let added = 0;
      for (const item of items) {
        const key = `${item.tag}::${item.values.join('|')}`;
        if (aiSeenItems.has(key)) continue;
        aiSeenItems.add(key);
        const evidence = item.evidence && typeof item.evidence === 'object'
          ? item.evidence as Record<string, unknown>
          : null;
        aiCards.push({
          id: `cc-ai-${Date.now()}-${aiSeq++}`,
          type: item.tag,
          desc: item.values.join('；'),
          explanation: cleanExplanation(item.annotation),
          status: 'warn',
          ref: '',
          quote: typeof evidence?.quote === 'string' ? evidence.quote : item.values[0] || '',
          manual: false,
          ai: true
        });
        added += 1;
      }
      if (added) {
        annotateWithChecklist();
        conclusions.value = [...aiCards, ...aiManualCards];
        const firstCard = aiCards.find(c => c.quote);
        if (firstCard && !aiFocusedFirst) {
          aiFocusedFirst = true;
          document.querySelectorAll('.conclusion-card.is-active').forEach(el => el.classList.remove('is-active'));
          const target = Array.from(document.querySelectorAll<HTMLElement>('.conclusion-card'))
            .find(element => element.dataset.id === firstCard.id);
          if (target) target.classList.add('is-active');
          requestFocusText(firstCard.quote);
        }
        toast(`AI 辅助审批中… 已识别 ${aiCards.length} 项审核要素`);
      }
    }, 200);
  }

  async function runAuditReviewWithSections(sections: Array<{ sectionId: string; text: string }>): Promise<void> {
    if (!sections.length) {
      toast('未获取到可审核的文档 Section，请先在上传审阅页完成解析');
      return;
    }
    const runId = ++auditReviewRunId;
    invalidateAuditConfirmation();
    // 清理上一轮未触发的增量解析定时器：只重置引用会让旧定时器在新 run 期间继续写状态。
    if (aiParseTimer) clearTimeout(aiParseTimer);
    aiParseTimer = undefined;
    aiCards = [];
    aiSeenItems = new Set();
    aiSeq = 0;
    aiCurrentAnswer = '';
    aiFocusedFirst = false;
    aiManualCards = conclusions.value.filter(c => c.manual);
    conclusions.value = [...aiManualCards];
    // 新一轮运行先把状态条收敛为「审批中」：结论已在上面清空（待流式重建），
    // 若状态条仍残留上一轮「AI 已完成/失败」文案，会让用户误以为结论闪退。
    actionLabel.value = 'AI 审批中…';
    actionChip.value?.classList.remove('is-refer', 'is-approve', 'is-return');
    try {
      const { streamAuditReview } = await import('../../services/audit/audit-review');
      if (runId !== auditReviewRunId) return;
      toast(`AI 辅助审批中… 共 ${sections.length} 个 Section，结果将分批返回`);
      const payload = { documentId: pendingAuditDocId || '', filename: pendingAuditFileName || '', target: 'audit', sections };
      const controller = new AbortController();
      auditAbortController = controller;
      const answer = await streamAuditReview(payload, (_delta, acc) => {
        if (controller.signal.aborted || runId !== auditReviewRunId) return;
        aiCurrentAnswer = acc;
        scheduleAiIncrementalParse();
      }, controller.signal);
      if (controller.signal.aborted || runId !== auditReviewRunId) return;
      aiCurrentAnswer = answer;
      if (aiParseTimer) clearTimeout(aiParseTimer);
      aiParseTimer = undefined;
      scheduleAiIncrementalParse();
      await new Promise(resolve => setTimeout(resolve, 260));
      if (!aiCards.length) {
        actionLabel.value = '未形成明确结论 · 转人工复核';
        actionChip.value?.classList.remove('is-refer', 'is-approve', 'is-return');
        actionChip.value?.classList.add('is-refer');
        toast('AI 审批完成：未识别到明确审核要素，请补充材料或转人工复核');
        return;
      }
      actionLabel.value = 'AI 已完成 · 待人工确认';
      actionChip.value?.classList.remove('is-refer', 'is-approve', 'is-return');
      actionChip.value?.classList.add('is-refer');
      const overall = overallText.value?.textContent?.trim() || '';
      if ((!overall || overall === '待上传材料并完成 AI 审批后生成总体意见。') && overallText.value) {
        overallText.value.textContent = `AI 已识别 ${aiCards.length} 项审核要素，请逐条复核后确认；存疑项已在右侧结论卡标注。`;
      }
      toast(`AI 辅助审批完成：识别 ${aiCards.length} 项审核要素`);
    } catch (error) {
      if (!(error instanceof DOMException && error.name === 'AbortError')) {
        actionLabel.value = 'AI 审批失败 · 转人工复核';
        actionChip.value?.classList.remove('is-refer', 'is-approve', 'is-return');
        actionChip.value?.classList.add('is-return');
        toast(`AI 辅助审批失败：${error instanceof Error ? error.message : String(error)}`);
      }
    } finally {
      if (runId === auditReviewRunId) {
        aiReviewRunning.value = false;
        auditAbortController = null;
      }
    }
  }

  async function runAiReview(): Promise<void> {
    if (aiReviewRunning.value) return;
    if (!panelReady.value) {
      toast('请先上传合同材料并完成解析（进入审批意见页）');
      return;
    }
    aiReviewRunning.value = true;
    try {
      const result = getPanel()?.getDocumentSections?.();
      if (!result?.ready || !result.sections?.length) {
        toast('未获取到可审核的文档 Section：请先上传合同材料并在审阅页完成解析，稍后再试');
        return;
      }
      pendingAuditDocId = result.documentId || '';
      pendingAuditFileName = result.fileName || '';
      if (!conclusions.value.length
        && restoreAuditConfirmation(pendingAuditDocId, pendingAuditFileName, true)) {
        const textResult = getPanel()?.getDocumentText();
        if (textResult?.text) pendingDocText.value = textResult.text;
        return;
      }
      await runAuditReviewWithSections(result.sections);
    } catch (error) {
      toast(`AI 辅助审批失败：${error instanceof Error ? error.message : String(error)}`);
    } finally {
      aiReviewRunning.value = false;
    }
  }

  function cancel(): void {
    auditReviewRunId += 1;
    auditAbortController?.abort();
    auditAbortController = null;
    if (aiParseTimer) clearTimeout(aiParseTimer);
    aiParseTimer = undefined;
    aiReviewRunning.value = false;
  }

  function removeAiCard(id: string): void {
    aiCards = aiCards.filter(c => c.id !== id);
    aiManualCards = aiManualCards.filter(c => c.id !== id);
  }

  function getPendingDocument(): { documentId: string; fileName: string } {
    return { documentId: pendingAuditDocId, fileName: pendingAuditFileName };
  }

  return {
    aiReviewRunning,
    runAiReview,
    runAuditReviewWithSections,
    cancel,
    removeAiCard,
    getPendingDocument
  };
}
