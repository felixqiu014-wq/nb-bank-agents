/// <reference types="vite/client" />

import type {
  UploadReviewPageApi,
  UploadReviewPageDeps,
  UploadReviewSlotManager,
  UploadReviewBotRuntime
} from './types/upload-review';

declare global {
  interface Window {
    REVIEW_TARGET?: string;
    REVIEW_SOURCE?: string;
    REVIEW_NEXT_PAGE_URL?: string;
    REVIEW_ROUTE_MAP?: Record<string, string>;
    __UPLOAD_REVIEW_QUERY__?: string;
    __UPLOAD_REVIEW_ACTIVE__?: string;
    __UPLOAD_REVIEW_BRIDGE_TOKEN__?: string;
    UPLOAD_REVIEW_TEXT_LAYOUT?: string;
    uploadReviewPageApi?: UploadReviewPageApi;
    uploadReviewPageDeps?: UploadReviewPageDeps;
    uploadReviewBotRuntime?: UploadReviewBotRuntime;
    uploadSlotManager?: UploadReviewSlotManager;
    syncConfirmedDataBar?: () => void;
    __MERIDIAN_LAST_CONFIRMED_DATA__?: unknown;
  }
}

export {};
