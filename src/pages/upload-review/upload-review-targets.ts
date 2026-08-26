import type { UploadReviewTarget } from '../../types/upload-review';

export const SUPPORTED_UPLOAD_REVIEW_TARGETS = [
  'forecast',
  'financing',
  'analysis',
  'audit',
  'reimburse',
  'bill'
] as const satisfies readonly Exclude<UploadReviewTarget, 'unknown'>[];

export const UPLOAD_REVIEW_TARGET_ROUTES = {
  forecast: '#/forecast',
  financing: '#/financing',
  analysis: '#/analysis',
  audit: '#/audit',
  reimburse: '#/reimburse',
  bill: '#/bill'
} as const;

export const UPLOAD_REVIEW_TARGET_LABELS = {
  forecast: '资金头寸管理',
  financing: '融资管理助手',
  analysis: '数据指标动态看板',
  audit: '方案预审',
  reimburse: '发票报销',
  bill: '票据管理助手'
} as const;

export function isSupportedUploadReviewTarget(value: unknown): value is Exclude<UploadReviewTarget, 'unknown'> {
  return SUPPORTED_UPLOAD_REVIEW_TARGETS.includes(value as Exclude<UploadReviewTarget, 'unknown'>);
}
