/**
 * Review 组件间上下文（provide/inject 通信，不承载契约定义）。
 * 契约唯一来源：src/types/upload-review.ts（R0：ReviewMode / ReviewFeatures / ReviewPackage / ReviewPackageFile）。
 * 本文件只提供注入键与轻量能力合并工具，复用 R0 的 defaultReviewFeatures，不重复定义任何契约。
 */
import type { ReviewFeatures, ReviewMode } from '../../types/upload-review';
import { defaultReviewFeatures } from '../../pages/upload-review/upload-review-directory-bridge';

/** ReviewShell provide 的上下文（Toolbar / FileNav 默认继承；显式 props 优先） */
export interface ReviewFeatureContext {
  mode: ReviewMode;
  features: ReviewFeatures;
}

/** provide/inject 键（Symbol 化避免与业务键冲突） */
export const REVIEW_FEATURES_KEY: unique symbol = Symbol('review-features');

/** 合并能力：R0 mode 预设 + features 局部覆盖（仅显式字段覆盖，缺省沿用预设；mode 缺省回退 page，与 R0 normalizeReviewMode 一致）。 */
export function mergeReviewFeatures(
  mode: ReviewMode | string | undefined,
  overrides: Partial<ReviewFeatures> | undefined
): ReviewFeatures {
  return { ...defaultReviewFeatures(mode ?? 'page'), ...(overrides || {}) };
}
