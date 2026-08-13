// 上传审阅页文件入口动作：选择文件、文件输入变更、拖拽上传。

import type { UploadReviewSlotManager } from '../../types/upload-review';

interface FileActionDeps {
  fileInput: HTMLInputElement;
  reviewCanvas?: HTMLElement | null;
  uploadBox: HTMLElement;
  handleFiles: (files: File[]) => unknown;
}

function fileArray(value: FileList | File[] | null | undefined): File[] {
  return Array.from(value || []).filter((file): file is File => file instanceof File);
}

export function createUploadReviewFileActions(deps: FileActionDeps) {
  if (!deps) throw new Error('缺少上传审阅文件入口依赖对象');

  function openFileDialog(): void {
    deps.fileInput.click();
  }

  function resolveUploadFiles(fileList: FileList | File[] | null): File[] {
    // 审阅画布已展开后，侧栏“追加文件”不再受资料卡完整性限制。
    if (deps.reviewCanvas?.classList.contains('show')) return fileArray(fileList);

    // 上传阶段只负责把文件放进资料卡；不自动解析，由用户点击“开始解析”。
    const manager: UploadReviewSlotManager | undefined = window.uploadSlotManager;
    manager?.assignFiles?.(fileArray(fileList));
    return [];
  }

  function handleFileInputChange(): void {
    const files = resolveUploadFiles(deps.fileInput.files);
    if (files.length) deps.handleFiles(files);
    deps.fileInput.value = '';
  }

  function handleUploadDragOver(event: DragEvent): void {
    event.preventDefault();
    deps.uploadBox.classList.add('dragover');
  }

  function handleUploadDragLeave(): void {
    deps.uploadBox.classList.remove('dragover');
  }

  function handleUploadDrop(event: DragEvent): void {
    event.preventDefault();
    deps.uploadBox.classList.remove('dragover');
    const files = resolveUploadFiles(event.dataTransfer?.files || null);
    if (files.length) deps.handleFiles(files);
  }

  return {
    openFileDialog,
    handleFileInputChange,
    handleUploadDragOver,
    handleUploadDragLeave,
    handleUploadDrop
  };
}
