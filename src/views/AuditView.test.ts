import { defineComponent, h, onMounted, ref } from 'vue';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mount } from '@vue/test-utils';

const mocks = vi.hoisted(() => ({
  streamAuditReview: vi.fn(),
  toast: vi.fn()
}));

vi.mock('../services/audit/audit-review', () => ({
  streamAuditReview: mocks.streamAuditReview
}));
vi.mock('../composables/useAgentBot', () => ({
  useAgentBot: () => ({
    runtime: null,
    mount: vi.fn(),
    destroy: vi.fn()
  })
}));
vi.mock('../composables/useToast', () => ({
  useToast: () => ({
    visible: ref(false),
    text: ref(''),
    show: mocks.toast
  })
}));

const UploadReviewPanelStub = defineComponent({
  name: 'UploadReviewPanel',
  emits: ['ready'],
  setup(_props, { emit, expose }) {
    onMounted(() => emit('ready'));
    expose({
      getDocumentSections: () => ({
        ready: true,
        documentId: 'doc-audit-1',
        fileName: '申请材料.docx',
        sections: [{ sectionId: 'basic-info', text: '借款主体：甲公司。申请金额：1000万元。' }]
      }),
      getDocumentText: () => ({
        text: '借款主体：甲公司。申请金额：1000万元。',
        fileName: '申请材料.docx'
      }),
      focusText: () => true,
      runAutoAlign: vi.fn(async () => ({ ok: true, summary: '已完成' }))
    });
    return () => h('div', { class: 'upload-review-panel-stub' });
  }
});

describe('AuditView 申请辅助审核纵向切片', () => {
  beforeEach(() => {
    localStorage.clear();
    mocks.toast.mockReset();
    mocks.streamAuditReview.mockReset().mockImplementation(async (_payload, onDelta) => {
      const answer = JSON.stringify({
        templateType: 'document_metadata_collection',
        results: [{
          sectionId: 'basic-info',
          annotations: [{
            tag: '借款主体',
            values: ['甲公司'],
            annotation: 'Section 明确了借款主体，请审批人核对申请主体与材料中的主体名称是否一致。',
            evidence: { quote: '借款主体：甲公司' }
          }]
        }]
      });
      onDelta?.(answer, answer);
      return answer;
    });
  });

  afterEach(() => localStorage.clear());

  it('AI 结论必须先人工确认，确认后才能进入报告导出', async () => {
    const { default: AuditView } = await import('./AuditView.vue');
    const wrapper = mount(AuditView, {
      global: {
        stubs: {
          AgentRail: true,
          ToastNotice: true,
          UploadReviewPanel: UploadReviewPanelStub
        }
      }
    });

    await new Promise(resolve => setTimeout(resolve, 20));
    await wrapper.findAll('section.panel').at(0)?.find('button.primary-btn').trigger('click');
    await wrapper.vm.$nextTick();
    await wrapper.get('button.soft-btn[title*="合同审批审核工作流"]').trigger('click');
    await new Promise(resolve => setTimeout(resolve, 300));
    await wrapper.vm.$nextTick();

    expect(wrapper.find('.conclusion-card').attributes('data-quote')).toBe('借款主体：甲公司');
    expect(wrapper.text()).toContain('Section 明确了借款主体');
    expect(wrapper.find('.conclusion-card').text()).not.toContain('甲公司');
    expect(wrapper.find('.conclusion-card').text()).not.toContain('审核说明');
    expect(wrapper.text()).not.toContain('原文映射');
    expect(wrapper.text()).toContain('AI 已完成 · 待人工确认');

    const stepTwoNext = wrapper.findAll('section.panel').at(1)?.find('button.primary-btn');
    await stepTwoNext?.trigger('click');
    expect(wrapper.find('.report-preview').element.innerHTML).toBe('');

    const confirmButton = wrapper.findAll('button').find(button => button.text().includes('确认审核结论'));
    expect(confirmButton).toBeTruthy();
    expect(confirmButton?.element.disabled).toBe(false);
    await confirmButton?.trigger('click');
    await wrapper.vm.$nextTick();
    expect(mocks.toast.mock.calls.at(-1)?.[0]).toBe('审核结论已确认，后续导出使用本次确认快照');
    expect(wrapper.text()).toContain('审核已确认 · 可导出');
    expect(localStorage.getItem('bon_audit_review_confirmation_v1')).toContain('doc-audit-1');

    await stepTwoNext?.trigger('click');
    await wrapper.vm.$nextTick();
    expect(wrapper.find('.report-preview').element.innerHTML).toContain('银行账户开户审批意见报告');
    expect(mocks.streamAuditReview).toHaveBeenCalledWith(expect.objectContaining({
      documentId: 'doc-audit-1',
      filename: '申请材料.docx',
      sections: [{ sectionId: 'basic-info', text: expect.stringContaining('甲公司') }]
    }), expect.any(Function), expect.any(AbortSignal));

    wrapper.unmount();

    // 同一场景重新挂载并提供同名文档时，确认快照可以恢复，不重复调用 AI。
    const callsBeforeRestore = mocks.streamAuditReview.mock.calls.length;
    const restored = mount(AuditView, {
      global: {
        stubs: {
          AgentRail: true,
          ToastNotice: true,
          UploadReviewPanel: UploadReviewPanelStub
        }
      }
    });
    await new Promise(resolve => setTimeout(resolve, 20));
    await restored.findAll('section.panel').at(0)?.find('button.primary-btn').trigger('click');
    await restored.get('button.soft-btn[title*="合同审批审核工作流"]').trigger('click');
    await new Promise(resolve => setTimeout(resolve, 20));
    expect(mocks.toast.mock.calls.at(-1)?.[0]).toContain('已恢复当前场景上次确认的审核结果');
    expect(mocks.streamAuditReview.mock.calls.length).toBe(callsBeforeRestore);
    restored.unmount();
  });

  it('切换审核场景会取消未完成的 AI 审批，不能留下迟到结论', async () => {
    let requestSignal: AbortSignal | undefined;
    mocks.streamAuditReview.mockImplementation((_payload, _onDelta, signal) => {
      requestSignal = signal;
      return new Promise((_resolve, reject) => {
        signal?.addEventListener('abort', () => reject(Object.assign(new Error('已取消'), { name: 'AbortError' })), { once: true });
      });
    });
    const { default: AuditView } = await import('./AuditView.vue');
    const wrapper = mount(AuditView, {
      global: {
        stubs: {
          AgentRail: true,
          ToastNotice: true,
          UploadReviewPanel: UploadReviewPanelStub
        }
      }
    });

    await new Promise(resolve => setTimeout(resolve, 20));
    await wrapper.findAll('section.panel').at(0)?.find('button.primary-btn').trigger('click');
    await wrapper.get('button.soft-btn[title*="合同审批审核工作流"]').trigger('click');
    await new Promise(resolve => setTimeout(resolve, 20));
    await wrapper.findAll('.mode-segment button').at(1)?.trigger('click');

    expect(requestSignal?.aborted).toBe(true);
    expect(wrapper.text()).toContain('待上传材料');
    expect(wrapper.text()).not.toContain('审核已确认 · 可导出');
    wrapper.unmount();
  });
});
