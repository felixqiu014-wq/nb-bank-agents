import { describe, expect, it } from 'vitest';
import {
  isSupportedUploadReviewTarget,
  SUPPORTED_UPLOAD_REVIEW_TARGETS,
  UPLOAD_REVIEW_TARGET_ROUTES
} from './upload-review-targets';

describe('upload-review targets', () => {
  it('所有可进入统一上传页的 Agent 都在共享白名单中', () => {
    expect(SUPPORTED_UPLOAD_REVIEW_TARGETS).toEqual([
      'forecast',
      'financing',
      'analysis',
      'audit',
      'reimburse',
      'bill'
    ]);
    expect(isSupportedUploadReviewTarget('bill')).toBe(true);
    expect(UPLOAD_REVIEW_TARGET_ROUTES.bill).toBe('#/bill');
  });

  it('拒绝缺失或未知的 Agent 目标', () => {
    expect(isSupportedUploadReviewTarget('')).toBe(false);
    expect(isSupportedUploadReviewTarget('unknown')).toBe(false);
    expect(isSupportedUploadReviewTarget(null)).toBe(false);
  });
});
