// 增强层「已确认数据提示栏」审计测试：
// 生产业务数据读写统一委托 review-dataset-store（v3 键），禁止第二套持久化：
// - 不再读取/迁移 v1/v2 旧确认数据键（bon_review_confirmed_dataset_v1 / _v2_<target>）；
// - 跨标签 storage 事件只响应统一确认数据集键（v3 前缀族）。
// DOM 渲染桥（#confirmedDataBar / window.syncConfirmedDataBar）保留，仅数据源收敛。

import { beforeEach, describe, expect, it } from 'vitest';
import { mountUploadReviewEnhancements } from './upload-review-enhancements';
import {
  REVIEW_CONFIRMED_DATA_KEY_PREFIX,
  saveReviewDataset
} from '../services/storage/review-dataset-store';
import { snapshotCache } from '../services/storage/snapshot-store';

/** 构造增强层所需的完整上传/审阅 DOM（与 UploadReviewPanel 模板一致）。 */
function buildReviewDom(): void {
  document.body.innerHTML = `
    <main class="upload-stage">
      <input id="fileInput" type="file" />
      <div class="upload-box" id="uploadBox">
        <div class="upload-inner">
          <div class="upload-brief"><div><div id="uploadKicker"></div><h1 id="packageTitle"></h1></div><p id="packageHint"></p></div>
          <div class="upload-slots" id="uploadSlots"></div>
          <div class="task-queue" id="taskQueue"><div class="roller-window" id="rollerWindow"><div id="rollerTrack"></div></div></div>
          <div class="upload-status"><div></div><div><p id="uploadMain"></p><p id="uploadSub"></p></div>
            <div class="upload-status-actions"><button id="startReviewBtn"></button><p id="fileName"></p></div></div>
        </div>
      </div>
    </main>
    <section class="review-canvas" id="reviewCanvas">
      <div class="review-shell">
        <div class="review-head">
          <div class="review-head-main"><h2></h2><p id="reviewSubtitle"></p></div>
          <div class="review-head-center"><button id="sideAddFile"></button></div>
          <div class="review-actions">
            <button id="oneClickConfirmBtn">确认审阅</button>
            <button id="confirmReviewBtn" hidden>确认无误</button>
            <button id="nextStepBtn" hidden></button>
          </div>
        </div>
        <div class="file-tabs" id="fileTabs"></div>
        <div class="review-body" id="reviewBody">
          <aside class="review-side" id="reviewSide">
            <button id="reviewSideToggle"></button>
            <div class="template-panel" id="templatePanel">
              <section id="tagPanel"><h4></h4><input id="tagInput" /><div id="tagGroupList"></div><div id="tagList"></div><input id="tagGroupInput" /><button id="addTagGroupBtn"></button></section>
              <section id="documentOutlinePanel" hidden><div id="documentOutline"></div></section>
              <div class="sr-only"><h3 id="fileInfoTitle"></h3><p id="fileInfoSummary"></p><ul id="warningList"></ul></div>
              <section class="template-section" hidden><input id="templateNameInput" /><button id="saveTemplateBtn"></button><button id="exportTemplateBtn"></button></section>
              <section class="template-section" hidden><select id="templateSelect"></select><button id="applyTemplateBtn"></button><button id="importTemplateBtn"></button><input id="templateFileInput" /></section>
              <p id="templateMessage"></p>
            </div>
          </aside>
          <article class="review-content" id="reviewContent"></article>
          <aside class="document-remark-panel" id="documentRemarkPanel" hidden></aside>
        </div>
        <div class="sheet-tabs" id="sheetTabs"></div>
      </div>
    </section>
    <div id="guideRoot" data-bot-key="upload-review"></div>
    <div class="v2-toast" id="v2Toast"></div>
  `;
}

/** 构造一份符合 review-dataset-store 协议的确认数据集（v3）。 */
function buildDataset(target = 'audit'): Record<string, unknown> {
  return {
    version: 3,
    metadataVersion: '0.1.0',
    target,
    confirmedAt: '2026-08-17T09:00:00.000Z',
    files: [{ fileName: '材料.md' }],
    tables: [{ tableId: 'auditDoc', records: [{ id: 'r1' }] }],
    documents: [{ documentId: 'd1', fileName: '材料.md' }],
    extractions: { schemaVersion: 'document_metadata_v1', fields: [], errors: [] }
  };
}

/** 挂载增强层（不加载 marked / bootstrap，聚焦 setupConfirmedDataBar 数据源）。 */
function mountFor(target: string): Promise<() => void> {
  window.__UPLOAD_REVIEW_QUERY__ = `target=${target}`;
  return mountUploadReviewEnhancements();
}

