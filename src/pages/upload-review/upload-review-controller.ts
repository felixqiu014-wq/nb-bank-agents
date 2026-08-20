// 上传审阅页 Controller：集中绑定入口事件，并返回完整、幂等的 disposer。
// Controller 只协调 DOM 事件和页面 API，不直接修改业务数据。

import { mountBot } from '../../bot/index';
import { loadConfig } from '../../bot/ai-config-data';
import type { BotRuntimeLike } from '../../types/bot';
import type { UploadReviewPageApi } from '../../types/upload-review';

type EventHandlerName = keyof UploadReviewPageApi;

type ControllerWindow = Window & {
  uploadReviewPageApi?: UploadReviewPageApi;
};

export interface UploadReviewControllerOptions {
  scope?: HTMLElement | null;
  target?: string;
}

function invokeApi(
  api: UploadReviewPageApi,
  name: EventHandlerName,
  ...args: unknown[]
): unknown {
  const handler = api[name];
  if (typeof handler !== 'function') return undefined;
  return (handler as (...values: unknown[]) => unknown)(...args);
}

export function mountUploadReviewController(
  { scope = null, target = '' }: UploadReviewControllerOptions = {}
): () => void {
  const pageWindow = window as ControllerWindow;
  const root = scope || document;
  const query = <T extends Element>(selector: string): T | null => root.querySelector<T>(selector);
  const api = pageWindow.uploadReviewPageApi;
  if (!api) throw new Error('缺少 window.uploadReviewPageApi，上传审阅页 Controller 无法启动');
  const pageApi: UploadReviewPageApi = api;

  const removers: Array<() => void> = [];
  let runtime: BotRuntimeLike | null = null;
  let disposed = false;

  function listen(
    target: EventTarget | null,
    type: string,
    handlerName: EventHandlerName,
    options?: boolean | AddEventListenerOptions
  ): void {
    if (!target) return;
    const listener = (event: Event): void => {
      invokeApi(pageApi, handlerName, event);
    };
    target.addEventListener(type, listener, options);
    removers.push(() => target.removeEventListener(type, listener, options));
  }

  const uploadBox = query<HTMLElement>('#uploadBox');
  const fileInput = query<HTMLInputElement>('#fileInput');
  const sideAddFile = query<HTMLElement>('#sideAddFile');
  listen(uploadBox, 'click', 'openFileDialog');
  listen(fileInput, 'change', 'handleFileInputChange');
  listen(uploadBox, 'dragover', 'handleUploadDragOver');
  listen(uploadBox, 'dragleave', 'handleUploadDragLeave');
  listen(uploadBox, 'drop', 'handleUploadDrop');
  listen(sideAddFile, 'click', 'openFileDialog');

  listen(query<HTMLElement>('#saveTemplateBtn'), 'click', 'saveTemplateAction');
  listen(query<HTMLElement>('#exportTemplateBtn'), 'click', 'exportTemplateAction');
  listen(query<HTMLElement>('#applyTemplateBtn'), 'click', 'applyTemplateAction');
  listen(query<HTMLElement>('#importTemplateBtn'), 'click', 'openImportTemplateDialog');
  listen(query<HTMLInputElement>('#templateFileInput'), 'change', 'importTemplateFileAction');

  listen(query<HTMLInputElement>('#tagInput'), 'input', 'handleTagSearchInput');
  listen(query<HTMLElement>('#addTagGroupBtn'), 'click', 'addFieldTagGroup');
  listen(query<HTMLInputElement>('#tagGroupInput'), 'keydown', 'handleTagGroupInputKeydown');

  listen(query<HTMLElement>('#confirmReviewBtn'), 'click', 'confirmReviewAction');
  listen(query<HTMLElement>('#nextStepBtn'), 'click', 'nextStepAction');
  listen(query<HTMLElement>('#metadataToggleBtn'), 'click', 'toggleMetadataReview');
  listen(query<HTMLElement>('#metadataReviewCloseBtn'), 'click', 'closeMetadataReview');
  listen(query<HTMLElement>('.metadata-review-backdrop'), 'click', 'closeMetadataReview');

  const reviewContent = query<HTMLElement>('#reviewContent');
  const metadataReviewHost = query<HTMLElement>('#metadataReviewHost');
  const reviewSide = query<HTMLElement>('#reviewSide');
  const documentOutline = query<HTMLElement>('#documentOutline');
  const documentRemarkPanel = query<HTMLElement>('#documentRemarkPanel');
  listen(reviewContent, 'click', 'handleReviewContentClick');
  listen(reviewContent, 'mouseup', 'handleReviewContentMouseUp');
  listen(reviewContent, 'keyup', 'handleReviewContentKeyUp');
  listen(reviewContent, 'dragstart', 'handleReviewContentDragStart');
  listen(reviewContent, 'dragover', 'handleReviewContentDragOver');
  listen(reviewContent, 'dragleave', 'handleReviewContentDragLeave');
  listen(reviewContent, 'drop', 'handleReviewContentDrop');
  listen(reviewContent, 'blur', 'handleReviewContentBlur', true);
  listen(metadataReviewHost, 'click', 'handleReviewContentClick');
  listen(metadataReviewHost, 'blur', 'handleReviewContentBlur', true);
  listen(reviewSide, 'mouseenter', 'handleReviewSideMouseEnter');
  listen(reviewSide, 'mouseleave', 'handleReviewSideMouseLeave');
  listen(documentOutline, 'click', 'handleDocumentOutlineClick');
  listen(documentRemarkPanel, 'click', 'handleDocumentRemarkClick');
  // 加载浮层的 resize/scroll 监听由 Bootstrap 生命周期按需管理，Controller 不重复注册全局监听。

  const botActions = {
    'review.annotateCurrentField': (_params: Record<string, unknown>, botRuntime: BotRuntimeLike) => (
      invokeApi(pageApi, 'runBotAutoAlign', botRuntime)
    ),
    'review.listUnmappedFields': () => invokeApi(pageApi, 'listUnmappedFieldsAnswer')
  };
  const guideRoot = query<HTMLElement>('#guideRoot');
  if (!guideRoot) throw new Error('缺少 #guideRoot，上传审阅页机器人无法启动');
  const targetBotConfig = target ? loadConfig().bots[target] : undefined;
  const botAdapter = {
    actions: botActions,
    send: (text: string, { runtime: botRuntime }: { runtime: BotRuntimeLike }) => (
      invokeApi(pageApi, 'sendUploadReviewBotQuestion', text, { runtime: botRuntime })
    ),
    getContext: () => {
      const context = invokeApi(pageApi, 'getBotContext');
      return context && typeof context === 'object'
        ? context as Record<string, unknown>
        : {};
    }
  };
  runtime = targetBotConfig
    ? mountBot('upload-review', guideRoot, botAdapter, { suggestedQuestions: targetBotConfig.suggestedQuestions })
    : mountBot('upload-review', guideRoot, botAdapter);
  pageWindow.uploadReviewBotRuntime = runtime;

  return function disposeUploadReviewController(): void {
    if (disposed) return;
    disposed = true;
    removers.reverse().forEach(remove => remove());
    removers.length = 0;
    runtime?.destroy();
    if (pageWindow.uploadReviewBotRuntime === runtime) delete pageWindow.uploadReviewBotRuntime;
    runtime = null;
  };
}
