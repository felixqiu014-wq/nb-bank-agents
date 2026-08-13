// 融资管理页面的列定义。业务数据只能来自上传审阅确认结果，测试数据放在测试目录。

import { financingTemplate } from '../domain/financing-template';

export interface LedgerColumn {
  key: string;
  label: string;
  type: 'num' | 'date' | 'text';
  editable?: boolean;
  [key: string]: unknown;
}

export interface LedgerTab {
  label: string;
  fileName: string;
  columns: LedgerColumn[];
  rows: Record<string, unknown>[];
}

export const TEMPLATE_TAB_IDS = {
  loans: 'financingLedger',
  bonds: 'bondLedger',
  others: 'instrumentLedger',
  credit: 'creditFacility',
  repayment: 'repaymentSchedule'
} as const;

function templateColumns(tableId: string): LedgerColumn[] {
  return financingTemplate.getDisplayFields(tableId).map(field => ({
    key: field.uiKey || field.key,
    label: field.label,
    type: ['number', 'amount', 'percentage', 'currency'].includes(field.type)
      ? 'num'
      : field.type === 'date'
        ? 'date'
        : 'text',
    editable: field.uiKey !== 'seq' && field.key !== 'serialNo'
  }));
}

/** 创建一行待补录授信，只用于用户明确点击“新增”，不携带预置业务数据。 */
export function createCreditRow(index: number, creditLimit: string | number = 0): Record<string, string | number> {
  return {
    creditMode: '集团授信',
    creditEntity: '待补录',
    creditBank: '待补录',
    creditStart: '',
    creditEnd: '',
    creditLimit,
    ccy: 'CNY',
    creditContract: `待补录授信-${String(index).padStart(2, '0')}`,
    guarantee: '待补录'
  };
}

/** 空列配置只负责描述上传数据如何展示，不携带任何业务基线。 */
export const LEDGER_TABS: Record<string, LedgerTab> = {
  loans: { label: '贷款明细', fileName: '贷款明细', columns: [], rows: [] },
  bonds: { label: '债券明细', fileName: '债券明细', columns: [], rows: [] },
  others: { label: '其他明细', fileName: '其他明细', columns: [], rows: [] },
  credit: { label: '综合授信额度', fileName: '综合授信额度', columns: [], rows: [] },
  repayment: { label: '还款计划明细', fileName: '还款计划明细', columns: [], rows: [] }
};

Object.entries(TEMPLATE_TAB_IDS).forEach(([ledger, tableId]) => {
  LEDGER_TABS[ledger].columns = templateColumns(tableId);
});

