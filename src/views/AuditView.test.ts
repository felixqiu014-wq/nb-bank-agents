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
      loadFiles: vi.fn(),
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

/** 模拟统一上传入口确认后的审核材料（review-dataset-store 持久化结构）。 */
function seedAuditDataset(): void {
  localStorage.setItem('bon_review_confirmed_dataset_v2_audit', JSON.stringify({
    version: 3,
    metadataVersion: '1',
    target: 'audit',
    confirmedAt: new Date().toISOString(),
    files: [],
    tables: [],
    documents: [{
      documentId: 'doc-audit-1',
      fileName: '申请材料.docx',
      fileType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      rawMarkdown: '借款主体：甲公司。申请金额：1000万元。'
    }],
    extractions: { schemaVersion: '', fields: [], errors: [] }
  }));
}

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

  it('AI 结论必须先人工确认，确认后导出才可用', async () => {
    seedAuditDataset();
    const { default: AuditView } = await import('./AuditView.vue');
    const wrapper = mount(AuditView, {
      global: {
        stubs: {
          AgentRail: true,
          ToastNotice: true,
          RouterLink: { template: '<a><slot /></a>' },
          UploadReviewPanel: UploadReviewPanelStub
        }
      }
    });

    await new Promise(resolve => setTimeout(resolve, 30));
    await wrapper.vm.$nextTick();

    // 统一入口确认后的材料已读回，审批界面直接可用（无本地上传步骤）。
    expect(wrapper.text()).toContain('审批意见');

    // 导出按钮在确认前禁用
    const exportWordButton = () => wrapper.findAll('button').find(button => button.text().includes('导出 Word'));
    expect(exportWordButton()?.element.disabled).toBe(true);

    await wrapper.get('button.soft-btn[title*="合同审批审核工作流"]').trigger('click');
    await new Promise(resolve => setTimeout(resolve, 300));
    await wrapper.vm.$nextTick();

    expect(wrapper.find('.conclusion-card').attributes('data-quote')).toBe('借款主体：甲公司');
    expect(wrapper.text()).toContain('Section 明确了借款主体');
    expect(wrapper.find('.conclusion-card').text()).not.toContain('甲公司');
    expect(wrapper.find('.conclusion-card').text()).not.toContain('审核说明');
    expect(wrapper.text()).not.toContain('原文映射');
    expect(wrapper.text()).toContain('AI 已完成 · 待人工确认');

    const confirmButton = wrapper.findAll('button').find(button => button.text().includes('确认审核结论'));
    expect(confirmButton).toBeTruthy();
    expect(confirmButton?.element.disabled).toBe(false);
    await confirmButton?.trigger('click');
    await wrapper.vm.$nextTick();
    expect(mocks.toast.mock.calls.at(-1)?.[0]).toBe('审核结论已确认，后续导出使用本次确认快照');
    expect(wrapper.text()).toContain('审核已确认 · 可导出');
    expect(localStorage.getItem('bon_audit_review_confirmation_v1')).toContain('doc-audit-1');

    // 确认后导出按钮解禁
    expect(exportWordButton()?.element.disabled).toBe(false);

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
          RouterLink: { template: '<a><slot /></a>' },
          UploadReviewPanel: UploadReviewPanelStub
        }
      }
    });
    await new Promise(resolve => setTimeout(resolve, 30));
    await restored.get('button.soft-btn[title*="合同审批审核工作流"]').trigger('click');
    await new Promise(resolve => setTimeout(resolve, 20));
    expect(mocks.toast.mock.calls.at(-1)?.[0]).toContain('已恢复当前场景上次确认的审核结果');
    expect(mocks.streamAuditReview.mock.calls.length).toBe(callsBeforeRestore);
    restored.unmount();
  });

  it('切换审核场景会取消未完成的 AI 审批，不能留下迟到结论', async () => {
    seedAuditDataset();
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
          RouterLink: { template: '<a><slot /></a>' },
          UploadReviewPanel: UploadReviewPanelStub
        }
      }
    });

    await new Promise(resolve => setTimeout(resolve, 30));
    await wrapper.get('button.soft-btn[title*="合同审批审核工作流"]').trigger('click');
    await new Promise(resolve => setTimeout(resolve, 20));
    await wrapper.findAll('.mode-segment button').at(1)?.trigger('click');

    expect(requestSignal?.aborted).toBe(true);
    expect(wrapper.text()).toContain('待上传材料');
    expect(wrapper.text()).not.toContain('审核已确认 · 可导出');
    wrapper.unmount();
  });
});
