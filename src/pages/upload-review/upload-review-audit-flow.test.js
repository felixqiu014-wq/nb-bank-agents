import { beforeEach, describe, expect, it, vi } from 'vitest';
import { mountUploadReviewBootstrap } from './upload-review-bootstrap.js';
import { loadReviewDataset } from '../../services/storage/review-dataset-store';

vi.mock('../../utils/vendor-loader.js', () => ({
  ensureXLSX: vi.fn(async () => {})
}));

/** 构造 bootstrap 所需的完整审阅 DOM（与 UploadReviewPanel 模板一致）。 */
function buildReviewDom(markdown = '') {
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

/** 前端测试夹具：构造一份可解析的审核文档。 */
function testMarkdown() {
  return [
    '关于开立银行账户的申请报告（水务一公司 · 编号 SQ-2026-0812）',
    '因新增投融资项目需要，我司拟在某城商行城东支行开立一般存款账户，并申请开通银企直联服务，用于水厂改扩建项目的资金归集与拨付。',
    '该开户银行某城商行城东支行目前不在集团合作银行白名单内，按照《合作银行白名单管理细则》第三条规定，本事项需报集团总部审批。',
    '经核查，我司现有账户中无同类一般存款账户，本次开户符合「非必要不开户」原则，开户理由为新增投融资项目需要。',
    '妥否，请批示。附件：1.开立银行账户申请报告（正式公文）；2.经主管单位签章的开立银行账户申请表。'
  ].map((text, index) => `${index === 0 ? '# ' : ''}${text}`).join('\n\n');
}

describe('Audit 审阅链路（测试文档 → sections → 对齐数据）', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.restoreAllMocks();
    delete window.__UPLOAD_REVIEW_QUERY__;
    delete window.REVIEW_TARGET;
    delete window.REVIEW_SOURCE;
    delete window.uploadReviewPageApi;
    delete window.uploadReviewPageDeps;
    delete window.UPLOAD_REVIEW_TEXT_LAYOUT;
    globalThis.UPLOAD_REVIEW_TEXT_LAYOUT = 'immersive';
    window.__UPLOAD_REVIEW_QUERY__ = 'target=audit&scene=open&embedded=1';
    window.REVIEW_TARGET = 'audit';
    window.REVIEW_SOURCE = 'sheet';
  });

  it('测试文档注入后 reviewFiles 应包含文档模型且 sections 非空', () => {
    buildReviewDom();
    const dispose = mountUploadReviewBootstrap();
    try {
      const api = window.uploadReviewPageApi;
      expect(api).toBeTruthy();
      const ok = api.loadTestDocument({
        fileName: '账户开立-测试原文.md',
        markdown: testMarkdown()
      });
      expect(ok).toBe(true);

      const files = window.uploadReviewPageDeps.getReviewFiles();
      expect(files.length).toBe(1);
      expect(files[0].fileName).toBe('账户开立-测试原文.md');
      expect(files[0].document).toBeTruthy();
      expect(files[0].document.blocks.length).toBeGreaterThan(0);
      expect(files[0].document.sections.length).toBeGreaterThan(0);

      // 复刻 Panel.getDocumentSections 的数据读取逻辑
      const document = files[0].document;
      const blockMap = new Map((document.blocks || []).map(block => [block.blockId, block]));
      const sections = document.sections
        .map(section => ({
          sectionId: section.sectionId,
          text: (section.blockIds || []).map(blockId => blockMap.get(blockId)?.text || '').join('\n').trim()
        }))
        .filter(section => section.sectionId && section.text);
      expect(sections.length).toBeGreaterThan(0);
      expect(sections[0].text).toContain('开立银行账户');
    } finally {
      dispose();
    }
  });

  it('runAutoAlignForActiveTable 文档分支：AI 失败时应返回明确失败而非“识别 0 条”', async () => {
    buildReviewDom();
    // 模拟 FastGPT 未配置/不可用：fetch 直接失败
    vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new Error('network down'))));
    const dispose = mountUploadReviewBootstrap();
    try {
      const api = window.uploadReviewPageApi;
      api.loadTestDocument({
        fileName: '账户开立-测试原文.md',
        markdown: testMarkdown()
      });
      const result = await api.runAutoAlignForActiveTable();
      // 失败路径应返回 null（由宿主提示失败原因），不应出现“识别 0 条”的假成功
      expect(result).toBeNull();
    } finally {
      dispose();
      vi.unstubAllGlobals();
    }
  });

  it('getActiveReviewIndex 与文件切换后 sections 仍可读', () => {
    buildReviewDom();
    const dispose = mountUploadReviewBootstrap();
    try {
      const api = window.uploadReviewPageApi;
      api.loadTestDocument({ fileName: '测试.md', markdown: testMarkdown() });
      expect(window.uploadReviewPageDeps.getActiveReviewIndex()).toBe(0);
      const document = window.uploadReviewPageDeps.getReviewFiles()[0].document;
      expect(document.sections.some(section => section.blockIds?.length)).toBe(true);
    } finally {
      dispose();
    }
  });
});

describe('Financing 上传确认纵向切片', () => {
  beforeEach(() => {
    localStorage.clear();
    window.__UPLOAD_REVIEW_QUERY__ = 'target=financing&source=sheet';
    window.REVIEW_TARGET = 'financing';
    window.REVIEW_SOURCE = 'sheet';
    window.XLSX = {
      read: vi.fn(() => ({ SheetNames: ['融资台账'], Sheets: { 融资台账: {} } })),
      utils: {
        sheet_to_json: vi.fn(() => [
          ['业务单位', '金融机构名称', '融资类别', '剩余本金余额', '利率(%)'],
          ['测试水务公司', '测试银行', '流动资金贷款', '1,000', '3.50']
        ])
      }
    };
    vi.stubGlobal('XLSX', window.XLSX);
  });

  it('真实 CSV 文件 → 本地解析 → 确认审阅 → financing dataset', async () => {
    buildReviewDom();
    const dispose = mountUploadReviewBootstrap();
    try {
      const file = new File([
        '业务单位,金融机构名称,融资类别,剩余本金余额,利率(%)\n测试水务公司,测试银行,流动资金贷款,1000,3.50'
      ], '融资台账.csv', { type: 'text/csv' });
      Object.defineProperty(file, 'text', {
        value: async () => '业务单位,金融机构名称,融资类别,剩余本金余额,利率(%)\n测试水务公司,测试银行,流动资金贷款,1000,3.50'
      });
      window.uploadReviewPageApi.handleFiles([file]);
      await new Promise(resolve => setTimeout(resolve, 250));

      const files = window.uploadReviewPageDeps.getReviewFiles();
      expect(files).toHaveLength(1);
      expect(files[0].sheets?.[0]?.block?.rows?.[0]).toEqual([
        '测试水务公司', '测试银行', '流动资金贷款', '1,000', '3.50'
      ]);

      window.uploadReviewPageApi.confirmReviewAction();
      const dataset = loadReviewDataset('financing');
      expect(dataset?.target).toBe('financing');
      expect(dataset?.tables.some(table => table.records.some(record => (
        record.finEntity === '测试水务公司' && record.loanBank === '测试银行'
      )))).toBe(true);
    } finally {
      dispose();
      vi.unstubAllGlobals();
      delete window.XLSX;
    }
  });
});
