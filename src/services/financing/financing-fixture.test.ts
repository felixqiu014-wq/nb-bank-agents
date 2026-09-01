import { describe, expect, it } from 'vitest';
import { agentData } from '../../domain/agent-data';
import { buildFinancingLedgerTabs, FINANCING_LEDGER_CORE_FIELDS } from '../financing/financing-ledger-template';
import { createFinancingStore } from '../financing/financing-store';
import fixture from '../../../tests/fixtures/financing/standard-dataset.json';

/**
 * 第一套融资业务测试数据只允许在测试中使用，不能被生产页面 import。
 * 该测试验证“资料包 → 领域模型”的第一段闭环，后续接入真实存储时继续复用。
 */
describe('融资管理第一套数据集', () => {
  it('可以从正式测试资料包构建融资模型', () => {
    const model = agentData.buildFinancingModel(fixture, { today: '2026-07-29' });

    expect(model).not.toBeNull();
    expect(model?.ledger).toHaveLength(6); // 4 本币 + 外币贷款 1 + 进口押汇 1
    // 独立外币表：financingLedger 5 条（4 本币 + 1 押汇）+ forex 1 条（外币贷款），合并后不丢数据、行数一致
    expect(agentData.tableRecords(fixture, 'financingLedger')).toHaveLength(5);
    expect(agentData.tableRecords(fixture, 'forex')).toHaveLength(1);
    expect(model?.credits).toHaveLength(3);
    expect(model?.repayments).toHaveLength(5);
    // 本币 22,000 + 外币 250 + 押汇 100（外币不折算，直接计入）
    expect(model?.kpis.totalOutstanding).toBe(22350);
    expect(model?.kpis.totalCredit).toBe(43000);
    expect(model?.kpis.currentMonthDue).toBeGreaterThan(0);
    expect(model?.source).toBe('review-dataset');
  });

  it('无目标或无业务记录的数据不能进入融资看板', () => {
    expect(agentData.buildFinancingModel({ target: 'forecast', tables: [] })).toBeNull();
    expect(agentData.buildFinancingModel({ target: 'financing', tables: [] })).toBeNull();
  });

  it('fixture 加载后外币表可见：产品台账 foreign.visible=true 且按外币贷款/押汇/国际证分组', () => {
    const model = agentData.buildFinancingModel(fixture, { today: '2026-07-29' });
    expect(model).not.toBeNull();

    const store = createFinancingStore({
      tabs: buildFinancingLedgerTabs(),
      model,
      dataset: fixture,
      sourceType: 'review-dataset',
      today: '2026-07-29'
    });

    // 模型层显式保留分类字段（不依赖 source 快照）
    const foreignLoan = model!.ledger!.find(item => String(item.ccy) === 'USD' && item.source?.financingType === '外币贷款');
    expect(foreignLoan?.financingType).toBe('外币贷款');
    expect(foreignLoan?.category).toBe('外币贷款');
    const advance = model!.ledger!.find(item => String(item.ccy) === 'USD' && item.source?.financingType === '进口押汇');
    expect(advance?.bizType).toBe('进口押汇');
    expect(advance?.category).toBe('进口押汇');

    // 外币明细：三类产品全部可见，行数匹配 fixture（外币贷款 1 + 押汇 1 + 国际证 1）
    const products = store.getFinancingProducts();
    expect(products.foreign.visible).toBe(true);
    expect(products.foreign.types.map(group => group.type)).toEqual(['外币贷款', '押汇', '国际证']);
    expect(products.foreign.types.reduce((sum, group) => sum + group.rows.length, 0)).toBe(3);
    // 外币分组行完整（导出外币明细所需字段）
    const forexRows = products.foreign.types[0].rows;
    expect(forexRows[0].unit).toBe('华东水务集团');
    expect(forexRows[0].bank).toBe('中国银行宁波分行');
    expect(forexRows[0].balance).toBe(250);
    expect(forexRows[0].rate).toBeCloseTo(6.2, 1);
    expect(forexRows[0].dueDate).toBe('2027-05-19');

    // 本币行为不变：本币明细可见且行数匹配（本币贷款 4 + 银承/国内证 2）
    expect(products.local.visible).toBe(true);
    expect(products.local.types.reduce((sum, group) => sum + group.rows.length, 0)).toBe(6);
    expect(products.local.types.map(group => group.type)).toContain('流动贷款');
    expect(products.local.types.map(group => group.type)).toContain('国内证');
  });

  it('store 拆分后外币行可被 getLedger 查询（外币贷款/押汇/国际证 sheet）', () => {
    const model = agentData.buildFinancingModel(fixture, { today: '2026-07-29' });
    expect(model).not.toBeNull();

    const store = createFinancingStore({
      tabs: buildFinancingLedgerTabs(),
      model,
      dataset: fixture,
      sourceType: 'review-dataset',
      today: '2026-07-29'
    });

    const forex = store.getLedger('forex').rows;
    expect(forex).toHaveLength(1);
    expect(forex[0].__id).toBe('F-2026-005');
    expect(forex[0].ccy).toBe('USD');
    expect(forex[0].category).toBe('外币贷款');

    // 独立外币表行数据完整：实体/银行/余额/利率/到期日/LIBOR 取值
    const forexDetail = store.getLedger('forex', 'all').rows[0];
    expect(forexDetail.entity).toBe('华东水务集团');
    expect(forexDetail.bank).toBe('中国银行宁波分行');
    expect(forexDetail.balance).toBe(250);
    expect(forexDetail.rate).toBeCloseTo(6.2, 1);
    expect(forexDetail.dueDate).toBe('2027-05-19');
    expect(forexDetail.liborDate).toBe('2026-05-15');
    expect(forexDetail.liborRate).toBeCloseTo(5.2, 1);

    const advance = store.getLedger('advance').rows;
    expect(advance).toHaveLength(1);
    expect(advance[0].__id).toBe('F-2026-006');
    expect(advance[0].ccy).toBe('USD');
    expect(advance[0].category).toBe('进口押汇');

    const lc = store.getLedger('lc').rows;
    expect(lc).toHaveLength(1);
    expect(lc[0].ccy).toBe('USD');
    expect(lc[0].category).toBe('国际信用证');
  });

  it('状态列补齐：bills/lc/credit 模板与核心字段视图均含状态列', () => {
    const tabs = buildFinancingLedgerTabs();
    ['bills', 'lc', 'credit'].forEach(ledger => {
      expect(tabs[ledger].columns.some(column => column.key === 'status')).toBe(true);
      expect(FINANCING_LEDGER_CORE_FIELDS[ledger]).toContain('status');
    });
  });

  it('台账状态列透传源数据：票据/信用证/授信状态与到期日自洽', () => {
    const model = agentData.buildFinancingModel(fixture, { today: '2026-07-29' });
    expect(model).not.toBeNull();

    const store = createFinancingStore({
      tabs: buildFinancingLedgerTabs(),
      model,
      dataset: fixture,
      sourceType: 'review-dataset',
      today: '2026-07-29'
    });

    // 银承 2026-08-25 到期（晚于基线 2026-07-29）→ 存续；国内证 2026-07-20 到期 → 已兑付
    const bills = store.getLedger('bills', 'all').rows;
    expect(bills.find(row => row.instrumentNo === 'BILL-2026-001')?.status).toBe('存续');
    expect(bills.find(row => row.instrumentNo === 'LC-2026-002')?.status).toBe('已兑付');
    // 国际证（外币）未到期 → 存续
    expect(store.getLedger('lc', 'all').rows[0]?.status).toBe('存续');

    // 授信：未到期有效，已到期自洽
    const credits = store.getLedger('credit', 'all').rows;
    expect(credits.find(row => row.creditEntity === '华东水务集团')?.status).toBe('有效');
    expect(credits.find(row => row.creditEntity === '智慧水务公司')?.status).toBe('已到期');
  });

  it('状态缺失时不出现 正常/存续/已放款 等兜底伪装值', () => {
    const noStatusModel = {
      ledger: [
        { entity: '测试主体', bank: '测试银行', amount: 100, originalAmount: 100, ccy: 'CNY', source: { financingType: '流动资金贷款' } },
        { entity: '测试主体', bank: '测试银行', amount: 50, originalAmount: 50, ccy: 'USD', source: { financingType: '外币贷款' } },
        { entity: '测试主体', bank: '测试银行', amount: 30, originalAmount: 30, ccy: 'USD', source: { financingType: '进口押汇' } }
      ],
      instruments: [
        { id: 'bill-1', amount: 100, currency: 'CNY', source: { instrumentType: '银行承兑汇票' } },
        { id: 'lc-1', amount: 50, currency: 'USD', source: { instrumentType: '国际信用证' } }
      ],
      credits: [
        { id: 'c-1', bank: '测试银行', start: '2026-01-01', end: '2027-01-01', limit: 100, used: 0, remain: 100, currency: 'CNY', source: {} }
      ]
    };
    const store = createFinancingStore({
      tabs: buildFinancingLedgerTabs(),
      model: noStatusModel,
      sourceType: 'review-dataset',
      today: '2026-08-01'
    });

    ['loans', 'forex', 'advance', 'bills', 'lc'].forEach(ledger => {
      store.getLedger(ledger, 'all').rows.forEach(row => {
        expect(row.status).toBe('');
      });
    });
    store.getLedger('credit', 'all').rows.forEach(row => {
      expect(row.status).toBe('');
    });
    // 兜底伪装值不得出现（真实数据未提供状态时展示空值而非业务伪装）
    const statusValues = ['loans', 'forex', 'advance', 'bills', 'lc', 'credit']
      .flatMap(ledger => store.getLedger(ledger, 'all').rows.map(row => row.status));
    expect(statusValues).not.toContain('正常');
    expect(statusValues).not.toContain('存续');
    expect(statusValues).not.toContain('已放款');
  });

  it('fixture 加载后外币贷款纳入到期分布：foreign>0 且 foreignTypes 含外币贷款，本币不变', () => {
    const model = agentData.buildFinancingModel(fixture, { today: '2026-07-29' });
    expect(model).not.toBeNull();

    const store = createFinancingStore({
      tabs: buildFinancingLedgerTabs(),
      model,
      dataset: fixture,
      sourceType: 'review-dataset',
      today: '2026-07-29'
    });

    const dist = store.getMaturityDistribution();
    // 外币贷款 F-2026-005（余额 250）下次还本 2026-09-20 → 落入 2026-09 外币到期
    const sep = dist.points.find(point => point.month === '2026-09');
    expect(sep?.foreign).toBe(250);
    expect(dist.foreignTypes).toContain('外币贷款');
    // 本币不受影响：2026-08 本币到期 = F-2026-001(9000) + F-2026-002(6000) + 银承 BILL-2026-001(800)
    const aug = dist.points.find(point => point.month === '2026-08');
    expect(aug?.local).toBe(15800);
    // 窗口外不计入：外币贷款实际到期 2027-05-19 超出半年窗口（2026-08 ~ 2027-01）
    expect(dist.points.some(point => point.month === '2027-05')).toBe(false);
  });
});
