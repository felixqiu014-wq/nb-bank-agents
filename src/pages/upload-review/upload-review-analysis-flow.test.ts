// 经营分析示例数据确认回流纵向切片（target=analysis 真实链路回归）。
//
// 覆盖（真实 bootstrap + mock XLSX + handleFiles + confirmReviewAction）：
// - saveReviewDataset 写入 bon_review_confirmed_dataset_v3_analysis，target=analysis；
// - 纵向报表（利润表/资产负债表/现金流量表：项目行 + 本期/对比期金额列）在确认回流时
//   转置为标准记录，records 含 analysis-model 需要的 revenue/operatingCost/period 等键；
// - 预置映射草稿按 legacy 解析后的文件名（<原名>---<sheet>.csv）落键，科目余额表等
//   标准列头表恢复语义键（sampleParsedFileName 契约）；
// - 预算表记录缺 period 时由预算期间回填，buildAnalysisIndicatorModel 可构建指标模型。

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { mountUploadReviewBootstrap } from './upload-review-bootstrap';
import { loadReviewDataset } from '../../services/storage/review-dataset-store';
import { buildAnalysisIndicatorModel } from '../../services/analysis/analysis-model';
import {
  analysisHeaderKeys,
  analysisTableHeaders,
  sampleParsedFileName
} from '../../config/upload-review-samples';

