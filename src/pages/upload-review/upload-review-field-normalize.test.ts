// 字段归一交互集成测试（真实 bootstrap + mock XLSX + mock field-annotation SSE）。
//
// 覆盖参照「工资字段归一」工作台的四个交互点，全部复用现有 upload-review 状态与动作：
// 1. sheet 合并：多 Sheet 文件提供「合并 Sheets」视图（表头并集 + 跨表同名列合并 + 数据追加）；
// 2. AI 处理态：字段归一运行中文件标签旋转（tab-spin）+「处理中」徽章，替代全屏蒙版；
// 3. 页面锁定：处理中的文件视图锁定（.review-content.ai-locked，暂停编辑）；
// 4. 结果更新态/待确认态：AI schema 回填标签行、待确认徽标（ai-review-badge）、
//    未能识别列保留原始标签 + 「未能识别」徽标（ai-ignore-badge），合并视图归一按列名分发各 sheet 草稿。

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { mountUploadReviewBootstrap } from './upload-review-bootstrap';

vi.mock('../../utils/vendor-loader.js', () => ({
  ensureXLSX: vi.fn(async () => {})
}));

const mocks = vi.hoisted(() => ({
  readFastGPTConfig: vi.fn(),
  resolveFastGPTConfig: vi.fn()
}));

