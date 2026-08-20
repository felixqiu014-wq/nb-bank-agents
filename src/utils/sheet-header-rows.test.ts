import { describe, it, expect } from 'vitest';
import { stripSheetHeaderRows } from './sheet-header-rows';

describe('stripSheetHeaderRows', () => {
  const bankBalanceMappings = [
    { key: 'balanceDate', type: 'date', label: '余额日期', sourceHeader: '会计期间' },
    { key: 'accountNo', type: 'string', label: '账号', sourceHeader: '科目编码' },
    { key: 'accountName', type: 'string', label: '账户名称', sourceHeader: '科目名称' },
    { key: 'bookBalance', type: 'amount', label: '账面余额', sourceHeader: '期末余额' },
    { key: 'restrictedFund', type: 'amount', label: '受限资金', sourceHeader: '现金流用途标记' }
  ];

  const bankBalanceRows = [
    ['科目余额表', '科目余额表', '科目余额表', '科目余额表', '科目余额表'],
    ['会计期间', '科目编码', '科目名称', '期末余额', '现金流用途标记'],
    ['2026-07-31', '1002', '银行存款', '2800000', '当前银行余额'],
    ['2026-07-31', '1012', '其他货币资金', '500000', '受限资金'],
    ['2026-07-31', '1122', '应收账款', '9700000', '销售勾稽'],
    ['2026-07-31', '2202', '应付账款', '4200000', '宏观勾稽'],
  ];

  it('剔除标题行和表头行，保留真实数据行', () => {
    const result = stripSheetHeaderRows(bankBalanceRows, bankBalanceMappings);
    expect(result.rows).toHaveLength(4);
    expect(result.removedRowIndexes).toEqual([0, 1]);
    expect(result.rows[0][3]).toBe('2800000');
  });

  it('数据值等于字段 label（如受限资金）时不得被误判为表头', () => {
    const rows = [
      ['科目余额表', '科目余额表', '科目余额表', '科目余额表', '科目余额表'],
      ['会计期间', '科目编码', '科目名称', '期末余额', '现金流用途标记'],
      ['2026-07-31', '1002', '银行存款', '0', '受限资金'],
      ['2026-07-31', '1012', '其他货币资金', '0', '受限资金'],
    ];
    const result = stripSheetHeaderRows(rows, bankBalanceMappings);
    expect(result.rows).toHaveLength(2);
    expect(result.removedRowIndexes).toEqual([0, 1]);
  });

  it('数值列全为文本才判定表头，且只扫前三行', () => {
    const rows = [
      ['会计期间', '科目编码', '科目名称', '期末余额', '现金流用途标记'],
      ['2026-07-31', '1002', '银行存款', '2800000', '受限资金'],
      ['2026-07-31', '1012', '其他货币资金', '500000', '受限资金'],
    ];
    const result = stripSheetHeaderRows(rows, bankBalanceMappings);
    expect(result.removedRowIndexes).toEqual([0]);
    expect(result.rows).toHaveLength(2);
  });

  it('纯文本表：多列命中字段 label 且并列标题才判定表头', () => {
    const textMappings = [
      { key: 'entityName', type: 'string', label: '主体', sourceHeader: '公司名称' },
      { key: 'creditBank', type: 'string', label: '授信银行', sourceHeader: '授信银行' },
      { key: 'creditLimit', type: 'amount', label: '授信额度', sourceHeader: '授信总额度' },
    ];
    const rows = [
      ['授信银行', '授信总额度', '授信额度', '公司名称'],
      ['招商银行', '500万', '320万', '上海澄明'],
    ];
    const result = stripSheetHeaderRows(rows, textMappings);
    expect(result.removedRowIndexes).toEqual([0]);
    expect(result.rows).toHaveLength(1);
  });
});
