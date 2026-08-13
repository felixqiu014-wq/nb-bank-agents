import { beforeEach, describe, expect, it } from 'vitest';
import fixture from '../../../tests/fixtures/financing/standard-dataset.json';
import { agentData } from '../../domain/agent-data';
import { LEDGER_TABS } from '../../views/financing-data';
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
    tabs: LEDGER_TABS,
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
    expect(localStorage.getItem('bon_financing_revision_v1')).toContain('snapshot-use-case-test');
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
    updateLoanBalance(store, String(store.getLedger('loans', 'all').rows[0].__id), 321);

    const report = buildFinancingReportText(store, new Date('2026-08-10T00:00:00Z'));

    expect(report).toContain('当前存量融资');
    expect(report).toContain('321');
    expect(report).toContain('上传审阅数据');
    expect(report).not.toContain('demo-baseline');
  });
});
