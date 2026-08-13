// Bootstrap 生命周期：统一 AbortSignal、幂等销毁和反向 disposer。
// 异步任务、DOM 监听和动态节点都应挂在同一个生命周期下，避免旧会话污染新宿主。

export type UploadReviewBootstrapDisposer = () => void;

export interface UploadReviewBootstrapLifecycle {
  readonly signal: AbortSignal;
  isDisposed(): boolean;
  addDisposer(disposer: UploadReviewBootstrapDisposer | null | undefined): void;
  dispose(): void;
}

export function createUploadReviewBootstrapLifecycle(): UploadReviewBootstrapLifecycle {
  const controller = new AbortController();
  const disposers: UploadReviewBootstrapDisposer[] = [];
  let disposed = false;

  function addDisposer(disposer: UploadReviewBootstrapDisposer | null | undefined): void {
    if (!disposer) return;
    if (disposed) {
      disposeSafely(disposer);
      return;
    }
    disposers.push(disposer);
  }

  function dispose(): void {
    if (disposed) return;
    disposed = true;
    controller.abort();
    disposers.reverse().forEach(disposeSafely);
    disposers.length = 0;
  }

  return {
    signal: controller.signal,
    isDisposed: () => disposed,
    addDisposer,
    dispose
  };
}

function disposeSafely(disposer: UploadReviewBootstrapDisposer): void {
  try {
    disposer();
  } catch (error) {
    // 生命周期清理不能阻断后续 disposer；保留错误供宿主调试。
    console.warn('[UploadReview] Bootstrap 资源清理失败', error);
  }
}
