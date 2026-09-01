// FinancingLedgerPanel 顶部栏受控回归：台账分类 / 字段视图 / 产品币种由父级 ScopeRails 驱动。
import { nextTick } from 'vue';
import { describe, expect, it, vi } from 'vitest';
import { mount } from '@vue/test-utils';
import FinancingLedgerPanel from './FinancingLedgerPanel.vue';
import FinancingProductLedgerPanel from './FinancingProductLedgerPanel.vue';
import { createFinancingStore } from '../../services/financing/financing-store';
import { buildFinancingLedgerTabs } from '../../services/financing/financing-ledger-template';

function createStore() {
  return createFinancingStore({
    tabs: buildFinancingLedgerTabs(),
    sourceType: 'empty',
    lpr: {
      current: { date: '2026-01-01', y1: '3.35%', y5: '3.85%' },
      history: []
    }
  });
}

describe('FinancingLedgerPanel 顶部栏受控状态', () => {
  it('父级切换 activeLedger 后渲染对应台账', async () => {
    const wrapper = mount(FinancingLedgerPanel, { props: { store: createStore(), toast: vi.fn(), activeLedger: 'loans' } });
    await nextTick();
    expect(wrapper.find('.ledger-table').exists()).toBe(true);

    await wrapper.setProps({ activeLedger: 'bills' });
    await nextTick();
    expect(wrapper.findAll('.ledger-table thead th').length).toBe(12);

    await wrapper.setProps({ activeLedger: 'products' });
    await nextTick();
    expect(wrapper.find('.product-ledger').exists()).toBe(true);
    expect(wrapper.find('.ledger-table').exists()).toBe(false);
    wrapper.unmount();
  });

  it('父级切换 ledgerViewMode 后更新字段列集', async () => {
    const wrapper = mount(FinancingLedgerPanel, { props: { store: createStore(), toast: vi.fn(), activeLedger: 'loans', ledgerViewMode: 'core' } });
    await nextTick();
    const coreCols = wrapper.findAll('.ledger-table thead th').length;
    await wrapper.setProps({ ledgerViewMode: 'all' });
    await nextTick();
    expect(wrapper.findAll('.ledger-table thead th').length).toBeGreaterThanOrEqual(coreCols);
    expect(wrapper.findAll('.ledger-table thead th').length).toBe(47);
    wrapper.unmount();
  });

  it('父级切换 activeCcy 后传递给产品台账', async () => {
    const wrapper = mount(FinancingLedgerPanel, { props: { store: createStore(), toast: vi.fn(), activeLedger: 'products', activeCcy: 'local' } });
    await nextTick();
    const product = wrapper.findComponent(FinancingProductLedgerPanel);
    expect(product.props('activeCcy')).toBe('local');
    await wrapper.setProps({ activeCcy: 'foreign' });
    await nextTick();
    expect(product.props('activeCcy')).toBe('foreign');
    wrapper.unmount();
  });
});
