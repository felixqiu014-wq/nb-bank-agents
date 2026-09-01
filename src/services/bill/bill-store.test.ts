// 票据管理 Store：统计、预警、状态流转、手动录入、上传确认回流的领域测试。

import { describe, expect, it } from 'vitest';
import { billLedgerFields, classifyBillType, createBillStore, effectiveStatus } from './bill-store';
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

describe('billLedgerFields（台账 23 字段，对齐 PRD docx 表格 4）', () => {
  const FIELDS = [
    '持票主体', '票据号码', '票面金额(元)', '出票日期', '到期日期', '票据期限(天)',
    '出票人全称', '出票人账号', '出票人开户银行', '收款人全称', '收款人账号', '承兑人',
    '收票日期', '关联业务单号', '票据状态', '处理方式', '背书人', '被背书人',
    '贴现日期', '贴现银行', '托收日期', '兑付日期', '备注'
  ];

  it('3 类票据共用同一 23 字段定义，顺序与 docx 表格 4 一致', () => {
    const record = sampleRecord();
    const fields = billLedgerFields(record, TODAY);
    expect(fields.map(field => field.label)).toEqual(FIELDS);
  });

  it('票据期限为系统计算字段（到期日 − 出票日）', () => {
    const record = sampleRecord({ issueDate: '2026-03-03', dueDate: '2026-09-03' });
    const fields = billLedgerFields(record, TODAY);
    const term = fields.find(field => field.label === '票据期限(天)')!;
    expect(term.value).toBe('184');
  });

  it('票据状态按有效状态展示（到期未兑付 → 逾期），缺失字段展示为空字符串', () => {
    const overdue = sampleRecord({ dueDate: '2026-08-10' });
    const fields = billLedgerFields(overdue, TODAY);
    expect(fields.find(field => field.label === '票据状态')!.value).toBe('逾期');
    const minimal = billLedgerFields({ ...sampleRecord(), remark: undefined }, TODAY);
    expect(minimal.find(field => field.label === '备注')!.value).toBe('');
  });

  it('导出与展示共用同一字段定义（3 Tab 独立导出的列头一致）', () => {
    const fields = billLedgerFields(sampleRecord(), TODAY);
    const headers = fields.map(field => field.label);
    const rows = fields.map(field => field.value);
    expect(headers.length).toBe(23);
    expect(rows.length).toBe(23);
  });
});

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

  it('承兑人决定归类：银行→银承 / 财务→财司票 / 企业→商承 / 空→银承（T9 3-1）', () => {
    expect(classifyBillType('中国工商银行桐乡支行')).toBe('bank');
    expect(classifyBillType('美的集团财务有限公司')).toBe('finance');
    expect(classifyBillType('广东海信冰箱营销股份有限公司')).toBe('commercial');
    expect(classifyBillType('')).toBe('bank');
    expect(classifyBillType(undefined)).toBe('bank');
  });

  it('导入数据按承兑人归类兜底：银行→银承 8 张，财务→财司票 4 张，企业→商承 6 张（T9 3-1）', () => {
    const records = parseBillRecords(fixture);
    expect(records.filter(record => record.billType === 'bank').length).toBe(8);
    expect(records.filter(record => record.billType === 'commercial').length).toBe(6);
    expect(records.filter(record => record.billType === 'finance').length).toBe(4);
  });

  it('「本月待兑付金额」卡明细为独立 pending 口径：本月到期且未兑付/未背书/未贴现（T9 3-2）', () => {
    const store = createBillStore({ records: parseBillRecords(fixture), today: TODAY });
    const pending = store.detailRows('monthPendingAmount');
    expect(pending.length).toBe(5); // #2/#6/#8/#12/#13，不含已兑付 #3/#18 与已背书/已贴现
    expect(pending.every(record => record.dueDate.startsWith('2026-08'))).toBe(true);
    expect(pending.every(record => !['paid', 'endorsed', 'discounted'].includes(record.status))).toBe(true);
    // 与「本月到期张数」卡口径区分开
    expect(store.detailRows('monthDueCount').length).toBe(7);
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