describe('upload-review-enhancements × review-dataset-store（统一确认数据读写）', () => {
  beforeEach(() => {
    localStorage.clear();
    snapshotCache.clear();
    delete window.__UPLOAD_REVIEW_QUERY__;
    delete window.REVIEW_TARGET;
    delete window.REVIEW_SOURCE;
    delete window.REVIEW_NEXT_PAGE_URL;
    delete window.uploadSlotManager;
    delete window.syncConfirmedDataBar;
  });

  it('确认数据统一走 review-dataset-store：saveReviewDataset 后缓存栏展示上次确认', async () => {
    buildReviewDom();
    saveReviewDataset(buildDataset('audit'));
    const dispose = await mountFor('audit');
    try {
      const bar = document.getElementById('confirmedDataBar');
      expect(bar).not.toBeNull();
      expect(bar?.hidden).toBe(false);
      expect(bar?.textContent).toContain('上次已确认');
      expect(bar?.textContent).toContain('1 个表格 / 1 条记录');
      expect(bar?.textContent).toContain('1 份文本画布');
      expect(bar?.title).toContain('review-dataset-store');
    } finally {
      dispose();
    }
  });

  it('不再读取 v1/v2 旧确认键：仅旧键有数据时缓存栏不显示', async () => {
    buildReviewDom();
    localStorage.setItem('bon_review_confirmed_dataset_v2_audit', JSON.stringify(buildDataset('audit')));
    localStorage.setItem('bon_review_confirmed_dataset_v1', JSON.stringify(buildDataset('audit')));
    const dispose = await mountFor('audit');
    try {
      expect(document.getElementById('confirmedDataBar')).toBeNull();
    } finally {
      dispose();
    }
  });

  it('挂载不产生 v1/v2 第二套持久化写入，确认数据只落 v3 统一键', async () => {
    buildReviewDom();
    saveReviewDataset(buildDataset('audit'));
    const dispose = await mountFor('audit');
    try {
      // 增强层挂载 / 缓存栏同步不得回写旧键（第二套持久化禁止）。
      expect(localStorage.getItem('bon_review_confirmed_dataset_v1')).toBeNull();
      expect(localStorage.getItem('bon_review_confirmed_dataset_v2_audit')).toBeNull();
      // 数据只落在统一确认数据集键（v3）。
      expect(localStorage.getItem(`${REVIEW_CONFIRMED_DATA_KEY_PREFIX}audit`)).toContain('"target":"audit"');
    } finally {
      dispose();
    }
  });

  it('跨标签 storage 事件只响应统一确认数据集键（v3），旧键事件不再触发刷新', async () => {
    buildReviewDom();
    const dispose = await mountFor('audit');
    try {
      expect(document.getElementById('confirmedDataBar')).toBeNull();

      // 写入 v3 统一键并派发 storage 事件 → 缓存栏出现。
      localStorage.setItem(`${REVIEW_CONFIRMED_DATA_KEY_PREFIX}audit`, JSON.stringify(buildDataset('audit')));
      window.dispatchEvent(new StorageEvent('storage', { key: `${REVIEW_CONFIRMED_DATA_KEY_PREFIX}audit` }));
      expect(document.getElementById('confirmedDataBar')).not.toBeNull();

      // 删除 v3 数据源后派发 v2 旧键事件 → handler 不匹配，不触发刷新（栏保持原状）。
      localStorage.removeItem(`${REVIEW_CONFIRMED_DATA_KEY_PREFIX}audit`);
      window.dispatchEvent(new StorageEvent('storage', { key: 'bon_review_confirmed_dataset_v2_audit' }));
      expect(document.getElementById('confirmedDataBar')).not.toBeNull();

      // 对照：再次派发 v3 键事件（数据已删）→ syncBar 触发，读到空 → 缓存栏移除。
      window.dispatchEvent(new StorageEvent('storage', { key: `${REVIEW_CONFIRMED_DATA_KEY_PREFIX}audit` }));
      expect(document.getElementById('confirmedDataBar')).toBeNull();
    } finally {
      dispose();
    }
  });

  it('融资抽屉模式（drawer=1）隐藏缓存跳过栏', async () => {
    buildReviewDom();
    saveReviewDataset(buildDataset('financing'));
    window.__UPLOAD_REVIEW_QUERY__ = 'target=financing&drawer=1';
    const dispose = await mountUploadReviewEnhancements();
    try {
      expect(document.getElementById('confirmedDataBar')).toBeNull();
    } finally {
      dispose();
    }
  });
});
