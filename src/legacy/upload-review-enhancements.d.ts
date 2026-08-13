import type {
  UploadReviewConfirmedPayload,
  UploadReviewLegacyDisposer
} from '../types/upload-review';

export interface UploadReviewEnhancementOptions {
  signal?: AbortSignal;
  scope?: HTMLElement;
  onConfirmed?: (payload: UploadReviewConfirmedPayload) => void;
}

export function mountUploadReviewEnhancements(
  options?: UploadReviewEnhancementOptions
): Promise<UploadReviewLegacyDisposer>;
