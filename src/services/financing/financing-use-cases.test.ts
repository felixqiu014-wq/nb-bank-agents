import { beforeEach, describe, expect, it } from 'vitest';
import fixture from '../../../tests/fixtures/financing/standard-dataset.json';
import { agentData } from '../../domain/agent-data';
import { buildFinancingLedgerTabs } from './financing-ledger-template';
import { createFinancingStore } from './financing-store';
import {
  addCredit,
  buildFinancingReportText,
  executeFinancingAction,
  executeFinancingIntent,
  parseFinancingIntent,
  replaceLpr,
  updateLoanBalance,
  updateLprRate
} from './financing-use-cases';

function createStore() {
  return createFinancingStore({
    model: agentData.buildFinancingModel(fixture),
    dataset: fixture,
    snapshotId: 'snapshot-use-case-test',
    sourceType: 'review-dataset',
    tabs: buildFinancingLedgerTabs(),
    today: '2026-08-01'
  });
}

describe('融资管理 Use Case 纵向切片', () => {
  beforeEach(() => localStorage.clear());

  it('自然语言结构化意图先解析，再经过同一个 Use Case 执行', () => {
    const store = createStore();
    const balanceIntent = parseFinancingIntent('请把首笔贷款余额修改为 500 万元');
    const lprIntent = parseFinancingIntent('请更新 1 年期 LPR 为 3.25%');
    const creditIntent = parseFinancingIntent('新增授信额度 2000 万元');

    expect(balanceIntent).toEqual({ type: 'update-loan-balance', amountWan: 500 });
    expect(lprIntent).toEqual({ type: 'update-lpr-rate', term: 'y1', rate: 3.25 });
    expect(creditIntent).toEqual({ type: 'add-credit', amountWan: 2000 });
    expect(balanceIntent && executeFinancingIntent(store, balanceIntent).ok).toBe(true);
    expect(store.getLedger('loans', 'all').rows[0].balance).toBe(500);
  });

  it('普通业务问答不被本地意图误拦截，交给 FastGPT', () => {
    expect(parseFinancingIntent('未来三个月有哪些融资即将到期？')).toBeNull();
  });

  it('修改贷款余额会经过 Store 保存 revision，并立即更新 KPI', () => {
    const store = createStore();
    const row = store.getLedger('loans', 'all').rows[0];
    const before = store.getKpis().totalOutstanding;

    const result = updateLoanBalance(store, String(row.__id), '888.50万元');

    expect(result).toMatchObject({ action: 'update-loan-balance', ok: true, changed: true });
    expect(store.getLedger('loans', 'all').rows[0].balance).toBe(888.5);
    expect(store.getKpis().totalOutstanding).not.toBe(before);
    expect(localStorage.getItem('bon_financing_revision_v3')).toContain('snapshot-use-case-test');
  });

  it('无效余额不会写入 Store，AI 或页面必须得到明确错误', () => {
    const store = createStore();
    const row = store.getLedger('loans', 'all').rows[0];
    const before = store.getLedger('loans', 'all').rows[0].balance;

    const result = executeFinancingAction(store, {
      type: 'update-loan-balance',
      rowId: String(row.__id),
      amountWan: '不是金额'
    });

    expect(result).toMatchObject({ ok: false, changed: false });
    expect(result.message).toContain('有效金额');
    expect(store.getLedger('loans', 'all').rows[0].balance).toBe(before);
  });

  it('LPR 更新和新增授信都通过同一 Use Case 写回业务状态', () => {
    const store = createStore();
    const lprResult = updateLprRate(store, 'y1', '3.25%');
    const replaceResult = replaceLpr(store, '2026-09-01', '3.15', '3.60');
    const creditResult = addCredit(store, '2000万元', '新增测试银行', '测试集团');

    expect(lprResult.ok).toBe(true);
    expect(replaceResult.ok).toBe(true);
    expect(store.getLpr().current).toEqual({ date: '2026-09-01', y1: '3.15%', y5: '3.60%' });
    expect(creditResult).toMatchObject({ action: 'add-credit', ok: true, changed: true });
    expect(store.getCreditSummary().rows.at(-1)).toMatchObject({
      creditBank: '新增测试银行',
      creditEntity: '测试集团',
      creditLimit: 2000
    });
  });

  it('报告 Use Case 使用当前 Store 数据，不生成固定演示基线', () => {
    const store = createStore();
    const firstLoanId = String(store.getLedger('loans', 'all').rows[0].__id);
    updateLoanBalance(store, firstLoanId, 321);
    // 首笔余额 9,000 → 321，总余额随之变化（原 22,350 - 9,000 + 321 = 13,671）
    const changed = store.getKpis().totalOutstanding;
    expect(changed).toBe(13671);

    const report = buildFinancingReportText(store, new Date('2026-08-10T00:00:00Z'));

    expect(report).toContain('当前存量融资');
    expect(report).toContain('13,671');
    expect(report).toContain('上传审阅数据');
    expect(report).not.toContain('demo-baseline');
  });

  it('fixture 授信分布按借款主体聚合为多个主体，不含「集团总部」兜底', () => {
    const store = createStore();
    const distribution = store.getCreditDistribution();
    const entities = distribution.map(item => item.entity);
    // 三条授信分属不同借款主体（与融资台账主体一致），不再全部归入「集团总部」
    expect(new Set(entities).size).toBe(3);
    expect(entities).not.toContain('集团总部');
    expect(entities).toEqual(expect.arrayContaining(['华东水务集团', '水务一公司', '智慧水务公司']));
    // 按主体聚合不改变总额：20,000 + 15,000 + 8,000
    expect(distribution.reduce((sum, item) => sum + item.amount, 0)).toBe(43000);
  });

  it('授信主体缺失时授信分布回退机构名（creditBank）而非「集团总部」', () => {
    // 克隆 fixture 并删除首条授信记录的主体，模拟主体缺失场景
    const variant = structuredClone(fixture) as {
      tables: Array<{ tableId: string; records: Array<Record<string, unknown>> }>;
    };
    const creditTable = variant.tables.find(table => table.tableId === 'creditFacility');
    expect(creditTable).toBeTruthy();
    Reflect.deleteProperty(creditTable!.records[0], 'finEntity');
    const store = createFinancingStore({
      model: agentData.buildFinancingModel(variant),
      dataset: variant,
      snapshotId: 'snapshot-credit-no-entity',
      sourceType: 'review-dataset',
      tabs: buildFinancingLedgerTabs(),
      today: '2026-08-01'
    });
    const distribution = store.getCreditDistribution();
    const byEntity = new Map(distribution.map(item => [item.entity, item.amount]));
    // 缺失主体的中行授信回退为机构名「中国银行宁波分行」，其余仍按主体聚合
    expect(byEntity.get('中国银行宁波分行')).toBe(20000);
    expect(byEntity.get('华东水务集团')).toBeUndefined();
    expect([...byEntity.keys()]).not.toContain('集团总部');
    // 总额保持不变
    expect(distribution.reduce((sum, item) => sum + item.amount, 0)).toBe(43000);
  });
});
