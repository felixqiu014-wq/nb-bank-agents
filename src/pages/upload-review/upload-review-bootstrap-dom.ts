// Bootstrap DOM 契约：集中管理上传审阅内核需要的静态节点。
// 组件宿主传入 scope 时，所有查询都限制在宿主内，避免多个抽屉/面板互相取错节点。

export interface UploadReviewBootstrapDom {
  root: Document | HTMLElement;
  uploadStage: HTMLElement;
  uploadBox: HTMLElement;
  fileInput: HTMLInputElement;
  taskQueue: HTMLElement;
  rollerWindow: HTMLElement;
  rollerTrack: HTMLElement;
  uploadMain: HTMLElement;
  uploadSub: HTMLElement;
  fileName: HTMLElement;
  reviewCanvas: HTMLElement;
  sideAddFile: HTMLElement;
  reviewSubtitle: HTMLElement;
  fileTabs: HTMLElement;
  fileInfoTitle: HTMLElement;
  fileInfoSummary: HTMLElement;
  warningList: HTMLElement;
  reviewContent: HTMLElement;
  reviewBody: HTMLElement;
  reviewSide: HTMLElement;
  reviewSideToggle: HTMLElement;
  tagPanel: HTMLElement;
  documentOutlinePanel: HTMLElement;
  documentOutline: HTMLElement;
  documentRemarkPanel: HTMLElement;
  confirmReviewBtn: HTMLElement;
  nextStepBtn: HTMLElement;
  sheetTabs: HTMLElement;
  templateNameInput: HTMLInputElement;
  templateSelect: HTMLSelectElement;
  templateFileInput: HTMLInputElement;
  templateMessage: HTMLElement;
  tagInput: HTMLInputElement;
  tagList: HTMLElement;
  tagGroupList: HTMLElement;
  tagGroupInput: HTMLInputElement;
  addTagGroupBtn: HTMLElement;
}

type BootstrapRoot = Document | HTMLElement;

export function createUploadReviewBootstrapDom(
  scope: HTMLElement | null = null
): UploadReviewBootstrapDom {
  const root: BootstrapRoot = scope || document;
  const query = <T extends Element>(selector: string): T | null => (
    root.querySelector<T>(selector)
  );
  const required = <T extends Element>(selector: string, label: string): T => {
    const element = query<T>(selector);
    if (!element) {
      throw new Error(`上传审阅 Bootstrap 缺少 DOM 节点：${label}（${selector}）`);
    }
    return element;
  };
  const requiredInput = (selector: string, label: string): HTMLInputElement => {
    const element = required<HTMLElement>(selector, label);
    if (!(element instanceof HTMLInputElement)) {
      throw new Error(`上传审阅 Bootstrap DOM 类型错误：${label} 必须是 input（${selector}）`);
    }
    return element;
  };
  const requiredSelect = (selector: string, label: string): HTMLSelectElement => {
    const element = required<HTMLElement>(selector, label);
    if (!(element instanceof HTMLSelectElement)) {
      throw new Error(`上传审阅 Bootstrap DOM 类型错误：${label} 必须是 select（${selector}）`);
    }
    return element;
  };

  return {
    root,
    uploadStage: required<HTMLElement>('.upload-stage', '上传阶段'),
    uploadBox: required<HTMLElement>('#uploadBox', '上传框'),
    fileInput: requiredInput('#fileInput', '文件输入框'),
    taskQueue: required<HTMLElement>('#taskQueue', '任务队列'),
    rollerWindow: required<HTMLElement>('#rollerWindow', '任务滚轮窗口'),
    rollerTrack: required<HTMLElement>('#rollerTrack', '任务滚轮轨道'),
    uploadMain: required<HTMLElement>('#uploadMain', '上传状态标题'),
    uploadSub: required<HTMLElement>('#uploadSub', '上传状态说明'),
    fileName: required<HTMLElement>('#fileName', '上传文件名'),
    reviewCanvas: required<HTMLElement>('#reviewCanvas', '审阅画布'),
    sideAddFile: required<HTMLElement>('#sideAddFile', '审阅区添加文件按钮'),
    reviewSubtitle: required<HTMLElement>('#reviewSubtitle', '审阅说明'),
    fileTabs: required<HTMLElement>('#fileTabs', '文件标签页'),
    fileInfoTitle: required<HTMLElement>('#fileInfoTitle', '文件信息标题'),
    fileInfoSummary: required<HTMLElement>('#fileInfoSummary', '文件信息摘要'),
    warningList: required<HTMLElement>('#warningList', '审阅提示列表'),
    reviewContent: required<HTMLElement>('#reviewContent', '审阅内容'),
    reviewBody: required<HTMLElement>('#reviewBody', '审阅主体'),
    reviewSide: required<HTMLElement>('#reviewSide', '审阅侧栏'),
    reviewSideToggle: required<HTMLElement>('#reviewSideToggle', '侧栏切换按钮'),
    tagPanel: required<HTMLElement>('#tagPanel', '字段标签面板'),
    documentOutlinePanel: required<HTMLElement>('#documentOutlinePanel', '文档目录面板'),
    documentOutline: required<HTMLElement>('#documentOutline', '文档目录'),
    documentRemarkPanel: required<HTMLElement>('#documentRemarkPanel', '文档批注面板'),
    confirmReviewBtn: required<HTMLElement>('#confirmReviewBtn', '确认审阅按钮'),
    nextStepBtn: required<HTMLElement>('#nextStepBtn', '下一步按钮'),
    sheetTabs: required<HTMLElement>('#sheetTabs', 'Sheet 标签页'),
    templateNameInput: requiredInput('#templateNameInput', '模板名称输入框'),
    templateSelect: requiredSelect('#templateSelect', '模板选择框'),
    templateFileInput: requiredInput('#templateFileInput', '模板文件输入框'),
    templateMessage: required<HTMLElement>('#templateMessage', '模板提示'),
    tagInput: requiredInput('#tagInput', '标签搜索框'),
    tagList: required<HTMLElement>('#tagList', '标签列表'),
    tagGroupList: required<HTMLElement>('#tagGroupList', '标签分组列表'),
    tagGroupInput: requiredInput('#tagGroupInput', '标签分组输入框'),
    addTagGroupBtn: required<HTMLElement>('#addTagGroupBtn', '添加标签分组按钮')
  };
}
