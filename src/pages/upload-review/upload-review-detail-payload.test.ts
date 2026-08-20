// 集成测试：FastGPT 文档解析返回 [{filename,url,text}] JSON 载荷（detail 事件）时，
// 审阅页必须渲染正文、不得出现 JSON 骨架残留（历史遗留问题）。

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { mountUploadReviewBootstrap } from './upload-review-bootstrap.js';

// 文档解析走真实实现 + mock fetch：presign → upload → SSE detail 事件（JSON 载荷）。
vi.mock('../../services/fastgpt/document-parse.service', async () => {
  const actual = await vi.importActual('../../services/fastgpt/document-parse.service');
  return {
    ...actual,
    resolveDocumentParseConfig: () => ({
      baseUrl: 'http://fastgpt.test',
      apiKey: 'test-key',
      appId: 'app-1',
      path: '/api/v1/chat/completions'
    })
  };
});

/** 构造 bootstrap 所需的完整审阅 DOM（与 UploadReviewPanel 模板一致）。 */
function buildReviewDom() {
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

let fetchQueue: Array<(url: string, init?: RequestInit) => Response | Promise<Response>> = [];

function jsonResponse(value: unknown, status = 200): Response {
  return new Response(JSON.stringify(value), { status, headers: { 'Content-Type': 'application/json' } });
}

function sseResponse(payload: unknown): Response {
  const encoder = new TextEncoder();
  const body = new ReadableStream({
    start(controller) {
      controller.enqueue(encoder.encode(`data: ${JSON.stringify(payload)}\n\n`));
      controller.close();
    }
  });
  return new Response(body, { status: 200, headers: { 'Content-Type': 'text/event-stream' } });
}

const FILE_NAME = '3.0数据指标动态看板 PRD（修订版）.docx';
const DETAIL_TEXT = '数据指标动态看板\n\n一、产品概述\n\n本产品面向集团母公司及其子公司的财务分析场景。';

describe('FastGPT detail JSON 载荷（[{filename,url,text}]）审阅渲染', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.restoreAllMocks();
    fetchQueue = [];
    delete window.__UPLOAD_REVIEW_QUERY__;
    delete window.REVIEW_TARGET;
    delete window.REVIEW_SOURCE;
    delete window.uploadReviewPageApi;
    delete window.uploadReviewPageDeps;
    window.__UPLOAD_REVIEW_QUERY__ = 'target=analysis';
    window.REVIEW_TARGET = 'analysis';
    window.REVIEW_SOURCE = 'sheet';
    vi.stubGlobal('fetch', vi.fn((url: string) => {
      const handler = fetchQueue.shift();
      if (!handler) throw new Error(`未预置的 fetch 调用：${url}`);
      return handler(url);
    }));
  });

  it('detail 事件中的 JSON 载荷被提取为正文，渲染不含 filename/url 骨架', async () => {
    buildReviewDom();
    const dispose = mountUploadReviewBootstrap();
    try {
      // presign → upload → SSE detail（JSON 载荷，与用户真实返回一致）
      fetchQueue.push(
        () => jsonResponse({ code: 200, data: { url: 'http://fastgpt.test/upload', previewUrl: 'http://fastgpt.test/f.docx', key: 'file-key' } }),
        () => new Response(null, { status: 200 }),
        () => sseResponse({
          type: 'detail',
          detail: [{ filename: FILE_NAME, url: 'https://cloud.fastgpt.cn/api/system/file/d/rbYt62eKu0tBhRHf', text: DETAIL_TEXT }]
        })
      );
      (window as any).uploadReviewPageApi.handleFiles([new File(['docx-bytes'], FILE_NAME, { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' })]);

      await vi.waitFor(() => {
        const files = (window as any).uploadReviewPageDeps.getReviewFiles();
        expect(files.length).toBe(1);
      });
      await vi.waitFor(() => {
        const files = (window as any).uploadReviewPageDeps.getReviewFiles();
        expect((files[0] as any).document?.blocks?.length || 0).toBeGreaterThan(0);
      });
      const file = ((window as any).uploadReviewPageDeps.getReviewFiles())[0];
      const record = file as unknown as { document?: { rawMarkdown?: string }; markdown?: string };
      const markdown = record.document?.rawMarkdown || record.markdown || '';
      expect(markdown).toContain('数据指标动态看板');
      expect(markdown).toContain('一、产品概述');
      expect(markdown).not.toContain('"filename"');
      expect(markdown).not.toContain('cloud.fastgpt.cn');
      expect(markdown).not.toContain('"url"');
      // 画布渲染的是正文
      const canvasText = document.querySelector('#reviewContent')?.textContent || '';
      expect(canvasText).toContain('一、产品概述');
      expect(canvasText).not.toContain('"filename"');
    } finally {
      dispose();
      vi.unstubAllGlobals();
    }
  });
});
