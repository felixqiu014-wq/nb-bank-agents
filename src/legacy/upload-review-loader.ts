// 上传审阅页过渡宿主加载器：按会话加载 legacy 内核，并提供完整 disposer。
// Loader 已类型化；复杂增强层和 Bootstrap 通过最小 d.ts 契约继续保留 JS。

import { mountUploadReviewTour } from '../features/upload-review/upload-review-tour';
import { mountAuditReviewBridge } from '../features/upload-review/audit-review-bridge';
import type {
  UploadReviewConfirmedPayload,
  UploadReviewLegacyDisposer,
  UploadReviewLegacyOptions
} from '../types/upload-review';

let loadSequence = 0;
let markedPromise: Promise<void> | null = null;

type UploadReviewQuery = Record<string, unknown>;
type LegacyDisposerLike = (() => void) | undefined | null;

function abortError(): DOMException {
  return new DOMException('上传审阅页加载已取消', 'AbortError');
}

function loadClassicScript(
  src: string,
  signal: AbortSignal | undefined,
  sessionId: string
): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    if (signal?.aborted) {
      reject(abortError());
      return;
    }
    const script = document.createElement('script');
    script.src = src;
    script.async = false;
    script.dataset.uploadReviewLegacy = 'true';
    script.dataset.uploadReviewSession = sessionId;
    let settled = false;

    const cleanup = (): void => {
      script.removeEventListener('load', onLoad);
      script.removeEventListener('error', onError);
      signal?.removeEventListener('abort', onAbort);
    };
    const onLoad = (): void => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve();
    };
    const onError = (): void => {
      if (settled) return;
      settled = true;
      cleanup();
      script.remove();
      reject(new Error(`上传审阅依赖加载失败：${src}`));
    };
    const onAbort = (): void => {
      if (settled) return;
      settled = true;
      cleanup();
      script.remove();
      reject(abortError());
    };

    script.addEventListener('load', onLoad);
    script.addEventListener('error', onError);
    signal?.addEventListener('abort', onAbort, { once: true });
    document.head.appendChild(script);
  });
}

function loadMarked(signal?: AbortSignal): Promise<void> {
  if (window.marked) return Promise.resolve();
  if (!markedPromise) {
    markedPromise = loadClassicScript('/vendor/marked.min.js', undefined, 'shared-marked')
      .catch(error => {
        markedPromise = null;
        throw error;
      });
  }
  if (!signal) return markedPromise;

  return new Promise<void>((resolve, reject) => {
    if (signal.aborted) {
      reject(abortError());
      return;
    }
    const onAbort = (): void => reject(abortError());
    signal.addEventListener('abort', onAbort, { once: true });
    markedPromise?.then(
      () => {
        signal.removeEventListener('abort', onAbort);
        resolve();
      },
      error => {
        signal.removeEventListener('abort', onAbort);
        reject(error);
      }
    );
  });
}

function queryStringOf(query: UploadReviewQuery = {}): string {
  const params = new URLSearchParams();
  Object.entries(query).forEach(([key, value]) => {
    if (Array.isArray(value)) {
      value.forEach(item => params.append(key, String(item)));
    } else if (value !== undefined && value !== null && value !== '') {
      params.set(key, String(value));
    }
  });
  const text = params.toString();
  return text ? `?${text}` : '';
}

function setRouteBridge(query: UploadReviewQuery): void {
  const routeMap: Record<string, string> = {
    '资金预测.html': '/#/forecast',
    '融资管理.html': '/#/financing',
    '经营分析看板.html': '/#/analysis',
    '申请辅助审核.html': '/#/audit',
    '发票报销.html': '/#/reimburse',
    'index.html': '/#/'
  };
  window.__UPLOAD_REVIEW_QUERY__ = queryStringOf(query);
  window.REVIEW_ROUTE_MAP = routeMap;
  window.UPLOAD_REVIEW_TEXT_LAYOUT = 'immersive';
}

// layoutRoot：iframe/路由页场景为 documentElement；组件化宿主场景传入宿主容器，避免全局 class 污染宿主页面。
function setLayoutClasses({
  embedded,
  drawer,
  scope
}: Pick<UploadReviewLegacyOptions, 'embedded' | 'drawer' | 'scope'>): void {
  const root = scope || document.documentElement;
  root.classList.toggle('upload-review-embedded', Boolean(embedded));
  root.classList.toggle('upload-review-drawer', Boolean(drawer));
  const canvas = scope
    ? scope.querySelector<HTMLElement>('#reviewCanvas')
    : document.getElementById('reviewCanvas');
  canvas?.classList.toggle('show', Boolean(embedded));
}

