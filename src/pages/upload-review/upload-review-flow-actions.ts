// 上传审阅页流程动作：确认审阅结果与进入下一业务步骤。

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

export function createUploadReviewFlowActions(deps: FlowDeps) {
  if (!deps) throw new Error('缺少上传审阅流程依赖对象');

  function confirmReviewAction(): void {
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
  }

  function nextStepAction(event: Event): void {
    // 进入下一页必须来自用户真实点击，禁止脚本直接调用或合成 click 自动跳转。
    if (!event.isTrusted) return;
    window.location.href = deps.getReviewNextUrl();
  }

  return { confirmReviewAction, nextStepAction };
}
