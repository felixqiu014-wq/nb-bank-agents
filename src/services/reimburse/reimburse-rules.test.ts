// 付款审核规则引擎：三单匹配、连号拆票、费用标准、材料异常与结论卡的领域测试。
// fixture 为 tests/fixtures/reimburse/standard-dataset.json（BX-2026-1001 系列 6 单）。

import { describe, expect, it } from 'vitest';
import { isConsecutiveInvoice, matchThreeDocuments, runReimburseRules } from './reimburse-rules';
import { parseReimburseClaims } from './reimburse-session';
import type { ReimburseClaim } from './reimburse-types';
import fixture from '../../../tests/fixtures/reimburse/standard-dataset.json';

function claimBy(claimId: string): ReimburseClaim {
  const claim = parseReimburseClaims(fixture).find(item => item.claimId === claimId);
  if (!claim) throw new Error(`fixture 缺少报销单：${claimId}`);
  return claim;
}

describe('isConsecutiveInvoice（连号拆票判定）', () => {
  it('末尾号码相差 1 视为连号', () => {
    expect(isConsecutiveInvoice('33008871', '33008872')).toBe(true);
    expect(isConsecutiveInvoice('33008872', '33008871')).toBe(true);
  });
  it('号码差异大于 1 或位数不同不算连号', () => {
    expect(isConsecutiveInvoice('33008871', '33008875')).toBe(false);
    expect(isConsecutiveInvoice('33008871', '3308872')).toBe(false);
    expect(isConsecutiveInvoice('ABC001', 'ABC002')).toBe(true);
    expect(isConsecutiveInvoice('ABC001', 'ABC005')).toBe(false);
  });
});

describe('matchThreeDocuments（三单一致性）', () => {
  it('发票合计 = 支付金额 = 报销金额 时金额一致', () => {
    const match = matchThreeDocuments(claimBy('BX-2026-1001'));
    expect(match.invoiceTotal).toBe(48);
    expect(match.amountOk).toBe(true);
    expect(match.payBeforeInvoice).toBe(false);
  });
  it('发票合计与支付金额不符时判金额不一致', () => {
    const claim = claimBy('BX-2026-1001');
    const match = matchThreeDocuments({ ...claim, payment: { ...claim.payment, amount: 40 } });
    expect(match.invoiceTotal).toBe(48);
    expect(match.amountOk).toBe(false);
  });
  it('支付日期早于发票开具日期时标记时间线存疑', () => {
    const claim = claimBy('BX-2026-1001');
    const match = matchThreeDocuments({ ...claim, payment: { ...claim.payment, date: '2026-07-31' } });
    expect(match.amountOk).toBe(true);
    expect(match.payBeforeInvoice).toBe(true);
  });
});

describe('runReimburseRules（结论卡）', () => {
  it('合理放行：全规则 pass → pass', () => {
    const result = runReimburseRules(claimBy('BX-2026-1001'));
    expect(result.status).toBe('pass');
    expect(result.action.type).toBe('approve');
    expect(result.checks.filter(item => item.level !== 'pass')).toHaveLength(0);
    expect(result.opinion).toContain('复核通过');
  });

  it('违规打回：培训宴请菜单含名贵菜品（东星斑）→ 材料异常 fail', () => {
    const result = runReimburseRules(claimBy('BX-2026-1005'));
    expect(result.status).toBe('reject');
    const material = result.checks.find(item => item.ref.includes('R-10'));
    expect(material?.level).toBe('fail');
    expect(material?.text).toContain('东星斑');
  });

  it('违规打回：出差地与发票所在地不一致 + 审批链未终结 → reject', () => {
    const result = runReimburseRules(claimBy('BX-2026-1006'));
    expect(result.status).toBe('reject');
    const dateTrip = result.checks.find(item => item.ref.includes('R-08'));
    expect(dateTrip?.level).toBe('fail');
    expect(dateTrip?.text).toContain('北京');
    const approval = result.checks.find(item => item.ref.includes('R-09'));
    expect(approval?.level).toBe('fail');
  });

  it('存疑提示：招待费人均超标时给出核减建议', () => {
    // 1004（727 元 / 6 人）人均在标准内；构造人均超标的同类单验证 warn 与核减建议。
    const base = claimBy('BX-2026-1004');
    const claim: ReimburseClaim = {
      ...base,
      amount: 4600,
      singleCap: undefined,
      payment: { ...base.payment, amount: 4600 },
      invoices: [{ ...base.invoices[0], total: 4600 }]
    };
    const result = runReimburseRules(claim);
    expect(result.status).toBe('warn');
    expect(result.action.type).toBe('adjust');
    expect(result.action.text).toContain('核减 2,800.00 元');
  });

  it('重复报销检测依赖历史库：命中历史发票号码 → fail，无历史库 → pass', () => {
    const claim = claimBy('BX-2026-1001');
    const withHistory = runReimburseRules(claim, [{ claimId: 'BX-2026-0518', invoiceNo: '110012345678', amount: 48 }]);
    const repeat = withHistory.checks.find(item => item.ref.includes('R-05'));
    expect(repeat?.level).toBe('fail');
    expect(repeat?.text).toContain('BX-2026-0518');
    expect(withHistory.status).toBe('reject');

    const withoutHistory = runReimburseRules(claim, []);
    expect(withoutHistory.checks.find(item => item.ref.includes('R-05'))?.level).toBe('pass');
    expect(withoutHistory.status).toBe('pass');
  });
});
