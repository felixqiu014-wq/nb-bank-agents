// 票据详情模态 · 状态流转 steps 接入（B04）前端闭环测试
// 覆盖：status 模式渲染 ScopeRails steps 路径（持有→背书/贴现/托收→兑付）、
//       下一步胶囊选择 + 补录字段、终态提示；detail 模式保留 23 字段与流转记录。
import { nextTick, shallowRef } from 'vue';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { mount } from '@vue/test-utils';
import BillDetailModal from './BillDetailModal.vue';
import { createBillStore } from '../../services/bill/bill-store';
import type { BillRecord } from '../../types/bill';

vi.mock('../../composables/useAgentBot', () => ({
  useAgentBot: () => ({ runtime: shallowRef(null), mount: vi.fn(), destroy: vi.fn() })
}));

const TODAY = '2026-08-17';

function sampleRecord(overrides: Partial<BillRecord> = {}): BillRecord {
  return {
    __id: 'bill-dm-1',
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

function mountModal(status: BillRecord['status']): ReturnType<typeof mount> {
  const store = createBillStore({ records: [sampleRecord({ status })], today: TODAY });
  return mount(BillDetailModal, {
    props: {
      store,
      recordId: 'bill-dm-1',
      mode: 'status'
    },
    global: { stubs: { 'agent-rail': true } }
  });
}

describe('BillDetailModal 状态流转 steps（B04）', () => {
  beforeEach(() => {
    localStorage.clear();
    if (!window.requestAnimationFrame) {
      window.requestAnimationFrame = callback => window.setTimeout(callback, 0);
    }
  });

  it('holding：渲染 steps 路径（持有 active + 背书/贴现/托收 todo 分支）', () => {
    const wrapper = mountModal('holding');
    const steps = wrapper.findAll('.sr-step');
    expect(steps).toHaveLength(4);
    expect(steps[0].classes()).toContain('is-active');
    expect(steps[0].text()).toContain('持有');
    expect(steps.slice(1).every(step => step.classes().includes('is-todo'))).toBe(true);
    // 下一步选择胶囊（可点）+ 术语 ⓘ 提示（背书转让 / 贴现 / 托收）
    const options = wrapper.findAll('.bill-status-option');
    expect(options.map(option => option.text())).toEqual(['已背书', '已贴现', '已托收']);
    expect(wrapper.findAll('.gloss-term.is-icon').length).toBeGreaterThanOrEqual(3);
    wrapper.unmount();
  });

  it('collected：持有 done → 托收 active → 兑付 todo（唯一续链）', () => {
    const wrapper = mountModal('collected');
    const states = wrapper.findAll('.sr-step').map(step => step.classes().find(cls => cls.startsWith('is-')));
    expect(states).toEqual(['is-done', 'is-active', 'is-todo']);
    expect(wrapper.findAll('.bill-status-option').map(option => option.text())).toEqual(['已兑付']);
    wrapper.unmount();
  });

  it('overdue：逾期 active（risk 徽标）+ 恢复路径 todo', () => {
    const wrapper = mountModal('overdue');
    const steps = wrapper.findAll('.sr-step');
    expect(steps[0].classes()).toContain('is-active');
    expect(steps[0].find('.sr-badge.tone-risk').exists()).toBe(true);
    expect(steps.slice(1).every(step => step.classes().includes('is-todo'))).toBe(true);
    wrapper.unmount();
  });

  it('paid：终态 steps 全达成 + 提示不允许继续流转', () => {
    const wrapper = mountModal('paid');
    const states = wrapper.findAll('.sr-step').map(step => step.classes().find(cls => cls.startsWith('is-')));
    expect(states).toEqual(['is-done', 'is-done', 'is-active']);
    expect(wrapper.text()).toContain('当前状态为终态，不允许继续流转');
    wrapper.unmount();
  });

  it('选择下一步 → 补录字段出现（贴现需贴现日期/贴现银行）', async () => {
    const wrapper = mountModal('holding');
    const discountOption = wrapper.findAll('.bill-status-option')[1];
    await discountOption.trigger('click');
    await nextTick();
    const labels = wrapper.findAll('.bill-extra-fields .br-label').map(label => label.text());
    expect(labels).toEqual(['贴现日期', '贴现银行']);
    wrapper.unmount();
  });

  it('detail 有 imageUrl：渲染票据影像 img（src 指向影像路径 + label）', () => {
    const store = createBillStore({
      records: [sampleRecord({ imageUrl: '/data/fixtures/bill/images/bill-001.jpg', imageLabel: '票据影像-20260817' })],
      today: TODAY
    });
    const wrapper = mount(BillDetailModal, {
      props: { store, recordId: 'bill-dm-1', mode: 'detail' },
      global: { stubs: { 'agent-rail': true } }
    });
    const img = wrapper.find('.bill-image-box img');
    expect(img.exists()).toBe(true);
    expect(img.attributes('src')).toBe('/data/fixtures/bill/images/bill-001.jpg');
    expect(wrapper.find('.bill-image-label').text()).toContain('票据影像-20260817');
    wrapper.unmount();
  });

  it('detail 无 imageUrl：不渲染影像区，字段区正常', () => {
    const store = createBillStore({ records: [sampleRecord()], today: TODAY });
    const wrapper = mount(BillDetailModal, {
      props: { store, recordId: 'bill-dm-1', mode: 'detail' },
      global: { stubs: { 'agent-rail': true } }
    });
    expect(wrapper.find('.bill-image-panel').exists()).toBe(false);
    expect(wrapper.find('.bill-field-grid').exists()).toBe(true);
    expect(wrapper.text()).toContain('票据详情');
    wrapper.unmount();
  });
});
