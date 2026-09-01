// 材料审查抽屉：轻量索引、按需加载、单文件纵向预览与审批结论。

import { describe, expect, it } from 'vitest';
import { mount } from '@vue/test-utils';
import EvidenceReviewDrawer, {
  type ReviewCandidate,
  type ReviewMaterialGroup,
  type ReviewPaymentSummary
} from './EvidenceReviewDrawer.vue';
import InlineFilePreview from './InlineFilePreview.vue';

const candidates: ReviewCandidate[] = [
  { id: 'invoice-1', fileName: '发票一.pdf', url: '/data/invoice-1.pdf', score: 96, reason: '金额匹配', date: '2026-07-01' },
  { id: 'invoice-2', fileName: '发票二.pdf', url: '/data/invoice-2.pdf', score: 62, reason: '日期接近', date: '2026-07-03' }
];
const materials: ReviewMaterialGroup[] = [
  { key: 'approval', label: '审批材料', files: [{ id: 'approval-1', fileName: '审批单.png', url: '/data/approval.png' }] }
];
const payment: ReviewPaymentSummary = {
  no: 'PAY-001', date: '2026-07-02', payee: '某收款方', amount: '¥100.00'
};

function mountDrawer(props: Record<string, unknown> = {}): ReturnType<typeof mount> {
  return mount(EvidenceReviewDrawer, {
    props: { open: true, title: '材料审查', candidates, materials, payment, ...props },
    global: { stubs: { Teleport: true } }
  });
}

describe('材料审查抽屉', () => {
  it('默认仅加载业务日期最近的一份发票', () => {
    const wrapper = mountDrawer();
    expect(wrapper.findAll('.erd-preview-document')).toHaveLength(1);
    expect(wrapper.find('.erd-preview-document-head').text()).toContain('发票二.pdf');
    expect(wrapper.findAll('.erd-index-tag')).toHaveLength(2);
    expect(wrapper.find('.erd-index-track').text()).not.toContain('发票二.pdf');
    expect(wrapper.emitted('update:selected')?.[0]?.[0]).toEqual(['invoice-2']);
    wrapper.unmount();
  });

  it('顶部流水线只渲染索引，底部默认创建一份连续预览', () => {
    const wrapper = mountDrawer();
    expect(wrapper.find('.erd-material-index').exists()).toBe(true);
    expect(wrapper.findAllComponents(InlineFilePreview)).toHaveLength(1);
    expect(wrapper.findComponent(InlineFilePreview).props('url')).toBe('/data/invoice-2.pdf');
    wrapper.unmount();
  });

  it('索引标签不再通过点击加载', async () => {
    const wrapper = mountDrawer();
    await wrapper.findAll('.erd-index-tag')[0].trigger('click');
    expect(wrapper.findAll('.erd-index-tag')).toHaveLength(2);
    expect(wrapper.findAll('.erd-preview-document')).toHaveLength(1);
    wrapper.unmount();
  });

  it('支持把索引标签拖入底部加载区', async () => {
    const wrapper = mountDrawer();
    const values = new Map<string, string>();
    const dataTransfer = {
      effectAllowed: 'none',
      setData: (type: string, value: string) => values.set(type, value),
      getData: (type: string) => values.get(type) || ''
    };
    await wrapper.findAll('.erd-index-tag')[0].trigger('dragstart', { dataTransfer });
    await wrapper.get('.erd-material-browser').trigger('drop', { dataTransfer });
    expect(wrapper.findAll('.erd-preview-document')).toHaveLength(2);
    expect(wrapper.findAll('.erd-index-tag')).toHaveLength(1);
    expect(wrapper.findAllComponents(InlineFilePreview).map(item => item.props('url'))).toEqual([
      '/data/invoice-2.pdf', '/data/invoice-1.pdf'
    ]);
    wrapper.unmount();
  });

  it('卸载材料后放回顶部索引', async () => {
    const wrapper = mountDrawer();
    await wrapper.find('.erd-preview-document-head button').trigger('click');
    expect(wrapper.findAll('.erd-preview-document')).toHaveLength(0);
    expect(wrapper.findAll('.erd-index-tag')).toHaveLength(3);
    expect(wrapper.find('.inline-file-preview').exists()).toBe(false);
    expect(wrapper.emitted('update:selected')?.at(-1)?.[0]).toEqual([]);
    wrapper.unmount();
  });

  it('开始审查提交加载区中的默认最近材料', async () => {
    const wrapper = mountDrawer();
    await wrapper.get('.erd-review-btn').trigger('click');
    expect(wrapper.emitted('review')).toEqual([[[candidates[1]], ['invoice-2']]]);
    wrapper.unmount();
  });

  it('右侧渲染当前加载对象的 Metadata 中间态', () => {
    const wrapper = mountDrawer({
      metadata: [{
        fileName: '发票二.pdf', type: 'document', group: '发票材料',
        fields: [{ label: '价税合计', value: '62.00' }, { label: '开票日期', value: '2026-07-03' }]
      }]
    });
    expect(wrapper.find('.erd-object-metadata-head').text()).toContain('已加载材料元数据');
    expect(wrapper.find('.erd-metadata-group h4').text()).toContain('发票二.pdf');
    expect(wrapper.find('.erd-object-metadata-list').text()).toContain('价税合计');
    expect(wrapper.find('.erd-object-metadata-list').text()).toContain('62.00');
    wrapper.unmount();
  });

  it('空支付对象不伪造“支付记录 ¥0.00”', () => {
    const wrapper = mountDrawer({ payment: { no: '', date: '', payee: '', amount: '¥0.00' } });
    expect(wrapper.find('.erd-payment-strip').exists()).toBe(false);
    wrapper.unmount();
  });

  it('审批结论支持审查中和完成状态', async () => {
    const wrapper = mountDrawer({ reviewState: 'running' });
    expect(wrapper.find('.erd-conclusion-running').exists()).toBe(true);
    await wrapper.setProps({ reviewState: 'done', reviewConclusion: '### 总体意见\n\n**待核验**：材料未关联' });
    expect(wrapper.find('.erd-conclusion-text').text()).toContain('待核验');
    expect(wrapper.find('.erd-markdown h4').text()).toBe('总体意见');
    expect(wrapper.find('.erd-conclusion-status').text()).toBe('待核验');
    expect(wrapper.get('.erd-review-btn').text()).toContain('重新生成');
    wrapper.unmount();
  });

  it('支持关闭按钮和 ESC 关闭', async () => {
    const wrapper = mountDrawer();
    await wrapper.get('.erd-close').trigger('click');
    expect(wrapper.emitted('update:open')).toEqual([[false]]);

    const second = mountDrawer();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(second.emitted('update:open')).toEqual([[false]]);
    wrapper.unmount();
    second.unmount();
  });
});
