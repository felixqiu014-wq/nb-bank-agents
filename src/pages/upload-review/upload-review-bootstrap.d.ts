import type { UploadReviewBootstrapDom } from './upload-review-bootstrap-dom';
import type { UploadReviewBootstrapLifecycle } from './upload-review-bootstrap-lifecycle';
import type { UploadReviewRuntimeState } from './upload-review-state';
import type { UploadReviewBootstrapRenderApi } from '../../types/upload-review';

export interface UploadReviewBootstrapOptions {
  scope?: HTMLElement | null;
}

export interface UploadReviewBootstrapContracts {
  dom: UploadReviewBootstrapDom;
  state: UploadReviewRuntimeState;
  render: UploadReviewBootstrapRenderApi;
  lifecycle: UploadReviewBootstrapLifecycle;
}

export type UploadReviewBootstrapDisposer = () => void;

export function mountUploadReviewBootstrap(
  options?: UploadReviewBootstrapOptions
): UploadReviewBootstrapDisposer;
