import { beforeEach, describe, expect, it, vi } from 'vitest';
import { mountUploadReviewBootstrap } from './upload-review-bootstrap';

// docx 解析依赖 FastGPT Workflow：mock 配置与解析结果，绕过真实网络。
vi.mock('../../services/fastgpt/document-parse.service', () => ({
  resolveDocumentParseConfig: () => ({
    baseUrl: 'http://fastgpt.test',
    apiKey: 'test-key',
    appId: 'app-1',
    path: '/api/v1/chat/completions'
  }),
  parseUploadedDocuments: vi.fn(async () => ({
    answer: '',
    sections: [{
      fileName: '开户申请.docx',
      markdown: [
        '关于开立银行账户的申请报告（水务一公司 · 编号 SQ-2026-0812）',
        '因新增投融资项目需要，我司拟在某城商行城东支行开立一般存款账户，并申请开通银企直联服务，用于水厂改扩建项目的资金归集与拨付。',
        '该开户银行某城商行城东支行目前不在集团合作银行白名单内，按照《合作银行白名单管理细则》第三条规定，本事项需报集团总部审批。',
        '经核查，我司现有账户中无同类一般存款账户，本次开户符合「非必要不开户」原则，开户理由为新增投融资项目需要。',
        '妥否，请批示。附件：1.开立银行账户申请报告（正式公文）；2.经主管单位签章的开立银行账户申请表。'
      ].join('\n\n')
    }]
  }))
}));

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

/** 顺序 fetch mock：解析阶段 presign → upload；对齐阶段按需 push SSE。 */
let fetchQueue = [];

function jsonResponse(value, status = 200) {
  return new Response(JSON.stringify(value), { status, headers: { 'Content-Type': 'application/json' } });
}

function sseResponse(payload) {
  const encoder = new TextEncoder();
  const body = new ReadableStream({
    start(controller) {
      controller.enqueue(encoder.encode(`data: ${JSON.stringify(payload)}\n\n`));
      controller.close();
    }
  });
  return new Response(body, { status: 200, headers: { 'Content-Type': 'text/event-stream' } });
}

describe('docx 场景 AI 辅助对齐链路', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.restoreAllMocks();
    fetchQueue = [];
    delete window.__UPLOAD_REVIEW_QUERY__;
    delete window.REVIEW_TARGET;
    delete window.REVIEW_SOURCE;
    delete window.uploadReviewPageApi;
    delete window.uploadReviewPageDeps;
    delete window.UPLOAD_REVIEW_TEXT_LAYOUT;
    globalThis.UPLOAD_REVIEW_TEXT_LAYOUT = 'immersive';
    window.__UPLOAD_REVIEW_QUERY__ = 'target=audit&scene=contract&embedded=1';
    window.REVIEW_TARGET = 'audit';
    window.REVIEW_SOURCE = 'contract';

    vi.stubGlobal('fetch', vi.fn((url, init) => {
      const handler = fetchQueue.shift();
      if (!handler) throw new Error(`未预置的 fetch 调用：${url}`);
      return handler(url, init);
    }));
  });

  it('docx 上传 → FastGPT 解析 → 文档模型就绪 → AI 辅助对齐返回识别的字段', async () => {
    buildReviewDom();
    const dispose = mountUploadReviewBootstrap();
    try {
      // 解析阶段：预签名 + 上传；解析完成后 bootstrap 自动 extractAllDocumentMetadata（空结果）
      fetchQueue.push(
        () => jsonResponse({ code: 200, data: { url: 'http://fastgpt.test/upload', previewUrl: 'http://fastgpt.test/f.docx', key: 'file-key' } }),
        () => new Response(null, { status: 200 }),
        () => sseResponse({ templateType: 'document_metadata_collection', results: [] })
      );

      window.uploadReviewPageApi.handleFiles([new File(['docx-bytes'], '开户申请.docx')]);

      // 等待解析完成：reviewFiles 填充且 document.sections 非空；同时等自动元数据提取消费完 fetch 队列
      await vi.waitFor(() => {
        const files = window.uploadReviewPageDeps.getReviewFiles();
        expect(files.length).toBe(1);
        expect(files[0].document).toBeTruthy();
        expect(fetchQueue.length).toBe(0);
      });
      const document = window.uploadReviewPageDeps.getReviewFiles()[0].document;
      expect(document.sections.length).toBeGreaterThan(0);
      expect(document.fileName).toContain('开户申请');

      // 对齐阶段：文档元数据抽取 SSE 返回与 audit/open 字段表匹配的 tag
      const sectionId = document.sections[0].sectionId;
      fetchQueue.push(() => sseResponse({
        templateType: 'document_metadata_collection',
        results: [{
          sectionId,
          annotations: [
            { tag: '开户银行名称', values: ['某城商行城东支行'], confidence: 0.95, reason: '申请原文明确', requiresReview: false, evidence: { quote: '在某城商行城东支行开立' } },
            { tag: '开户理由', values: ['新增投融资项目需要'], confidence: 0.9, reason: '申请原文明确', requiresReview: false, evidence: { quote: '开户理由为新增投融资项目需要' } }
          ]
        }]
      }));

      const result = await window.uploadReviewPageApi.runAutoAlignForActiveTable();
      expect(result).toBeTruthy();
      expect(Array.isArray(result.fields)).toBe(true);
      const filled = result.fields.filter(field => String(field.normalizedValue ?? field.value ?? '').trim());
      expect(filled.length).toBeGreaterThan(0);
      const targetBank = result.fields.find(field => field.key === 'targetBank');
      expect(targetBank).toBeTruthy();
      expect(String(targetBank.value || '')).toContain('某城商行城东支行');
    } finally {
      dispose();
      vi.unstubAllGlobals();
    }
  });

  it('docx 场景：AI 返回空结果时对齐不抛错，字段保持待确认', async () => {
    buildReviewDom();
    const dispose = mountUploadReviewBootstrap();
    try {
      fetchQueue.push(
        () => jsonResponse({ code: 200, data: { url: 'http://fastgpt.test/upload', previewUrl: 'http://fastgpt.test/f.docx', key: 'file-key' } }),
        () => new Response(null, { status: 200 }),
        () => sseResponse({ templateType: 'document_metadata_collection', results: [] })
      );
      window.uploadReviewPageApi.handleFiles([new File(['docx-bytes'], '开户申请.docx')]);
      await vi.waitFor(() => {
        expect(window.uploadReviewPageDeps.getReviewFiles().length).toBe(1);
        // 等自动元数据提取消费完 fetch 队列，避免与手动对齐抢顺序
        expect(fetchQueue.length).toBe(0);
      });
      // AI 返回空 results
      fetchQueue.push(() => sseResponse({ templateType: 'document_metadata_collection', results: [] }));
      const result = await window.uploadReviewPageApi.runAutoAlignForActiveTable();
      expect(result).toBeTruthy();
      expect(Array.isArray(result.fields)).toBe(true);
      // Schema 字段模板仍在（待确认），但没有识别出任何值
      const filled = result.fields.filter(field => String(field.normalizedValue ?? field.value ?? '').trim());
      expect(filled).toHaveLength(0);
    } finally {
      dispose();
      vi.unstubAllGlobals();
    }
  });
});