function buildQuery(options: UploadReviewLegacyOptions): UploadReviewQuery {
  const query: UploadReviewQuery = {
    ...options.query,
    target: options.target || options.query?.target,
    source: options.source || options.query?.source,
    scene: options.scene || options.query?.scene,
    embedded: options.embedded ? '1' : options.query?.embedded,
    drawer: options.drawer ? '1' : options.query?.drawer,
    'audit-bridge': options.auditBridge ? '1' : options.query?.['audit-bridge']
  };
  Object.keys(query).forEach(key => {
    if (query[key] === undefined || query[key] === null || query[key] === '') delete query[key];
  });
  return query;
}

function disposeSafely(disposer: LegacyDisposerLike): void {
  try {
    disposer?.();
  } catch (error) {
    console.warn('[UploadReview] 清理 legacy 资源失败', error);
  }
}

export async function loadUploadReviewLegacy(
  options: UploadReviewLegacyOptions = {}
): Promise<UploadReviewLegacyDisposer> {
  const session = new AbortController();
  const disposers: Array<() => void> = [];
  let disposed = false;
  const scope = options.scope instanceof HTMLElement ? options.scope : null;
  const query = buildQuery(options);
  const sequence = `${Date.now()}-${loadSequence += 1}`;
  const isCurrentSession = (): boolean => window.__UPLOAD_REVIEW_ACTIVE__ === sequence;

  const dispose = (): void => {
    if (disposed) return;
    disposed = true;
    session.abort();
    disposers.reverse().forEach(disposeSafely);
    disposers.length = 0;
    document
      .querySelectorAll<HTMLScriptElement>(
        `script[data-upload-review-legacy="true"][data-upload-review-session="${sequence}"]`
      )
      .forEach(script => script.remove());
    const layoutRoot = scope || document.documentElement;
    layoutRoot.classList.remove(
      'upload-review-embedded',
      'upload-review-drawer',
      'upload-review-financing-flow'
    );
    document.body.classList.remove('drawer-open');
    // 不删除后续会话已经建立的全局桥。
    if (!isCurrentSession()) return;
    delete window.__UPLOAD_REVIEW_QUERY__;
    delete window.__UPLOAD_REVIEW_ACTIVE__;
    delete window.__UPLOAD_REVIEW_BRIDGE_TOKEN__;
    delete window.REVIEW_TARGET;
    delete window.REVIEW_SOURCE;
    delete window.REVIEW_NEXT_PAGE_URL;
    delete window.uploadReviewPageApi;
    delete window.uploadReviewPageDeps;
    delete window.uploadReviewBotRuntime;
    delete window.uploadSlotManager;
    delete window.syncConfirmedDataBar;
    delete window.__MERIDIAN_LAST_CONFIRMED_DATA__;
  };

  const externalAbort = (): void => dispose();
  options.signal?.addEventListener('abort', externalAbort, { once: true });

  try {
    setRouteBridge(query);
    window.__UPLOAD_REVIEW_ACTIVE__ = sequence;
    window.__UPLOAD_REVIEW_BRIDGE_TOKEN__ = sequence;
    setLayoutClasses({ ...options, scope: scope || undefined });

    await loadMarked(session.signal);
    if (session.signal.aborted) throw abortError();

    const enhancements = await import('./upload-review-enhancements.js');
    const disposeEnhancements = await enhancements.mountUploadReviewEnhancements({
      signal: session.signal,
      scope: scope || undefined,
      onConfirmed: options.onConfirmed
    });
    if (disposeEnhancements) disposers.push(disposeEnhancements);
    if (session.signal.aborted) throw abortError();

    // 仅独立上传页自动弹引导；内嵌（审核页）/抽屉（融资页）模式交给宿主页面节奏。
    const disposeTour = mountUploadReviewTour({
      autoStart: !options.embedded && !options.drawer
    });
    if (disposeTour) disposers.push(disposeTour);
    if (session.signal.aborted) throw abortError();

    const bootstrap = await import('../pages/upload-review/upload-review-bootstrap.js');
    const disposeBootstrap = bootstrap.mountUploadReviewBootstrap({ scope });
    if (disposeBootstrap) disposers.push(disposeBootstrap);
    if (session.signal.aborted) throw abortError();

    const controller = await import('../pages/upload-review/upload-review-controller');
    const disposeController = controller.mountUploadReviewController({ scope, target: String(query.target || '') });
    if (disposeController) disposers.push(disposeController);
    if (session.signal.aborted) throw abortError();

    const disposeAuditBridge = mountAuditReviewBridge();
    if (disposeAuditBridge) disposers.push(disposeAuditBridge);
    if (session.signal.aborted) throw abortError();

    return (): void => {
      options.signal?.removeEventListener('abort', externalAbort);
      dispose();
    };
  } catch (error) {
    options.signal?.removeEventListener('abort', externalAbort);
    dispose();
    throw error;
  }
}

export type { UploadReviewConfirmedPayload };
