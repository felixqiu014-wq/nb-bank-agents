import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { nextTick } from 'vue';
import { mount } from '@vue/test-utils';
import FinancingCreditPanel from './FinancingCreditPanel.vue';
import FinancingLprPanel from './FinancingLprPanel.vue';
import { createFinancingStore } from '../../services/financing/financing-store';
import { buildFinancingLedgerTabs } from '../../services/financing/financing-ledger-template';

describe('融资拆分组件', () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => localStorage.clear());

  function createStore() {
    return createFinancingStore({
      tabs: buildFinancingLedgerTabs(),
      sourceType: 'empty',
      lpr: {
        current: { date: '2026-01-01', y1: '3.35%', y5: '3.85%' },
        history: [['2025-12-20', '3.40%', '3.90%', '测试报价']]
      }
    });
  }

  it('授信面板可以打开维护弹窗并通过统一 Store Use Case 新增授信', async () => {
    const store = createStore();
    const wrapper = mount(FinancingCreditPanel, {
      props: { store, toast: vi.fn() }
    });
    const maintenanceButton = wrapper.findAll('button').find(button => button.text() === '维护明细');
    await maintenanceButton?.trigger('click');
    expect(wrapper.text()).toContain('综合授信明细');

    const addButton = wrapper.findAll('button').find(button => button.text().includes('新增银行'));
    await addButton?.trigger('click');
    expect(store.getLedger('credit', 'all').rows).toHaveLength(1);
    expect(wrapper.find('tbody tr').exists()).toBe(true);
    wrapper.unmount();
  });

  it('LPR 面板保留历史编辑和更新弹窗的交互边界', async () => {
    const store = createStore();
    const wrapper = mount(FinancingLprPanel, {
      props: { store, toast: vi.fn() }
    });
    expect(wrapper.text()).toContain('3.35%');

    const historyButton = wrapper.findAll('button').find(button => button.text() === '查看历史');
    await historyButton?.trigger('click');
    expect(wrapper.text()).toContain('测试报价');
    const closeHistory = wrapper.findAll('button').find(button => button.text() === '关闭');
    await closeHistory?.trigger('click');

    const updateButton = wrapper.findAll('button').find(button => button.text() === '更新');
    await updateButton?.trigger('click');
    await wrapper.get('.ui-date-trigger').trigger('click');
    const dateDay = document.querySelector<HTMLButtonElement>('.ui-date-day[aria-label="2026-02-01"]');
    expect(dateDay).toBeTruthy();
    dateDay?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    await nextTick();
    const rateInputs = wrapper.findAll('input[type="number"]');
    await rateInputs[0].setValue('3.20');
    await rateInputs[1].setValue('3.70');
    const saveButton = wrapper.findAll('button').find(button => button.text() === '保存更新');
    await saveButton?.trigger('click');
    expect(store.getLpr().current).toMatchObject({ date: '2026-02-01', y1: '3.20%', y5: '3.70%' });
    wrapper.unmount();
  });
});
