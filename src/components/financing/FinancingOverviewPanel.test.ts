// 融资概览面板：到期预警小卡（4 卡，数据全部来自 store.getAlerts 活数据）。
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mount } from '@vue/test-utils';
import FinancingOverviewPanel from './FinancingOverviewPanel.vue';
import { agentData } from '../../domain/agent-data';
import { createFinancingStore } from '../../services/financing/financing-store';
import { buildFinancingLedgerTabs } from '../../services/financing/financing-ledger-template';
import fixture from '../../../tests/fixtures/financing/standard-dataset.json';

describe('融资概览面板 · 到期预警小卡', () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => localStorage.clear());

  function createStore() {
    const model = agentData.buildFinancingModel(fixture, { today: '2026-07-29' });
    return createFinancingStore({
      tabs: buildFinancingLedgerTabs(),
      model,
      dataset: fixture,
      sourceType: 'review-dataset',
      lpr: {
        current: { date: '2026-07-20', y1: '3.00%', y5: '3.50%' },
        history: [],
        libor: { current: { date: '', on1m: '', on3m: '', on6m: '', on12m: '' }, history: [] }
      },
      today: '2026-08-24'
    });
  }

  it('渲染 4 个到期预警小卡且值来自 getAlerts 活数据（非固定文案）', async () => {
    const store = createStore();
    const wrapper = mount(FinancingOverviewPanel, { props: { store } });
    const alerts = store.getAlerts();
    const cards = wrapper.findAll('.alert-mini');
    expect(cards).toHaveLength(4);
    expect(cards.map(card => card.attributes('data-alert'))).toEqual(['nextDate', 'principal', 'interest', 'other']);

    // 下一个到期日：MM-DD 取自 nextDate.sub 的日期部分
    const nextDate = alerts.nextDate.sub.split(' · ')[0];
    expect(cards[0].find('.am-value').text()).toBe(nextDate !== '--' ? nextDate.slice(5) : '--');
    expect(cards[0].find('.am-label').text()).toBe('下一个到期日');
    // 到期本金 / 到期利息：totals 千分位 + 万
    expect(cards[1].find('.am-value').text()).toBe(`${alerts.totals.principal.toLocaleString('zh-CN')}万`);
    expect(cards[2].find('.am-value').text()).toBe(`${alerts.totals.interest.toLocaleString('zh-CN')}万`);
    // 其他到期：笔数
    expect(cards[3].find('.am-value').text()).toBe(`${alerts.totals.other} 笔`);
    // 每卡带「明细 →」入口
    cards.forEach(card => expect(card.find('.am-hint').text()).toBe('明细 →'));
    wrapper.unmount();
  });

  it('点击小卡触发 alert-detail 事件（携带对应 alert key，供打开到期明细弹窗）', async () => {
    const store = createStore();
    const wrapper = mount(FinancingOverviewPanel, { props: { store } });
    const cards = wrapper.findAll('.alert-mini');
    await cards[1].trigger('click');
    expect(wrapper.emitted('alert-detail')?.[0]).toEqual(['principal']);
    await cards[0].trigger('keydown.enter');
    expect(wrapper.emitted('alert-detail')?.[1]).toEqual(['nextDate']);
    await cards[2].trigger('click');
    expect(wrapper.emitted('alert-detail')?.[2]).toEqual(['interest']);
    await cards[3].trigger('click');
    expect(wrapper.emitted('alert-detail')?.[3]).toEqual(['other']);
    wrapper.unmount();
  });

  it('无数据时小卡显示占位且不崩溃', () => {
    const store = createFinancingStore({
      tabs: buildFinancingLedgerTabs(),
      sourceType: 'empty',
      today: '2026-08-24'
    });
    const wrapper = mount(FinancingOverviewPanel, { props: { store } });
    const cards = wrapper.findAll('.alert-mini');
    expect(cards).toHaveLength(4);
    expect(cards[0].find('.am-value').text()).toBe('--');
    expect(cards[1].find('.am-value').text()).toBe('0万');
    expect(cards[2].find('.am-value').text()).toBe('0万');
    expect(cards[3].find('.am-value').text()).toBe('0 笔');
    wrapper.unmount();
  });
});
