// 上传审阅页文件 Tab / Sheet Tab 事件。

interface TabReviewFile {
  [key: string]: unknown;
}

interface TabDeps {
  fileTabs?: HTMLElement | null;
  saveMappingDraft: () => unknown;
  setActiveReviewIndex: (value: number) => void;
  setActiveSheetIndex: (value: number) => void;
  /** 多 Sheet 文件的「合并 Sheets」视图开关（字段归一合并审阅视图）。 */
  setMergedSheetView?: (value: boolean) => void;
  /** 多个 DOCX/文档的合并审阅视图。 */
  setMergedDocumentView?: (value: boolean) => void;
  /** 多个表格文件 / Sheet 的合并审阅视图。 */
  setMergedTableView?: (value: boolean) => void;
  renderTabs: () => unknown;
  renderActiveFile: () => unknown;
  getReviewFiles: () => TabReviewFile[];
  getActiveReviewIndex: () => number;
  reviewCanvas: HTMLElement;
  uploadStage: HTMLElement;
}

export function createUploadReviewTabEvents(deps: TabDeps) {
  if (!deps) throw new Error('缺少上传审阅 Tab 事件依赖对象');

  function bindFileTabsEvents(): void {
    if (!deps.fileTabs) return;
    deps.fileTabs.querySelectorAll<HTMLButtonElement>('button').forEach(button => (
      button.addEventListener('click', () => {
        deps.saveMappingDraft();
        if (button.dataset.mergeDocument !== undefined) {
          deps.setMergedDocumentView?.(true);
          deps.setMergedTableView?.(false);
          deps.renderTabs();
          deps.renderActiveFile();
          return;
        }
        if (button.dataset.mergeTable !== undefined) {
          deps.setMergedTableView?.(true);
          deps.setMergedDocumentView?.(false);
          deps.renderTabs();
          deps.renderActiveFile();
          return;
        }
        if (button.dataset.exitMergeView !== undefined) {
          deps.setMergedTableView?.(false);
          deps.setMergedDocumentView?.(false);
          deps.renderTabs();
          deps.renderActiveFile();
          return;
        }
        deps.setMergedDocumentView?.(false);
        deps.setMergedTableView?.(false);
        deps.setActiveReviewIndex(Number(button.dataset.index));
        deps.setActiveSheetIndex(0);
        deps.renderTabs();
        deps.renderActiveFile();
      })
    ));

    deps.fileTabs.querySelectorAll<HTMLElement>('.tab-close').forEach(close => (
      close.addEventListener('click', event => {
        event.stopPropagation();
        deps.saveMappingDraft();
        const index = Number(close.dataset.close);
        const files = deps.getReviewFiles();
        files.splice(index, 1);
        if (!files.length) {
          deps.reviewCanvas.classList.remove('show');
          deps.uploadStage.classList.remove('hidden-after-review');
          return;
        }
        deps.setActiveReviewIndex(Math.max(
          0,
          Math.min(deps.getActiveReviewIndex(), files.length - 1)
        ));
        deps.setActiveSheetIndex(0);
        deps.renderTabs();
        deps.renderActiveFile();
      })
    ));
  }

  function bindInlineSheetTabsEvents(container: HTMLElement | null): void {
    if (!container) return;
    container.querySelectorAll<HTMLButtonElement>('button').forEach(button => (
      button.addEventListener('click', () => {
        deps.saveMappingDraft();
        // 「合并 Sheets」虚拟 tab：切换到合并审阅视图，不改变真实 sheet 下标。
        if (button.dataset.mergeSheet !== undefined) {
          deps.setMergedSheetView?.(true);
          deps.setMergedTableView?.(false);
          deps.renderActiveFile();
          return;
        }
        if (button.dataset.mergeTable !== undefined) {
          deps.setMergedTableView?.(true);
          deps.setMergedSheetView?.(false);
          deps.renderTabs();
          deps.renderActiveFile();
          return;
        }
        if (button.dataset.exitSheetMerge !== undefined) {
          deps.setMergedSheetView?.(false);
          deps.renderActiveFile();
          return;
        }
        deps.setMergedSheetView?.(false);
        deps.setActiveSheetIndex(Number(button.dataset.sheet));
        deps.renderActiveFile();
      })
    ));
  }

  return { bindFileTabsEvents, bindInlineSheetTabsEvents };
}
