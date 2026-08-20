// 票据管理 Store：统计、预警、状态流转、手动录入、上传确认回流的领域测试。

import { describe, expect, it } from 'vitest';
import { createBillStore, effectiveStatus } from './bill-store';
import { parseBillRecords } from './bill-session';
import type { BillRecord } from '../../types/bill';
import fixture from '../../../tests/fixtures/bill/standard-dataset.json';

const TODAY = '2026-08-17';

function sampleRecord(overrides: Partial<BillRecord> = {}): BillRecord {
  return {
    __id: 'bill-t1',
    holder: '集团本级',
    billType: 'bank',
    billNo: '51023354075072026030300005218',
    amount: 500000,
    issueDate: '2026-03-03',
    dueDate: '2026-09-03',
    drawerName: '桐昆集团股份有限公司',
    payeeName: '嘉兴石化有限公司',
    acceptorName: '中国工商银行股份有限公司桐乡支行',
    receiveDate: '2026-03-05',
    status: 'holding',
    flowLog: [{ at: '2026-03-05', action: '收票登记', by: '吴跃' }],
    ...overrides
  };
}

describe('createBillStore', () => {
  it('从 fixture 解析记录并计算统计卡（PRD 卡片口径：持有 = 状态 ≠ 已兑付）', () => {
    const records = parseBillRecords(fixture);
    expect(records.length).toBe(18);
    const store = createBillStore({ records, today: TODAY });
    const stats = store.getStats();
    // 18 张中已兑付 3 张（#3/#11/#18）→ 持有 15
    expect(stats.holdingCount).toBe(15);
    // 本月（2026-08）到期：8-20、8-15(已兑付)、8-05(逾期)、8-28(托收)、8-25、8-10(逾期)、8-15(已兑付) → 7 张
    expect(stats.monthDueCount).toBe(7);
    // 逾期：#6、#12 → 2 张
    expect(stats.overdueCount).toBe(2);
    // 待兑付：本月到期且未兑付/未背书/未贴现 → 8-20(holding)、8-05(overdue)、8-28(collected)、8-25(holding) → 4 张
    expect(stats.monthPendingAmount).toBeGreaterThan(0);
  });

  it('按到期日排序归类三类台账，且主体筛选全局联动', () => {
    const records = parseBillRecords(fixture);
    const store = createBillStore({ records, today: TODAY });
    const banks = store.byType('bank');
    expect(banks.length).toBe(8);
    expect(banks.every((record, index, list) => index === 0 || list[index - 1].dueDate <= record.dueDate)).toBe(true);

    store.setEntityFilter(['A子公司']);
    const filtered = store.filteredRecords();
    expect(filtered.length).toBeGreaterThan(0);
    expect(filtered.every(record => record.holder === 'A子公司')).toBe(true);
    expect(store.getStats().holdingCount).toBe(filtered.filter(record => record.status !== 'paid').length);
  });

  it('预警：逾期 / 30 天内临近 / 下月到期分级', () => {
    const store = createBillStore({ records: parseBillRecords(fixture), today: TODAY });
    const warnings = store.getWarnings();
    const overdue = warnings.filter(item => item.level === 'overdue');
    const soon = warnings.filter(item => item.level === 'due-soon');
    const nextMonth = warnings.filter(item => item.level === 'due-next-month');
    expect(overdue.length).toBe(2);
    // 到期日已过且状态为持有的票按有效状态判逾期（#6 8-05 已过、#12 8-10 已过）
    expect(soon.length).toBeGreaterThan(0);
    expect(nextMonth.length).toBeGreaterThan(0);
    // 逾期在前
    expect(warnings[0].level).toBe('overdue');
  });

  it('状态机流转：持有→已背书/已贴现/已托收，已托收→已兑付，终态不可逆；流转写日志并退出预警', () => {
    const store = createBillStore({ records: [sampleRecord()], today: TODAY });
    expect(store.changeStatus('bill-t1', 'paid').ok).toBe(false); // 持有不允许直接兑付
    expect(store.changeStatus('bill-t1', 'discounted', { discountDate: '2026-08-01', discountBank: '宁波银行' }).ok).toBe(true);
    const record = store.getRecord('bill-t1')!;
    expect(record.status).toBe('discounted');
    expect(record.discountDate).toBe('2026-08-01');
    expect(record.flowLog.at(-1)?.action).toContain('状态更新为');
    // 已贴现后不再出现在预警中
    expect(store.getWarnings().length).toBe(0);
    // 终态不可再流转
    expect(store.changeStatus('bill-t1', 'holding').ok).toBe(false);
  });

  it('逾期状态：到期已过但状态仍为持有的票，前端按有效状态判逾期', () => {
    const record = sampleRecord({ dueDate: '2026-08-10' });
    expect(effectiveStatus(record, TODAY)).toBe('overdue');
    expect(effectiveStatus({ ...record, status: 'paid' }, TODAY)).toBe('paid');
  });

  it('手动录入新增记录：初始状态持有、自动 __id 与流转日志', () => {
    const store = createBillStore({ today: TODAY });
    const added = store.addRecord({
      holder: '集团本级',
      billType: 'commercial',
      billNo: '69000000000002026080100000001',
      amount: 100000,
      issueDate: '2026-08-01',
      dueDate: '2027-02-01',
      drawerName: '测试出票人',
      payeeName: '测试收款人',
      acceptorName: '测试承兑人',
      receiveDate: TODAY,
      status: 'holding',
      handleMethod: '持有待到期'
    });
    expect(added.status).toBe('holding');
    expect(added.flowLog.length).toBe(1);
    expect(store.getStats().holdingCount).toBe(1);
  });

  it('上传确认后 refresh 原地回流，重置筛选并触发订阅', () => {
    const store = createBillStore({ records: parseBillRecords(fixture), today: TODAY });
    store.setEntityFilter(['A子公司']);
    const events: string[] = [];
    const unsubscribe = store.subscribe((_state, event) => events.push(event.type));
    store.refresh({ records: [], sourceType: 'empty' });
    expect(events).toContain('refresh');
    expect(store.getState().source.type).toBe('empty');
    expect(store.getState().entityFilter).toEqual([]);
    expect(store.getState().records.length).toBe(0);
    unsubscribe();
  });
});
