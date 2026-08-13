// 上传审阅页文件 Tab / Sheet Tab 事件。

interface TabReviewFile {
  [key: string]: unknown;
}

interface TabDeps {
  fileTabs?: HTMLElement | null;
  saveMappingDraft: () => unknown;
  setActiveReviewIndex: (value: number) => void;
  setActiveSheetIndex: (value: number) => void;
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
        deps.setActiveSheetIndex(Number(button.dataset.sheet));
        deps.renderActiveFile();
      })
    ));
  }

  return { bindFileTabsEvents, bindInlineSheetTabsEvents };
}
