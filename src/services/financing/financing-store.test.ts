import { beforeEach, describe, expect, it } from 'vitest';
import { createFinancingStore } from './financing-store';
import type {
  FinancingDomainModel,
  FinancingLedgerConfig,
  FinancingLoanModelRow
} from '../../types/financing';

const tabs: Record<string, FinancingLedgerConfig> = {
  loans: {
    label: '贷款明细',
    fileName: '贷款明细',
    columns: [
      { key: 'unit', label: '融资主体' },
      { key: 'bank', label: '银行' },
      { key: 'balance', label: '余额', type: 'num' }
    ],
    rows: []
  }
};

/** 7-sheet 测试 tabs：bills/lc/advance 承接表外业务，替代旧「others」单表。 */
function sevenSheetTabs(): Record<string, FinancingLedgerConfig> {
  return {
    ...tabs,
    credit: { label: '综合授信额度', fileName: '综合授信额度', columns: [], rows: [] },
    bonds: { label: '债券明细', fileName: '债券明细', columns: [{ key: 'balance', label: '余额', type: 'num' }], rows: [] },
    forex: { label: '外币贷款', fileName: '外币贷款', columns: [{ key: 'amount', label: '金额', type: 'num' }], rows: [] },
    bills: { label: '银行承兑汇票&国内证&保函', fileName: '银承国内证保函', columns: [{ key: 'amount', label: '金额', type: 'num' }], rows: [] },
    lc: { label: '国际证', fileName: '国际证', columns: [{ key: 'amount', label: '金额', type: 'num' }], rows: [] },
    advance: { label: '押汇', fileName: '押汇', columns: [{ key: 'amount', label: '金额', type: 'num' }], rows: [] },
    repayment: { label: '还款计划明细', fileName: '还款计划明细', columns: [{ key: 'repaymentDate', label: '还款日' }, { key: 'interest', label: '利息', type: 'num' }], rows: [] }
  };
}

const loan: FinancingLoanModelRow = {
  entity: '测试公司',
  bank: '测试银行',
  amount: 100,
  originalAmount: 100,
  rate: 3.5,
  maturity: '2027-01-01',
  status: '正常'
};

const model: FinancingDomainModel = { ledger: [loan] };

describe('financing-store 无刷新回流', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('refreshFromModel 将空数据源切换为上传数据源并重建台账', () => {
    const store = createFinancingStore({ tabs, sourceType: 'empty', today: '2026-08-01' });
    expect(store.getState().source.type).toBe('empty');

    store.refreshFromModel(
      model,
      { target: 'financing', confirmedAt: '2026-08-02T00:00:00Z' },
      'review-dataset'
    );

    expect(store.getState().source.type).toBe('review-dataset');
    expect(store.getState().source.confirmedAt).toBe('2026-08-02T00:00:00Z');
    const loans = store.getLedger('loans');
    expect(loans.rows).toHaveLength(1);
    expect(loans.rows[0].unit).toBe('测试公司');
    expect(loans.rows[0].bank).toBe('测试银行');
    expect(store.getKpis().totalOutstanding).toBe(100);
  });

  it('refreshFromModel 可切回空数据源并清空台账', () => {
    const store = createFinancingStore({
      tabs,
      model,
      sourceType: 'review-dataset',
      today: '2026-08-01'
    });
    expect(store.getLedger('loans').rows).toHaveLength(1);

    store.refreshFromModel(null, null, 'empty');

    expect(store.getState().source.type).toBe('empty');
    expect(store.getLedger('loans').rows).toHaveLength(0);
    expect(store.getKpis().totalOutstanding).toBe(0);
  });

  it('refreshFromModel 可同步更新 LPR 状态', () => {
    const store = createFinancingStore({ tabs, sourceType: 'empty', today: '2026-08-01' });
    store.refreshFromModel(
      model,
      { target: 'financing', confirmedAt: '2026-08-02T00:00:00Z' },
      'review-dataset',
      {
        current: { date: '2026-08-03', y1: '3.10%', y5: '3.60%' },
        history: [['2026-08-03', '3.10%', '3.60%', '智能上传 LPR 文件']]
      }
    );
    expect(store.getLpr().current).toEqual({ date: '2026-08-03', y1: '3.10%', y5: '3.60%' });
    expect(store.getLpr().history).toHaveLength(1);
  });

  it('refreshFromModel 触发 refresh 订阅事件', () => {
    const store = createFinancingStore({ tabs, sourceType: 'empty', today: '2026-08-01' });
    const events: string[] = [];
    store.subscribe((_state, event) => events.push(event.type));

    store.refreshFromModel(model, null, 'review-dataset');

    expect(events).toContain('refresh');
  });
});

