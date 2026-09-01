// 票据管理应用层：把确认数据装配成页面可消费的会话输入（对齐融资 session 的定位）。

import { loadReviewDataset } from '../storage/review-dataset-store';
import { classifyBillType } from './bill-store';
import type { BillRecord } from '../../types/bill';

export type BillDataSource = 'uploaded' | 'empty';

export interface BillSessionInputs {
  snapshotId: string;
  records: BillRecord[];
  source: BillDataSource;
  /** 演示基准日：fixture 带 baselineDate 时以它为「今天」，保证预警/逾期口径稳定。 */
  today: string;
}

const VALID_STATUS = new Set(['holding', 'endorsed', 'discounted', 'collected', 'paid', 'overdue']);

/** 从 review-dataset 确认快照中提取票据台账记录；结构不符时按空数据处理。 */
export function parseBillRecords(dataset: unknown): BillRecord[] {
  if (!dataset || typeof dataset !== 'object') return [];
  const tables = (dataset as Record<string, unknown>).tables;
  if (!Array.isArray(tables)) return [];
  const ledger = tables.find((table: unknown) => {
    const item = table as Record<string, unknown>;
    return item?.tableId === 'billLedger' || item?.businessTableId === 'billLedger';
  }) as Record<string, unknown> | undefined;
  const rows = Array.isArray(ledger?.records) ? ledger.records : [];
  return rows
    .filter((row): row is Record<string, unknown> => Boolean(row) && typeof row === 'object')
    .map((row, index) => {
      const status = String(row.status || 'holding');
      return {
        ...row,
        __id: String(row.__id || `bill-${index + 1}`),
        holder: String(row.holder || '未识别主体'),
        // 承兑人决定归类：导入数据同样按承兑人关键词判定 3 类（客户核心诉求），不再信任手工 billType 列
        billType: classifyBillType(String(row.acceptorName || '')),
        billNo: String(row.billNo || ''),
        amount: Number(row.amount) || 0,
        issueDate: String(row.issueDate || ''),
        dueDate: String(row.dueDate || ''),
        drawerName: String(row.drawerName || ''),
        payeeName: String(row.payeeName || ''),
        acceptorName: String(row.acceptorName || ''),
        receiveDate: String(row.receiveDate || ''),
        status: (VALID_STATUS.has(status) ? status : 'holding') as BillRecord['status'],
        flowLog: Array.isArray(row.flowLog) ? (row.flowLog as BillRecord['flowLog']) : []
      } as BillRecord;
    });
}

export function loadBillSession(): BillSessionInputs {
  const dataset = loadReviewDataset('bill') as (Record<string, unknown> & { baselineDate?: string }) | null;
  const records = parseBillRecords(dataset);
  return {
    snapshotId: String(dataset?.confirmedAt || ''),
    records,
    source: records.length ? 'uploaded' : 'empty',
    today: String(dataset?.baselineDate || '') || new Date().toISOString().slice(0, 10)
  };
}
