import { afterEach, describe, expect, it, vi } from 'vitest';
import { mount } from '@vue/test-utils';

let activeIndex = 0;
const files = [
  {
    fileName: '发票A.png',
    document: {
      documentId: 'doc-a',
      fileName: '发票A.png',
      sections: [{ sectionId: 'section-a', title: '费用明细' }],
      imageMarkers: [{ imageId: 'image-a', filename: '发票A.png', url: 'data:image/png;base64,a' }]
    }
  },
  {
    fileName: '发票B.png',
    document: {
      documentId: 'doc-b',
      fileName: '发票B.png',
      sections: [{ sectionId: 'section-b', title: '住宿明细' }],
      imageMarkers: [{ imageId: 'image-b', filename: '发票B.png', url: 'data:image/png;base64,b' }]
    }
  }
];

const extraction = {
  records: {
    version: 'metadata_records_v1',
    owner: { fileName: '资料包' },
    records: [
      {
        recordId: 'image:image-a',
        recordType: 'image',
        source: { fileName: '发票A.png', imageId: 'image-a' },
        fields: [{
          fieldId: 'image:image-a::金额', key: 'amount', label: '金额',
          values: [{ value: '10.00', occurrence: 0 }, { value: '20.00', occurrence: 1 }]
        }]
      },
      {
        recordId: 'image:image-b',
        recordType: 'image',
        source: { fileName: '发票B.png', imageId: 'image-b' },
        fields: [{
          fieldId: 'image:image-b::金额', key: 'amount', label: '金额',
          values: [{ value: '30.00', occurrence: 0 }]
        }]
      }
    ]
  },
  fields: []
};

vi.mock('../../legacy/upload-review-loader.js', () => ({
  loadUploadReviewLegacy: vi.fn(async () => {
    document.querySelector('#reviewCanvas')?.classList.add('show');
    Object.defineProperty(window, 'uploadReviewPageDeps', {
      configurable: true,
      value: {
        getReviewFiles: () => files,
        getActiveReviewIndex: () => activeIndex,
        setActiveReviewIndex: (value: number) => { activeIndex = value; },
        getActiveSheetIndex: () => 0
      }
    });
    Object.defineProperty(window, 'uploadReviewPageApi', {
      configurable: true,
      value: { getDocumentMetadataResults: () => extraction }
    });
    return () => undefined;
  })
}));

describe('UploadReviewPanel 当前文件元数据总览', () => {
  afterEach(() => {
    activeIndex = 0;
    delete (window as { uploadReviewPageDeps?: unknown }).uploadReviewPageDeps;
    delete (window as { uploadReviewPageApi?: unknown }).uploadReviewPageApi;
  });

  it('优先按 records.records 展示当前文件，多值不覆盖且展开区区分图片来源', async () => {
    const { default: UploadReviewPanel } = await import('./UploadReviewPanel.vue');
    const wrapper = mount(UploadReviewPanel, { props: { target: 'audit', mode: 'page' }, attachTo: document.body });
    await new Promise(resolve => setTimeout(resolve, 560));
    await wrapper.vm.$nextTick();
    await wrapper.find('.db-metadata-btn').trigger('click');
    expect(wrapper.find('.metadata-file-summary-card').text()).toContain('发票A.png');
    expect(wrapper.find('.metadata-detail-groups').exists()).toBe(false);

    await wrapper.find('.metadata-file-summary-card').trigger('click');
    expect(wrapper.find('.metadata-detail-groups').text()).toContain('10.00；20.00');
    expect(wrapper.find('.metadata-detail-groups').text()).toContain('image-a');
    expect(wrapper.find('.metadata-detail-groups').text()).toContain('section-a');
    expect(wrapper.findAll('.metadata-detail-image')).toHaveLength(1);

    activeIndex = 1;
    await new Promise(resolve => setTimeout(resolve, 560));
    await wrapper.vm.$nextTick();
    expect(wrapper.find('.metadata-file-summary-card').text()).toContain('发票B.png');
    expect(wrapper.find('.metadata-detail-groups').exists()).toBe(false);
    await wrapper.find('.metadata-file-summary-card').trigger('click');
    expect(wrapper.find('.metadata-detail-groups').text()).toContain('30.00');
    expect(wrapper.find('.metadata-detail-groups').text()).not.toContain('10.00；20.00');
    wrapper.unmount();
  });
});
