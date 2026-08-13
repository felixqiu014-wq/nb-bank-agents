import { describe, expect, it, vi } from 'vitest';
import { createUploadReviewBootstrapLifecycle } from './upload-review-bootstrap-lifecycle';

describe('upload-review-bootstrap-lifecycle', () => {
  it('按后进先出清理，并在重复 dispose 时保持幂等', () => {
    const lifecycle = createUploadReviewBootstrapLifecycle();
    const events: string[] = [];
    lifecycle.addDisposer(() => events.push('first'));
    lifecycle.addDisposer(() => events.push('second'));

    lifecycle.dispose();
    lifecycle.dispose();

    expect(events).toEqual(['second', 'first']);
    expect(lifecycle.signal.aborted).toBe(true);
    expect(lifecycle.isDisposed()).toBe(true);
  });

  it('已销毁后注册 disposer 会立即清理资源', () => {
    const lifecycle = createUploadReviewBootstrapLifecycle();
    lifecycle.dispose();
    const disposer = vi.fn();

    lifecycle.addDisposer(disposer);

    expect(disposer).toHaveBeenCalledTimes(1);
  });

  it('单个 disposer 出错时不会阻断后续清理', () => {
    const lifecycle = createUploadReviewBootstrapLifecycle();
    const last = vi.fn();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    lifecycle.addDisposer(last);
    lifecycle.addDisposer(() => { throw new Error('cleanup failed'); });

    lifecycle.dispose();

    expect(last).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });
});