describe('financing-store F-02 统计卡片', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('getFinanceCards 返回 8 卡结构，余额与可用余额正确', () => {
    const store = createFinancingStore({
      tabs: sevenSheetTabs(),
      model,
      sourceType: 'review-dataset',
      today: '2026-08-15'
    });

    const cards = store.getFinanceCards();
    expect(cards).toHaveLength(8);
    const keys = cards.map(card => card.key);
    expect(keys).toEqual([
      'balance', 'interestMonth', 'loanDueMonth', 'billDueMonth',
      'available', 'interestNext', 'loanDueNext', 'billDueNext'
    ]);
    // 融资余额 = 贷款余额 100（测试模型）
    expect(cards[0].value).toBe(100);
    // 可用余额 = 授信总额 0 - 融资余额 100 → 0
    expect(cards[4].value).toBe(0);
    // 每张卡都有明细
    cards.forEach(card => {
      expect(card.detail).toBeDefined();
      expect(card.detail.title).toBeTruthy();
    });
  });

  it('setEntityFilter 后统计卡片按主体范围过滤', () => {
    const store = createFinancingStore({ tabs, model, sourceType: 'review-dataset', today: '2026-08-15' });
    // 全选：融资余额 = 100
    expect(store.getFinanceCards()[0].value).toBe(100);

    // 过滤到不存在的实体 → 余额为 0
    store.setEntityFilter(['不存在的主体']);
    expect(store.getFinanceCards()[0].value).toBe(0);

    // 恢复全选（空数组 = 全选）
    store.setEntityFilter([]);
    expect(store.getFinanceCards()[0].value).toBe(100);
  });

  it('getFinanceCards 触发 entity-filter 事件并联动 KPI', () => {
    const store = createFinancingStore({ tabs, model, sourceType: 'review-dataset', today: '2026-08-15' });
    const events: string[] = [];
    store.subscribe((_state, event) => events.push(event.type));

    store.setEntityFilter(['测试公司']);

    expect(events).toContain('entity-filter');
    expect(store.getKpis().totalOutstanding).toBe(100);
  });

  it('refreshDerived 触发 refresh 事件供图表/卡片联动', () => {
    const store = createFinancingStore({ tabs, model, sourceType: 'review-dataset', today: '2026-08-15' });
    const events: string[] = [];
    store.subscribe((_state, event) => events.push(event.type));

    store.refreshDerived();

    expect(events).toContain('refresh');
  });

  it('getMaturityDistribution 返回下月起 6 个月且按本币/外币拆分', () => {
    const store = createFinancingStore({
      tabs: sevenSheetTabs(),
      model,
      sourceType: 'review-dataset',
      today: '2026-08-15'
    });

    const distribution = store.getMaturityDistribution();
    // 从下个月起 6 个月
    expect(distribution.points).toHaveLength(6);
    expect(distribution.points[0].month).toBe('2026-09');
    expect(distribution.points[5].month).toBe('2027-02');
    // 测试模型贷款 2027-01-01 到期，金额 100（本币人民币）
    const jan = distribution.points.find(point => point.month === '2027-01');
    expect(jan).toBeDefined();
    expect(jan!.local).toBe(100);
    expect(jan!.foreign).toBe(0);
    expect(distribution.localTypes).toContain('流动贷款');
  });

  it('F-12 LIBOR：replaceLibor 保存当前值与历史，setLiborCurrent 可手动修改', () => {
    const store = createFinancingStore({ tabs, sourceType: 'empty', today: '2026-08-15' });
    expect(store.getLpr().libor.current).toEqual({
      date: '', on1m: '', on3m: '', on6m: '', on12m: ''
    });
    expect(store.getLpr().libor.history).toEqual([]);

    store.replaceLibor(
      { date: '2026-08-01', on1m: '5.18%', on3m: '5.35%', on6m: '5.48%', on12m: '5.52%' },
      [['2026-07-01', '5.10%', '5.28%', '5.40%', '5.46%', '手动上传历史利率']]
    );
    expect(store.getLpr().libor.current).toEqual({
      date: '2026-08-01', on1m: '5.18%', on3m: '5.35%', on6m: '5.48%', on12m: '5.52%'
    });
    expect(store.getLpr().libor.history).toHaveLength(1);

    // 手动修改当前值
    store.setLiborCurrent({ on3m: '5.30%' });
    expect(store.getLpr().libor.current.on3m).toBe('5.30%');

    // 历史行更新
    store.updateLiborHistory(0, ['2026-07-01', '5.11%', '5.29%', '5.41%', '5.47%', '手工修正']);
    expect(store.getLpr().libor.history[0][1]).toBe('5.11%');
    expect(store.getLpr().libor.history[0][5]).toBe('手工修正');
  });

  it('F-03 产品分类台账：本币/外币分组，外币无业务不显示', () => {
    const store = createFinancingStore({
      tabs: sevenSheetTabs(),
      model,
      sourceType: 'review-dataset',
      today: '2026-08-15'
    });

    const products = store.getFinancingProducts();
    // 测试模型贷款是人民币（流动贷款）
    expect(products.local.visible).toBe(true);
    expect(products.local.types.length).toBeGreaterThan(0);
    expect(products.local.types[0].type).toBe('流动贷款');
    expect(products.local.types[0].rows[0].unit).toBe('测试公司');
    // 外币无数据 → 不显示
    expect(products.foreign.visible).toBe(false);
    expect(products.foreign.types).toHaveLength(0);
  });

  it('F-03 产品分类台账：外币业务时显示外币分组（押汇/国际证）', () => {
    const foreignModel: FinancingDomainModel = {
      ledger: [
        { ...loan },
        {
          entity: '测试公司',
          bank: '汇丰银行',
          amount: 50,
          originalAmount: 50,
          rate: 6.2,
          ccy: 'USD',
          maturity: '2027-03-01',
          status: '正常',
          source: { financingType: '进口押汇' }
        }
      ],
      instruments: [{
        id: 'lc-1',
        date: '2027-04-01',
        type: '国际证',
        amount: 30,
        currency: 'USD',
        source: { instrumentType: '国际信用证' }
      }]
    };
    const store = createFinancingStore({
      tabs: sevenSheetTabs(),
      model: foreignModel,
      sourceType: 'review-dataset',
      today: '2026-08-15'
    });

    const products = store.getFinancingProducts();
    expect(products.local.visible).toBe(true);
    expect(products.foreign.visible).toBe(true);
    // 外币类型包含押汇与国际证
    const types = products.foreign.types.map(group => group.type);
    expect(types).toContain('押汇');
    expect(types).toContain('国际证');
    expect(products.foreign.types.reduce((sum, group) => sum + group.rows.length, 0)).toBe(2);
  });

  it('本月/下月到期贷款按下次还本日期统计（而非远期到期日）', () => {
    const modelWithNext: FinancingDomainModel = {
      ledger: [{
        ...loan,
        id: 'F-1',
        next: '2026-08-20',   // 下次还本：本月（today 2026-08-15）
        maturity: '2027-01-01', // 实际到期：远期
        amount: 100
      }]
    };
    const store = createFinancingStore({
      tabs: sevenSheetTabs(),
      model: modelWithNext,
      sourceType: 'review-dataset',
      today: '2026-08-15'
    });
    const cards = store.getFinanceCards();
    const loanDueMonth = cards.find(c => c.key === 'loanDueMonth');
    // 下次还本 2026-08-20 在本月 → 本月到期贷款 = 100
    expect(loanDueMonth?.value).toBe(100);
    expect(loanDueMonth?.detail.rows.length).toBeGreaterThan(0);
  });

  it('getBankBalanceDistribution 按银行聚合融资余额（含外币不折算）', () => {
    const store = createFinancingStore({
      tabs: sevenSheetTabs(),
      model: {
        ledger: [
          { ...loan, id: 'F-1', bank: '测试银行', amount: 100, ccy: 'CNY' },
          { ...loan, id: 'F-2', bank: '测试银行', amount: 50, ccy: 'USD' },
          { ...loan, id: 'F-3', bank: '另一银行', amount: 30, ccy: 'CNY' }
        ]
      },
      sourceType: 'review-dataset',
      today: '2026-08-15'
    });
    const dist = store.getBankBalanceDistribution();
    const testBank = dist.find(row => row.bank === '测试银行');
    // 测试银行 = 本币 100 + 外币 50（不折算直接计）
    expect(testBank?.balance).toBe(150);
    // 按余额降序
    expect(dist[0].bank).toBe('测试银行');
  });
});