vi.mock('../../utils/vendor-loader.js', () => ({
  ensureXLSX: vi.fn(async () => {})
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

// 与 public/data/analysis-samples/ 真实文件矩阵一致（含 03-资产负债表 补充的偿债/期初项目行）。
const INCOME_MATRIX = [
  ['项目', '本期金额(万元)', '对比期金额(万元)'],
  ['营业收入', '12500', '11800'],
  ['营业成本', '9425', '8578'],
  ['销售费用', '525', '484'],
  ['管理费用', '1013', '873'],
  ['研发费用', '725', '661'],
  ['财务费用', '238', '153'],
  ['非营业收入', '80', '60'],
  ['非营业支出', '20', '10'],
  ['所得税费用', '400', '380'],
  ['净利润', '2244', '1789']
];
const SUBJECT_MATRIX = [
  ['科目编码', '科目名称', '期初余额(万元)', '本期借方发生额(万元)', '本期贷方发生额(万元)', '期末余额(万元)', '借贷方向'],
  ['1001', '货币资金', '4560', '10830', '11210', '4180', '借'],
  ['1122', '应收账款', '2600', '3155', '2600', '3155', '借'],
  ['1405', '存货', '8300', '9425', '8825', '8900', '借'],
  ['2202', '应付账款', '4100', '4550', '5000', '4550', '贷'],
  ['2001', '短期借款', '3200', '1200', '3200', '5200', '贷'],
  ['6001', '主营业务收入', '0', '0', '12500', '12500', '贷']
];
const BALANCE_MATRIX = [
  ['项目', '本期金额(万元)', '对比期金额(万元)'],
  ['货币资金', '4544', '4560'],
  ['应收账款期初', '2600', '2500'],
  ['应收账款', '3155', '2600'],
  ['存货期初', '8300', '8100'],
  ['存货', '8900', '8300'],
  ['应付账款期初', '4100', '3900'],
  ['应付账款', '4550', '4100'],
  ['短期借款', '5200', '3200'],
  ['一年内到期非流动负债', '0', '0'],
  ['净资产', '23000', '22800']
];
const CASH_MATRIX = [
  ['项目', '本期金额(万元)', '对比期金额(万元)'],
  ['期初现金', '4560', '4870'],
  ['经营现金流入', '10940', '11200'],
  ['经营现金流出', '12200', '10720'],
  ['经营净现金流', '-1260', '480'],
  ['资本性支出', '700', '340'],
  ['投资净现金流', '-680', '-320'],
  ['筹资净现金流', '1950', '-150'],
  ['汇率影响', '0', '0'],
  ['期末现金', '3310', '5470']
];
const BUDGET_MATRIX = [
  ['预算类别', '预算项目', '预算科目', '预算金额(万元)', '预算期间', '责任部门'],
  ['收入', '营业收入', '工业装备', '5750', '2026-08', '销售一部'],
  ['收入', '营业收入', '技术服务', '2750', '2026-08', '技术部'],
  ['费用', '管理费用', '信息化服务费', '420', '2026-08', '信息部'],
  ['费用', '管理费用', '咨询服务费', '280', '2026-08', '总经办'],
  ['资本', '资本性支出', '设备购置', '700', '2026-08', '生产部']
];

const SAMPLE_FILES: Array<{ name: string; sheet: string; tableId: string; matrix: string[][] }> = [
  { name: '01-利润表.xlsx', sheet: '利润表', tableId: 'incomeStatement', matrix: INCOME_MATRIX },
  { name: '02-科目余额表.xlsx', sheet: '科目余额表', tableId: 'subjectBalance', matrix: SUBJECT_MATRIX },
  { name: '03-资产负债表.xlsx', sheet: '资产负债表', tableId: 'balanceSheet', matrix: BALANCE_MATRIX },
  { name: '04-现金流量表.xlsx', sheet: '现金流量表', tableId: 'cashFlowStatement', matrix: CASH_MATRIX },
  { name: '05-预算表.xlsx', sheet: '预算表', tableId: 'budgetTable', matrix: BUDGET_MATRIX }
];

/** 模拟 Panel.loadExampleData 的预置映射草稿写入（复刻 writeDefaultMappingDrafts + sampleParsedFileName）。 */
function writeAnalysisMappingDrafts(): void {
  const prefix = 'bon_mapping_draft_v2_analysis::';
  SAMPLE_FILES.forEach(item => {
    const headerMap = analysisHeaderKeys[item.name] || {};
    const headers = analysisTableHeaders[item.name] || Object.keys(headerMap);
    const mappings = headers.map((sourceHeader, columnIndex) => ({
      columnIndex,
      key: headerMap[sourceHeader] || `field_${columnIndex + 1}`,
      label: sourceHeader
    }));
    localStorage.setItem(
      `${prefix}${item.tableId}::${sampleParsedFileName(item.name, item.sheet)}::${item.sheet}`,
      JSON.stringify({ tableId: item.tableId, sheetName: item.sheet, savedAt: Date.now(), mappings })
    );
  });
}

describe('Analysis 示例数据确认回流（纵向项目行 → 标准记录）', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.restoreAllMocks();
    delete window.__UPLOAD_REVIEW_QUERY__;
    delete window.REVIEW_TARGET;
    delete window.REVIEW_SOURCE;
    delete window.uploadReviewPageApi;
    delete window.uploadReviewPageDeps;
    delete window.UPLOAD_REVIEW_TEXT_LAYOUT;
    window.UPLOAD_REVIEW_TEXT_LAYOUT = 'immersive';
    window.__UPLOAD_REVIEW_QUERY__ = 'target=analysis&embedded=1';
    window.REVIEW_TARGET = 'analysis';
    window.REVIEW_SOURCE = 'sheet';

    const queue = SAMPLE_FILES.map(item => ({ sheet: item.sheet, matrix: item.matrix }));
    window.XLSX = {
      read: vi.fn(() => {
        const item = queue.shift() || { sheet: 'Sheet1', matrix: [] };
        return { SheetNames: [item.sheet], Sheets: { [item.sheet]: { __matrix: item.matrix } } };
      }),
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

  it('saveReviewDataset 写入 bon_review_confirmed_dataset_v3_analysis，记录含 revenue/operatingCost/period', async () => {
    buildReviewDom();
    writeAnalysisMappingDrafts();
    const dispose = mountUploadReviewBootstrap();
    try {
      const files = SAMPLE_FILES.map(item => {
        const file = new File(['dummy'], item.name, { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
        // jsdom 的 File 无 arrayBuffer（真实浏览器存在），注入空 buffer 交给 mock XLSX。
        Object.defineProperty(file, 'arrayBuffer', { value: async () => new ArrayBuffer(0) });
        return file;
      });
      window.uploadReviewPageApi!.handleFiles!(files);
      await new Promise(resolve => setTimeout(resolve, 500));

      const reviewFiles = window.uploadReviewPageDeps!.getReviewFiles!();
      expect(reviewFiles).toHaveLength(5);

      window.uploadReviewPageApi!.confirmReviewAction!();

      // 1. 确认数据 key 写入且 target=analysis（正式分析快照入口）
      const raw = JSON.parse(localStorage.getItem('bon_review_confirmed_dataset_v3_analysis') || 'null');
      expect(raw?.target).toBe('analysis');
      expect(raw?.tables?.length).toBe(5);

      // 2. 确认后的源表头映射立即写入学习词典，后续同类表头可复用。
      const learningDictionary = JSON.parse(localStorage.getItem('bon_tag_learning_dict_v2_analysis') || '{}');
      expect(learningDictionary['subjectBalance::科目编码']).toBe('subjectCode');
      expect(learningDictionary['subjectBalance::期末余额(万元)']).toBe('endingBalance');

      const dataset = loadReviewDataset('analysis');
      expect(dataset?.target).toBe('analysis');

      // 2. 纵向报表转置：利润表记录含 period + revenue/operatingCost 语义键
      const income = dataset!.tables.find(table => table.tableId === 'incomeStatement');
      expect(income).toBeTruthy();
      expect(income!.records.find(record => record.period === '2026-08')?.revenue).toBe('12500');
      expect(income!.records.find(record => record.period === '2026-08')?.operatingCost).toBe('9425');
      expect(income!.records.find(record => record.period === '2026-07')?.revenue).toBe('11800');
      expect(income!.records.every(record => record.period)).toBe(true);

      // 3. 现金流量表 / 资产负债表转置出语义键
      const cash = dataset!.tables.find(table => table.tableId === 'cashFlowStatement');
      expect(cash!.records.find(record => record.period === '2026-08')?.opCashNet).toBe('-1260');
      const balance = dataset!.tables.find(table => table.tableId === 'balanceSheet');
      expect(balance!.records.find(record => record.period === '2026-08')?.arBalance).toBe('3155');
      expect(balance!.records.find(record => record.period === '2026-08')?.shortTermLoan).toBe('5200');

      // 4. 标准列头表草稿恢复：科目余额表记录含 subjectCode/openingBalance（sampleParsedFileName 契约）
      const subjects = dataset!.tables.find(table => table.tableId === 'subjectBalance');
      expect(subjects!.records[0]?.subjectCode).toBe('1001');
      expect(subjects!.records[0]?.openingBalance).toBe('4560');
      expect(subjects!.records[0]?.debitAmount).toBe('10830');

      // 5. 预算表缺 period 时由预算期间回填
      const budget = dataset!.tables.find(table => table.tableId === 'budgetTable');
      expect(budget!.records.every(record => record.period === '2026-08' && record.budgetAmount)).toBe(true);

      // 6. analysis-model 可构建正式指标模型（快照不再为空态）
      const model = buildAnalysisIndicatorModel(dataset);
      expect(model).not.toBeNull();
      expect(model!.periods.current.key).toBe('2026-08');
      expect(model!.periods.previous.key).toBe('2026-07');
      expect(model!.modules.length).toBe(4);
      const revenueMetric = model!.modules
        .flatMap(module => module.groups)
        .flatMap(group => group.metrics)
        .find(metric => metric.key === 'revenue');
      expect(revenueMetric?.current).toBe(12500);
    } finally {
      dispose();
      vi.unstubAllGlobals();
      delete window.XLSX;
    }
  });

  it('sampleParsedFileName：xlsx/xls 按 legacy 解析规则生成 <原名>---<sheet>.csv，非表格文件保持原名', () => {
    expect(sampleParsedFileName('01-利润表.xlsx', '利润表')).toBe('01-利润表---利润表.csv');
    expect(sampleParsedFileName('02-科目余额表.xlsx', '科目余额表')).toBe('02-科目余额表---科目余额表.csv');
    expect(sampleParsedFileName('bill-001.jpg', '票据台账')).toBe('bill-001.jpg');
  });
});
