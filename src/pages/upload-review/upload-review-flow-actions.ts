// 上传审阅页流程动作：确认审阅结果与进入下一业务步骤。
//
// AI 归一结果是辅助建议，不是确认门禁。用户点击“确认审阅”即表示接受当前结果：
// 先清除 AI 临时待确认标记，再走既有落库流程；成功落库后由页面同步更新学习字典。
// AI 的低置信/未匹配状态仍可用于展示提示，但不能阻止用户确认或造成按钮死锁。

import type { UploadReviewConfirmedData } from '../../types/upload-review';

interface FlowDeps {
  reviewContent: HTMLElement;
  buildJsonFromTable: (table: HTMLTableElement) => unknown;
  saveConfirmedReviewData: () => UploadReviewConfirmedData & {
    tables?: unknown[];
    documents?: unknown[];
    extractions?: { fields?: unknown[] };
  };
  reviewSubtitle: HTMLElement;
  confirmReviewBtn: HTMLElement;
  nextStepBtn: HTMLElement;
  getReviewNextUrl: () => string;
}

/** AI 归一过程中产生的临时提示字段；用户确认时可接受当前结果并固化。 */
export interface PendingAiReviewField {
  /** 列序号（0-based，对应 .key-row .key-input 顺序）。 */
  index: number;
  /** 原表头（.original-head 对应列；缺失时回退「第 N 列」）。 */
  header: string;
  /** 当前标签值。 */
  tag: string;
  /** review=低置信/需确认（ai-review）· empty=未匹配/空标签（ai-empty）。 */
  state: 'review' | 'empty';
  /** 对应输入框（供人工处理后清除状态）。 */
  input: HTMLInputElement;
}

/** 阻断标记：reviewContent.dataset 上的可观察待复核数量（0 时移除，供 UI 断言/自动化/测试）。 */
const PENDING_REVIEW_ATTR = 'aiReviewPending';

/**
 * 收集 AI 归一提示字段，供页面提示、状态同步和测试使用。
 * 判定依据（与 ai-result-components-contract.md §3.2 AiFieldValue.needsReview 对齐）：
 * - .ai-review：低置信/标签建议；
 * - .ai-empty：AI 未匹配/空标签建议。
 * 这两个 class 由 field-annotation 链路写入，确认时清除；人工编辑也可提前清除。
 */
export function collectPendingAiReviewFields(root: ParentNode): PendingAiReviewField[] {
  const fields: PendingAiReviewField[] = [];
  root.querySelectorAll<HTMLTableElement>('.review-table').forEach(table => {
    const inputs = Array.from(table.querySelectorAll<HTMLInputElement>('.key-row .key-input'));
    const headCells = Array.from(table.querySelectorAll<HTMLTableCellElement>('.original-head th, .original-head td'))
      .filter(cell => !cell.classList.contains('control-cell'));
    inputs.forEach((input, index) => {
      const review = input.classList.contains('ai-review');
      const empty = input.classList.contains('ai-empty');
      if (!review && !empty) return;
      fields.push({
        index,
        header: headCells[index]?.textContent?.trim() || `第 ${index + 1} 列`,
        tag: input.value.trim(),
        state: review ? 'review' : 'empty',
        input
      });
    });
  });
  return fields;
}

export function createUploadReviewFlowActions(deps: FlowDeps) {
  if (!deps) throw new Error('缺少上传审阅流程依赖对象');

  /** 实时待人工复核字段。 */
  function pendingAiReview(): PendingAiReviewField[] {
    return collectPendingAiReviewFields(deps.reviewContent);
  }

  /** 同步阻断标记：dataset.aiReviewPending = 未处理数量（0 时移除）。 */
  function syncPendingReviewMark(): void {
    const count = pendingAiReview().length;
    if (count > 0) deps.reviewContent.dataset[PENDING_REVIEW_ATTR] = String(count);
    else delete deps.reviewContent.dataset[PENDING_REVIEW_ATTR];
  }

  /**
   * 人工编辑输入框 → 提前清除该字段 AI 临时提示状态。
   * 仅在输入框有非空、非 field_NNN 占位内容时生效；清除后同步提示标记。
   * 与 annotation-actions.bindFieldManualEditClear 语义一致，此处为页面自动接线
   * （flow-actions 持有 #reviewContent，无需宿主额外调用）。
   */
  function bindManualReviewClear(): () => void {
    const handler = (event: Event): void => {
      const input = event.target;
      if (!(input instanceof HTMLInputElement) || !input.classList.contains('key-input')) return;
      if (!input.classList.contains('ai-review') && !input.classList.contains('ai-empty')) return;
      const value = input.value.trim();
      if (!value || /^field_\d+$/i.test(value)) return;
      input.classList.remove('ai-review', 'ai-empty');
      input.title = '';
      input.closest('.mapping-cell')?.querySelectorAll('.ai-review-badge').forEach(badge => badge.remove());
      syncPendingReviewMark();
    };
    deps.reviewContent.addEventListener('input', handler, true);
    return () => deps.reviewContent.removeEventListener('input', handler, true);
  }

  const unbindManualReviewClear = bindManualReviewClear();

  function clearAiReviewMarkers(): void {
    deps.reviewContent.querySelectorAll<HTMLInputElement>('.key-row .key-input').forEach(input => {
      input.classList.remove('ai-review', 'ai-empty');
      input.title = '';
      input.closest('.mapping-cell')?.querySelectorAll('.ai-review-badge').forEach(badge => badge.remove());
    });
    syncPendingReviewMark();
  }

  function confirmReviewAction(): boolean {
    // 确认即接受当前 AI 归一结果：AI 标记仅是临时提示，不能阻止用户固化结果。
    clearAiReviewMarkers();
    deps.confirmReviewBtn.title = '';
    const tables = Array.from(deps.reviewContent.querySelectorAll<HTMLTableElement>('.review-table'));
    tables.forEach(table => {
      if (table.querySelector('.key-row')) {
        table.dataset.confirmedRecords = JSON.stringify(deps.buildJsonFromTable(table));
      }
    });
    const confirmedData = deps.saveConfirmedReviewData();
    const documentCount = confirmedData.documents?.length || 0;
    const extractionCount = confirmedData.extractions?.fields?.length || 0;
    const summary = [
      confirmedData.tables?.length ? `${confirmedData.tables.length} 个数据表` : '',
      documentCount ? `${documentCount} 份文本画布` : '',
      extractionCount ? `${extractionCount} 条元数据` : ''
    ].filter(Boolean).join('、');
    deps.reviewSubtitle.textContent = summary
      ? `已确认并保存 ${summary}，可进入后续业务分析。`
      : '已确认解析结果，可进入后续业务分析。';
    deps.confirmReviewBtn.style.display = 'none';
    deps.nextStepBtn.classList.add('show');
    return true;
  }

  function nextStepAction(event: Event): void {
    // 进入下一页必须来自用户真实点击，禁止脚本直接调用或合成 click 自动跳转。
    if (!event.isTrusted) return;
    // 只有确认成功后显示的下一步按钮才允许跳转，避免直接调用动作绕过确认。
    if (!deps.nextStepBtn.classList.contains('show')) return;
    window.location.href = deps.getReviewNextUrl();
  }

  return { confirmReviewAction, nextStepAction, unbindManualReviewClear };
}
