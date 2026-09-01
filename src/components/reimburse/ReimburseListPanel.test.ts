// ReimburseListPanel 卡片测试：点击整张清单卡片 → 打开右侧证据抽屉并同步选中单据。
// 数据装配：fixture 标准数据集（invoices/payment 已带 imageUrl）。

import { describe, expect, it } from 'vitest';
import { mount } from '@vue/test-utils';
import fixture from '../../../tests/fixtures/reimburse/standard-dataset.json';
import { createReimburseStore } from '../../services/reimburse/reimburse-store';
import { parseReimburseClaims, parseReimburseHistory } from '../../services/reimburse/reimburse-session';
import ReimburseListPanel from './ReimburseListPanel.vue';

describe('ReimburseListPanel 卡片交互', () => {
  it('点击整张卡片发出 select 和 view-payment', async () => {
    const store = createReimburseStore({
      claims: parseReimburseClaims(fixture),
      history: parseReimburseHistory(fixture)
    });
    const claims = store.getState().claims;
    expect(claims[0].payment.imageUrl).toBeTruthy();
    expect(claims[0].invoices[0].imageUrl).toBeTruthy();

    const wrapper = mount(ReimburseListPanel, {
      props: { store, selectedId: '' }
    });

    const card = wrapper.find('.reimb-claim-card');
    expect(card.exists()).toBe(true);
    expect(card.text()).toContain('支付记录');
    expect(card.text()).toContain(claims[0].payment.no);

    await card.trigger('click');
    expect(wrapper.emitted('view-payment')).toEqual([[claims[0].__id]]);
    expect(wrapper.emitted('select')).toEqual([[claims[0].__id]]);

    wrapper.unmount();
  });

  it('无 imageUrl 的支付记录仍渲染可点击条目（有支付数据即可，无图由宿主兜底）', async () => {
    const store = createReimburseStore({
      claims: [{
        __id: 'c-no-image',
        claimId: 'BX-TEST-0001',
        person: '张三',
        dept: '财务部',
        item: '测试报销',
        amount: 100,
        category: 'travel',
        invoices: [{ no: 'INV-1', date: '2026-01-01', seller: '某公司', total: 100 }],
        payment: { no: 'PAY-1', date: '2026-01-02', payee: '张三', amount: 100 }
      }],
      history: []
    });

    const wrapper = mount(ReimburseListPanel, {
      props: { store, selectedId: '' }
    });
    // 整张卡片仍可点击；无 imageUrl 时由宿主兜底提示。
    expect(wrapper.find('.reimb-claim-card').exists()).toBe(true);
    await wrapper.find('.reimb-claim-card').trigger('click');
    expect(wrapper.emitted('view-payment')).toEqual([['c-no-image']]);
    expect(wrapper.emitted('select')).toEqual([['c-no-image']]);

    wrapper.unmount();
  });
});