vi.mock('../../services/fastgpt/config-loader', () => ({
  readFastGPTConfig: mocks.readFastGPTConfig,
  resolveFastGPTConfig: mocks.resolveFastGPTConfig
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

// 多 Sheet 工资表：一月 / 二月，表头有并集也有差异列（交通费跨表同名）。
const JAN_MATRIX = [
  ['姓名', '基本工资', '交通费'],
  ['甲', '8000', '300'],
  ['乙', '9000', '400']
];
const FEB_MATRIX = [
  ['姓名', '月绩效工资', '交通费'],
  ['丙', '1500', '200']
];

/** AI 字段归一 SSE 外壳：匹配列 / 低置信待确认列 / 未能识别列（__ignore__）混合。 */
function buildFieldMappingShell() {
  return {
    schemaVersion: '1.1',
    templateType: 'field_mapping_collection',
    thresholds: { lowConfidenceThreshold: 0.7, reviewConfidenceThreshold: 0.9 },
    schemas: [{
      schemaVersion: '1.1',
      templateType: 'field_mapping_schema',
      schemaId: 'schema-payroll',
      columns: [
        { columnIndex: 0, sourceHeader: '姓名', key: 'employeeName', label: '员工姓名', confidence: 0.98, requiresReview: false },
        { columnIndex: 1, sourceHeader: '基本工资', key: 'baseSalary', label: '基本工资', confidence: 0.55, reason: '低置信，建议人工确认', requiresReview: false },
        { columnIndex: 2, sourceHeader: '交通费', key: '__ignore__', confidence: 0.99, requiresReview: false }
      ]
    }]
  };
}

function stubAnnotationFetch(): ReturnType<typeof vi.fn> {
  const shell = buildFieldMappingShell();
  const delta = JSON.stringify({ choices: [{ delta: { content: JSON.stringify(shell) } }] });
  const fetchMock = vi.fn(async () => new Response(new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(new TextEncoder().encode(`data: ${delta}\n\n`));
      controller.enqueue(new TextEncoder().encode('data: [DONE]\n\n'));
      controller.close();
    }
  }), { status: 200 }));
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

function makeWorkbookFile(name = '工资表.xlsx'): File {
  const file = new File(['dummy'], name, { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  Object.defineProperty(file, 'arrayBuffer', { value: async () => new ArrayBuffer(0) });
  return file;
}

interface DiagSheetRec { sheetName?: string }
interface DiagFileRec { fileName?: string; sheets?: DiagSheetRec[]; tableId?: string }
interface DiagDeps {
  getReviewFiles?: () => unknown[];
  getMergedSheetView?: () => unknown;
  getMergedTableView?: () => unknown;
}

function reviewFiles(): DiagFileRec[] {
  return (window.uploadReviewPageDeps as DiagDeps | undefined)?.getReviewFiles?.() as DiagFileRec[];
}
function mergedSheetView(): boolean {
  return Boolean((window.uploadReviewPageDeps as DiagDeps | undefined)?.getMergedSheetView?.());
}

describe('字段归一交互（sheet 合并 / AI 处理态 / 页面锁定 / 结果更新态）', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.restoreAllMocks();
    mocks.readFastGPTConfig.mockImplementation((key: string) => key === 'FASTGPT_AI_ANNOTATION_CONFIG'
      ? { baseUrl: 'https://fastgpt.test', apiKey: 'secret', appId: 'annotation-app', path: '/chat' }
      : null);
    mocks.resolveFastGPTConfig.mockReturnValue({
      baseUrl: 'https://fastgpt.test',
      apiKey: 'secret',
      appId: 'annotation-app',
      path: '/chat'
    });
    delete window.__UPLOAD_REVIEW_QUERY__;
    delete window.REVIEW_TARGET;
    delete window.REVIEW_SOURCE;
    delete window.uploadReviewPageApi;
    delete window.uploadReviewPageDeps;
    delete window.UPLOAD_REVIEW_TEXT_LAYOUT;
    window.UPLOAD_REVIEW_TEXT_LAYOUT = 'immersive';
    window.__UPLOAD_REVIEW_QUERY__ = 'target=forecast&embedded=1';
    window.REVIEW_TARGET = 'forecast';
    window.REVIEW_SOURCE = 'sheet';

    window.XLSX = {
      read: vi.fn(() => ({
        SheetNames: ['一月', '二月'],
        Sheets: { 一月: { __matrix: JAN_MATRIX }, 二月: { __matrix: FEB_MATRIX } }
      })),
      utils: {
        sheet_to_json: vi.fn((...args: unknown[]) => {
          const sheet = args[0] as { __matrix?: string[][] } | undefined;
          return sheet?.__matrix || [];
        })
      },
      writeFile: vi.fn()
    };
    vi.stubGlobal('XLSX', window.XLSX);
  });

  it('sheet 合并：多 Sheet 文件渲染「合并 Sheets」视图（表头并集 + 跨表同名列合并 + 数据追加）', async () => {
    buildReviewDom();
    const dispose = mountUploadReviewBootstrap();
    try {
      window.uploadReviewPageApi!.handleFiles!([makeWorkbookFile()]);
      await new Promise(resolve => setTimeout(resolve, 400));

      const files = reviewFiles();
      expect(files).toHaveLength(1);
      expect(files[0]?.sheets).toHaveLength(2);
      expect(files[0]?.sheets?.map(sheet => sheet.sheetName)).toEqual(['一月', '二月']);

      // 初始只显示真实 Sheet；合并动作位于当前表格工具栏。
      expect([...document.querySelectorAll<HTMLButtonElement>('.table-tools button')].map(button => button.textContent)).toEqual(['一月', '二月', '合并 Sheets']);
      const mergeTab = document.querySelector<HTMLButtonElement>('.table-tools button[data-merge-sheet]');
      expect(mergeTab).toBeTruthy();

      // 点击表格工具栏合并动作 → 合并视图：表头并集、数据追加、缺列补空
      mergeTab!.click();
      await new Promise(resolve => setTimeout(resolve, 0));
      expect(mergedSheetView()).toBe(true);

      const headCells = [...document.querySelectorAll<HTMLElement>('#reviewContent .original-head th')]
        .filter(cell => !cell.classList.contains('control-cell'));
      expect(headCells.map(cell => cell.textContent)).toEqual(['姓名', '基本工资', '交通费', '月绩效工资']);

      const dataRows = [...document.querySelectorAll<HTMLTableRowElement>('#reviewContent .review-table tr')]
        .filter(row => !row.classList.contains('key-row') && !row.classList.contains('original-head'));
      expect(dataRows).toHaveLength(3);
      const cellsOf = (row: HTMLTableRowElement) => [...row.cells]
        .filter(cell => !cell.classList.contains('control-cell'))
        .map(cell => cell.textContent?.trim() || '');
      expect(cellsOf(dataRows[0])).toEqual(['甲', '8000', '300', '']);
      expect(cellsOf(dataRows[2])).toEqual(['丙', '', '200', '1500']);

      // 合并视图不再显示原始 Sheet；通过唯一返回动作回到原始 Sheet 导航。
      expect(document.querySelector('.table-tools button[data-sheet]')).toBeNull();
      document.querySelector<HTMLButtonElement>('.table-tools button[data-exit-sheet-merge]')!.click();
      const febTab = [...document.querySelectorAll<HTMLButtonElement>('.table-tools button[data-sheet]')]
        .find(button => button.textContent === '二月');
      febTab!.click();
      await new Promise(resolve => setTimeout(resolve, 0));
      expect(mergedSheetView()).toBe(false);
      const febHead = [...document.querySelectorAll<HTMLElement>('#reviewContent .original-head th')]
        .filter(cell => !cell.classList.contains('control-cell'));
      expect(febHead.map(cell => cell.textContent)).toEqual(['姓名', '月绩效工资', '交通费']);
    } finally {
      dispose();
      vi.unstubAllGlobals();
      delete window.XLSX;
    }
  });

  it('多表多 Sheet：顶部「合并多表多 Sheet」按钮汇总所有表格文件', async () => {
    buildReviewDom();
    const dispose = mountUploadReviewBootstrap();
    try {
      window.uploadReviewPageApi!.handleFiles!([
        makeWorkbookFile('工资表一.xlsx'),
        makeWorkbookFile('工资表二.xlsx')
      ]);
      await new Promise(resolve => setTimeout(resolve, 400));

      const mergeTab = document.querySelector<HTMLButtonElement>('.table-tools button[data-merge-table]');
      expect(mergeTab?.textContent).toBe('合并本包多表多 Sheet');
      mergeTab!.click();
      await new Promise(resolve => setTimeout(resolve, 0));

      expect((window.uploadReviewPageDeps as DiagDeps).getMergedTableView?.()).toBe(true);
      const headCells = [...document.querySelectorAll<HTMLElement>('#reviewContent .original-head th')]
        .filter(cell => !cell.classList.contains('control-cell'));
      expect(headCells.map(cell => cell.textContent)).toEqual(['姓名', '基本工资', '交通费', '月绩效工资']);
      expect(document.querySelectorAll('#reviewContent .review-table tr:not(.key-row):not(.original-head)').length).toBe(6);
    } finally {
      dispose();
      vi.unstubAllGlobals();
      delete window.XLSX;
    }
  });

  it('AI 处理态 + 页面锁定 + 结果更新态：标签旋转、视图锁定、归一回填与待确认/未能识别徽标', async () => {
    buildReviewDom();
    const dispose = mountUploadReviewBootstrap();
    const fetchMock = stubAnnotationFetch();
    try {
      window.uploadReviewPageApi!.handleFiles!([makeWorkbookFile()]);
      await new Promise(resolve => setTimeout(resolve, 400));

      // 进入合并视图后执行字段归一（合并表即归一目标表）
      const mergeTab = document.querySelector<HTMLButtonElement>('.table-tools button[data-merge-sheet]');
      expect(mergeTab).toBeTruthy();
      mergeTab!.click();
      await new Promise(resolve => setTimeout(resolve, 0));

      const alignPromise = window.uploadReviewPageApi!.runAutoAlignForActiveTable!() as Promise<unknown>;

      // AI 处理态：文件标签旋转等待圈 + 「处理中」徽章；页面锁定（合并视图暂停编辑）
      const workingTab = document.querySelector<HTMLButtonElement>('#fileTabs button.ai-working');
      expect(workingTab).toBeTruthy();
      expect(workingTab!.querySelector('.tab-spin')).toBeTruthy();
      expect(workingTab!.querySelector('.tab-ai-tag')?.textContent).toBe('处理中');
      const reviewContent = document.getElementById('reviewContent')!;
      expect(reviewContent.classList.contains('ai-locked')).toBe(true);

      const schema = await alignPromise;
      expect(schema).toBeTruthy();

      // 标签栏按计算语义拆成核心/次要/外置三组；未匹配 AI 标签只在外置组提示。
      expect([...document.querySelectorAll<HTMLElement>('#tagGroupList .tag-group-item')]
        .map(item => item.dataset.tagCategory)).toEqual(['core', 'secondary', 'external']);
      document.querySelector<HTMLButtonElement>('#tagGroupList .tag-group-external .tag-group-btn')?.click();
      expect(document.querySelector('#tagGroupList .tag-group-external')?.textContent).toContain('employeeName');

      // 结果更新态：AI 回填标签行（值更新 + dataset.key），解除页面锁定。
      // 注意：forecast 场景 registry 无员工工资字段，AI tag 未匹配 canonical 字段时走 fail-closed
      // （setUnresolvedTag 写回 AI tag + 待确认徽标），不冒充有效字段；匹配成功路径由单元测试覆盖。
      expect(reviewContent.classList.contains('ai-locked')).toBe(false);
      expect(document.querySelector('#fileTabs button.ai-working')).toBeNull();
      const inputs = [...document.querySelectorAll<HTMLInputElement>('#reviewContent .key-row .key-input')];
      // 第 1 列：AI tag 已回填（未匹配 registry → 待确认徽标）
      expect(inputs[0]?.value).toBe('employeeName');
      expect(inputs[0]?.closest('.mapping-cell')?.querySelector('.ai-review-badge')?.textContent).toBe('待确认');
      // 低置信列：待确认徽标
      expect(inputs[1]?.value).toBe('baseSalary');
      expect(inputs[1]?.closest('.mapping-cell')?.querySelector('.ai-review-badge')?.textContent).toBe('待确认');
      // 未能识别列：保留原始标签 + 「未能识别」徽标
      expect(inputs[2]?.value).toBe('交通费');
      expect(inputs[2]?.dataset.key).toBe('__ignore__');
      expect(inputs[2]?.closest('.mapping-cell')?.querySelector('.ai-ignore-badge')?.textContent).toBe('未能识别');

      // 合并视图归一按并集列名分发写回各 sheet 草稿（切回具体 sheet 仍可见归一结果）
      // 草稿键使用原始 XLSX 文件名 + Sheet 名。
      const janDraft = JSON.parse(localStorage.getItem('bon_mapping_draft_v2_forecast::unscoped::工资表.xlsx::一月') || 'null');
      expect(janDraft).not.toBeNull();
      expect(janDraft.mappings.find((item: { key: string }) => item.key === 'employeeName')?.columnIndex).toBe(0);
      const febDraft = JSON.parse(localStorage.getItem('bon_mapping_draft_v2_forecast::unscoped::工资表.xlsx::二月') || 'null');
      expect(febDraft).not.toBeNull();
      // 二月无「基本工资」列：该列按列名匹配不到时不分发（fail-closed）
      expect(febDraft.mappings.some((item: { key: string }) => item.key === 'baseSalary')).toBe(false);
      expect(febDraft.mappings.find((item: { key: string }) => item.key === 'employeeName')?.columnIndex).toBe(0);

      expect(fetchMock).toHaveBeenCalledWith('https://fastgpt.test/chat', expect.objectContaining({ method: 'POST' }));
    } finally {
      dispose();
      vi.unstubAllGlobals();
      delete window.XLSX;
    }
  });

  it('后台归一：切换文件/Sheet 不取消任务，结果写回发起时文件草稿', async () => {
    buildReviewDom();
    const dispose = mountUploadReviewBootstrap();
    stubAnnotationFetch();
    try {
      window.uploadReviewPageApi!.handleFiles!([makeWorkbookFile()]);
      await new Promise(resolve => setTimeout(resolve, 400));

      // 在当前 Sheet（一月，非合并视图）发起字段归一，任务开始后立即切到二月
      const alignPromise = window.uploadReviewPageApi!.runAutoAlignForActiveTable!() as Promise<unknown>;
      const febTab = [...document.querySelectorAll<HTMLButtonElement>('.table-tools button[data-sheet]')]
        .find(button => button.textContent === '二月');
      febTab!.click();
      await new Promise(resolve => setTimeout(resolve, 0));

      const schema = await alignPromise;
      expect(schema).toBeTruthy();

      // 结果写回发起时文件（一月）的草稿，切回即恢复（草稿键使用原始 XLSX 文件名 + Sheet 名）
      const janDraft = JSON.parse(localStorage.getItem('bon_mapping_draft_v2_forecast::unscoped::工资表.xlsx::一月') || 'null');
      expect(janDraft).not.toBeNull();
      expect(janDraft.mappings.some((item: { key: string }) => item.key === 'employeeName')).toBe(true);
      // 当前视图（二月）不受影响：仍无待确认/未能识别徽标
      expect(document.querySelectorAll('#reviewContent .ai-review-badge').length).toBe(0);
    } finally {
      dispose();
      vi.unstubAllGlobals();
      delete window.XLSX;
    }
  });
});
