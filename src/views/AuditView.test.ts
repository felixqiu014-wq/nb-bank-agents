import { defineComponent, h, onMounted, ref } from 'vue';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mount } from '@vue/test-utils';
import type { ReviewContext } from '../types/upload-review';

const mocks = vi.hoisted(() => ({
  streamAuditReview: vi.fn(),
  toast: vi.fn(),
  loadFiles: vi.fn()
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
// 真实 UploadReviewPanel 组件测试：legacy 链路在 jsdom 中不落地，mock 为成功空操作。
vi.mock('../legacy/upload-review-loader', () => ({
  loadUploadReviewLegacy: vi.fn(() => Promise.resolve(() => {}))
}));

const UploadReviewPanelStub = defineComponent({
  name: 'UploadReviewPanel',
  // 与真实组件 Props 契约对齐：mode/chrome/features/review-context 均走 props。
  props: {
    target: { type: String, default: '' },
    source: { type: String, default: '' },
    scene: { type: String, default: '' },
    mode: { type: String, default: 'inline' },
    embedded: { type: Boolean, default: false },
    auditBridge: { type: Boolean, default: false },
    chrome: { type: String, default: 'full' },
    features: { type: Object, default: undefined },
    reviewContext: { type: Object, default: null }
  },
  emits: ['ready'],
  setup(_props, { attrs, emit, expose }) {
    onMounted(() => emit('ready'));
    expose({
      loadFiles: mocks.loadFiles,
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
    // attrs 展开到根元素：模拟真实组件对非 prop 属性的继承（如 class）。
    const { class: inheritedClass, ...restAttrs } = attrs;
    return () => h('div', {
      class: ['upload-review-panel-stub', inheritedClass].filter(Boolean),
      ...restAttrs
    });
  }
});

/** 模拟统一上传入口确认后的审核材料（review-dataset-store 持久化结构）。
 * 场景包模型：packageId 独立于 slotId（audit:open / audit:change），包内包含该场景全部 slot 文件；
 * 文件级 scene 标记用于区分场景（open 3 个材料槽 / change 1 份变更申请书）。
 * 第一个文件保持 doc-audit-1/申请材料.docx，与审阅面板 stub 的 sections 契约一致。 */
function seedAuditDataset(): void {
  localStorage.setItem('bon_review_confirmed_dataset_v3_audit', JSON.stringify({
    version: 3,
    metadataVersion: '1',
    target: 'audit',
    packageId: 'audit:open',
    packageLabel: '开户申请',
    confirmedAt: new Date().toISOString(),
    files: [{
      fileIndex: 0,
      uploadId: 'up-form',
      scene: 'open',
      slotId: 'form',
      slotLabel: '申请表',
      tableId: '',
      fileName: '申请材料.docx',
      documentId: 'doc-audit-1',
      // 新契约确认数据：真实内容与 URL 随文件记录保留（正文不空态的关键字段）
      previewUrl: 'https://cdn.example.com/audit/form.md',
      sourceKey: 's3-key-form',
      markdown: '借款主体：甲公司。申请金额：1000万元。',
      content: '借款主体：甲公司。申请金额：1000万元。'
    }, {
      fileIndex: 1,
      uploadId: 'up-approval',
      scene: 'open',
      slotId: 'approval',
      slotLabel: '批复',
      tableId: '',
      fileName: '开户批复.pdf',
      documentId: 'doc-approval'
    }, {
      fileIndex: 2,
      uploadId: 'up-supplement',
      scene: 'open',
      slotId: 'supplement',
      slotLabel: '补充材料',
      tableId: '',
      fileName: '补充材料.pdf',
      documentId: 'doc-supplement'
    }, {
      fileIndex: 3,
      uploadId: 'up-change-form',
      scene: 'change',
      slotId: 'form',
      slotLabel: '变更申请书',
      tableId: '',
      fileName: '变更申请书.docx',
      documentId: 'doc-change-form'
    }],
    tables: [],
    documents: [{
      documentId: 'doc-audit-1',
      fileName: '申请材料.docx',
      fileType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      rawMarkdown: '借款主体：甲公司。申请金额：1000万元。'
    }, {
      documentId: 'doc-approval',
      fileName: '开户批复.pdf',
      fileType: 'application/pdf',
      rawMarkdown: '批复：同意开立一般存款账户。'
    }, {
      documentId: 'doc-supplement',
      fileName: '补充材料.pdf',
      fileType: 'application/pdf',
      rawMarkdown: '补充材料：营业执照与法人身份证复印件。'
    }, {
      documentId: 'doc-change-form',
      fileName: '变更申请书.docx',
      fileType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      rawMarkdown: '变更主体：甲公司。变更事项：账户名称。'
    }],
    extractions: { schemaVersion: '', fields: [], errors: [] }
  }));
}

describe('AuditView 申请辅助审核纵向切片', () => {
  beforeEach(() => {
    localStorage.clear();
    mocks.toast.mockReset();
    mocks.loadFiles.mockReset();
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
    const auditDataset = JSON.parse(localStorage.getItem('bon_review_confirmed_dataset_v3_audit') || '{}') as { auditConfirmations?: Array<{ documentId?: string }> };
    expect(auditDataset.auditConfirmations?.some(item => item.documentId === 'doc-audit-1')).toBe(true);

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
  }, 20000);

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
          UploadReviewPanel: UploadReviewPanelStub
        }
      }
    });

    await new Promise(resolve => setTimeout(resolve, 30));
    await wrapper.get('button.soft-btn[title*="合同审批审核工作流"]').trigger('click');
    await new Promise(resolve => setTimeout(resolve, 20));
    // 场景切换已收敛进吸顶轨道（ScopeRails 场景父层 segment）
    await wrapper.findAll('.sr-seg button').at(1)?.trigger('click');

    expect(requestSignal?.aborted).toBe(true);
    expect(wrapper.text()).toContain('待上传材料');
    expect(wrapper.text()).not.toContain('审核已确认 · 可导出');
    wrapper.unmount();
  });

  it('R2 场景壳：open 场景包注入 audit:open（packageId 独立于 slotId），3 个材料槽文件全部可见，全部推给面板', async () => {
    seedAuditDataset();
    const { default: AuditView } = await import('./AuditView.vue');
    const wrapper = mount(AuditView, {
      global: {
        stubs: { AgentRail: true, ToastNotice: true, UploadReviewPanel: UploadReviewPanelStub }
      }
    });
    await new Promise(resolve => setTimeout(resolve, 30));
    await wrapper.vm.$nextTick();

    // 经营审核场景只有一个场景级顶部栏：ScopeRails（.audit-rails）唯一一套。
    expect(wrapper.findAll('.scope-rails')).toHaveLength(1);
    expect(wrapper.findAll('.audit-rails')).toHaveLength(1);

    // 内嵌审阅以 R2 公共契约接入：mode='embedded' + reviewContext（当前场景资料包数据边界）。
    const panelStub = wrapper.findComponent(UploadReviewPanelStub);
    expect(panelStub.exists()).toBe(true);
    expect(panelStub.props('mode')).toBe('embedded');
    expect(panelStub.props('embedded')).toBe(true);
    const context = panelStub.props('reviewContext') as {
      mode: string;
      scene: string;
      package: { packageId: string; label: string; files: Array<{ fileName: string; slotId?: string }> };
      features: { showFileNav: boolean };
    };
    // 场景包：packageId=audit:open（独立于 slotId），包内包含 open 场景全部 3 个 slot 文件（不拆包、不丢文件）。
    expect(context).toBeTruthy();
    expect(context.mode).toBe('embedded');
    expect(context.package.packageId).toBe('audit:open');
    expect(context.package.label).toBe('开户申请');
    expect(context.package.files.map(file => file.fileName)).toEqual(['申请材料.docx', '开户批复.pdf', '补充材料.pdf']);
    // slotId 保留为包内分组（form/approval/supplement），不是包边界。
    expect(context.package.files.map(file => file.slotId)).toEqual(['form', 'approval', 'supplement']);
    expect(context.features.showFileNav).toBe(true);

    // 面板收到当前场景包全部文件（带 slot 分组）；change 场景文件（变更申请书）不在 open 包。
    expect(mocks.loadFiles).toHaveBeenCalled();
    const pushed = mocks.loadFiles.mock.calls.at(-1)?.[0] as Array<{ file: File; slotId?: string }>;
    expect(pushed).toHaveLength(3);
    expect(pushed.map(source => source.file.name)).toEqual(['申请材料.md', '开户批复.md', '补充材料.md']);
    expect(pushed.map(source => source.slotId)).toEqual(['form', 'approval', 'supplement']);
    expect(pushed.some(source => source.file.name.includes('变更申请书'))).toBe(false);
    wrapper.unmount();
  });

  it('确认数据恢复组包：推送 source 携带真实 markdown/content/previewUrl/sourceKey（正文不空态）', async () => {
    seedAuditDataset();
    const { default: AuditView } = await import('./AuditView.vue');
    const wrapper = mount(AuditView, {
      global: {
        stubs: { AgentRail: true, ToastNotice: true, UploadReviewPanel: UploadReviewPanelStub }
      }
    });
    await new Promise(resolve => setTimeout(resolve, 30));
    await wrapper.vm.$nextTick();

    const pushed = mocks.loadFiles.mock.calls.at(-1)?.[0] as Array<{
      file: File;
      markdown?: string;
      content?: string;
      previewUrl?: string;
      sourceKey?: string;
    }>;
    // 新契约：files 记录携带的真实内容与 URL 直接透传（previewUrl/sourceKey 只存在于 files 记录，
    // documents 按名匹配兜底拿不到，能透传即证明不是只靠 documents 回填）。
    expect(pushed[0].markdown).toBe('借款主体：甲公司。申请金额：1000万元。');
    expect(pushed[0].content).toBe('借款主体：甲公司。申请金额：1000万元。');
    expect(pushed[0].previewUrl).toBe('https://cdn.example.com/audit/form.md');
    expect(pushed[0].sourceKey).toBe('s3-key-form');
    // 旧契约兼容：files 记录无内容字段时，回退 documents 按文件名匹配的 rawMarkdown（正文仍有内容）。
    expect(pushed[1].markdown).toBe('批复：同意开立一般存款账户。');
    expect(pushed[2].markdown).toBe('补充材料：营业执照与法人身份证复印件。');
    wrapper.unmount();
  });

  it('R2 场景壳：切换场景只注入新场景包（change 包），panel 随 key 重挂并重推', async () => {
    seedAuditDataset();
    const { default: AuditView } = await import('./AuditView.vue');
    const wrapper = mount(AuditView, {
      global: {
        stubs: { AgentRail: true, ToastNotice: true, UploadReviewPanel: UploadReviewPanelStub }
      }
    });
    await new Promise(resolve => setTimeout(resolve, 30));
    await wrapper.vm.$nextTick();
    expect(mocks.loadFiles).toHaveBeenCalledTimes(1);

    // 切换场景（开户 → 变更销户）：reviewContext 重算、panel 重挂（key 含 currentScene）并重推 change 包。
    await wrapper.findAll('.sr-seg button').at(1)?.trigger('click');
    await new Promise(resolve => setTimeout(resolve, 40));
    await wrapper.vm.$nextTick();

    const panelStub = wrapper.findComponent(UploadReviewPanelStub);
    const context = panelStub.props('reviewContext') as {
      scene: string;
      package: { packageId: string; files: Array<{ fileName: string }> };
    };
    expect(context.scene).toBe('change');
    expect(context.package.packageId).toBe('audit:change');
    // change 包只含变更申请书（open 的申请表/批复/补充材料不可见）。
    expect(context.package.files.map(file => file.fileName)).toEqual(['变更申请书.docx']);
    // 场景切换后重新推送 change 包文件。
    expect(mocks.loadFiles.mock.calls.length).toBeGreaterThanOrEqual(2);
    const pushed = mocks.loadFiles.mock.calls.at(-1)?.[0] as Array<{ file: File }>;
    expect(pushed.map(source => source.file.name)).toEqual(['变更申请书.md']);
    wrapper.unmount();
  });

  it('I7 层级轨道：场景父层 + 材料孙层 chips（无流程 steps 条）', async () => {
    seedAuditDataset();
    const { default: AuditView } = await import('./AuditView.vue');
    const wrapper = mount(AuditView, {
      global: {
        stubs: { AgentRail: true, ToastNotice: true, UploadReviewPanel: UploadReviewPanelStub }
      }
    });

    await new Promise(resolve => setTimeout(resolve, 30));
    await wrapper.vm.$nextTick();

    // 场景父层：6 类审核场景 segment（01 开户 … 06 预算调整）
    const sceneButtons = wrapper.findAll('.sr-seg button');
    expect(sceneButtons).toHaveLength(6);
    expect(sceneButtons[0].text()).toContain('01');
    expect(sceneButtons[0].text()).toContain('开户');

    // k1 顶部栏恢复四步流程：材料接收 → 要素提取 → 规则校验 → 意见生成
    expect(wrapper.findAll('.sr-step')).toHaveLength(4);

    // 孙层材料 chips：开户场景 4 份材料 + 白名单 + 制度依据
    expect(wrapper.findAll('.sr-chip').length).toBeGreaterThanOrEqual(6);
    expect(wrapper.text()).toContain('合作银行白名单');

    // 切场景 → 孙层跟随新场景（变更销户 3 份材料 + 制度依据，无白名单）
    await wrapper.findAll('.sr-seg button').at(1)?.trigger('click');
    await wrapper.vm.$nextTick();
    expect(wrapper.findAll('.sr-chip')).toHaveLength(4);
    wrapper.unmount();
  });

  it('I7 快照区三态：AI 审批中 = 计算态 → 未确认草稿 dirty → 确认 saved', async () => {
    seedAuditDataset();
    const { default: AuditView } = await import('./AuditView.vue');
    const wrapper = mount(AuditView, {
      global: {
        stubs: { AgentRail: true, ToastNotice: true, UploadReviewPanel: UploadReviewPanelStub }
      }
    });

    await new Promise(resolve => setTimeout(resolve, 30));
    await wrapper.vm.$nextTick();

    // 初始 info：材料已就绪 · 待审核
    const capsule = () => wrapper.find('.snap-capsule');
    expect(capsule().classes()).toContain('is-info');
    expect(capsule().text()).toContain('材料已就绪');

    // AI 审批中 → 计算态
    await wrapper.get('button.soft-btn[title*="合同审批审核工作流"]').trigger('click');
    await new Promise(resolve => setTimeout(resolve, 20));
    expect(capsule().classes()).toContain('is-computing');
    expect(capsule().text()).toContain('AI 审批中');

    // AI 完成、未确认 → dirty（未保存修改）
    await new Promise(resolve => setTimeout(resolve, 300));
    await wrapper.vm.$nextTick();
    expect(capsule().classes()).toContain('is-dirty');
    expect(capsule().text()).toContain('未保存修改');

    // 确认后 → saved（已确认快照）；审核场景层与材料参数层仍保留
    const confirmButton = wrapper.findAll('button').find(button => button.text().includes('确认审核结论'));
    await confirmButton?.trigger('click');
    await wrapper.vm.$nextTick();
    expect(capsule().classes()).toContain('is-saved');
    expect(capsule().text()).toContain('已确认快照');
    // 顶部栏保留场景父层、四步流程和材料参数层
    expect(wrapper.findAll('.sr-step')).toHaveLength(4);
    expect(wrapper.findAll('.sr-seg button')).toHaveLength(6);
    expect(wrapper.findAll('.sr-chip').length).toBeGreaterThanOrEqual(6);
    wrapper.unmount();
  });

  it('AI 辅助审批流式 document_metadata_collection：结论卡出现后连续采样≥3 秒不回零', async () => {
    seedAuditDataset();
    // 模拟真实 SSE：完整 JSON 分 4 片、每片间隔 400ms 下发（流式节奏），最后一篇补全后解析出 3 条审核要素。
    const fullAnswer = JSON.stringify({
      templateType: 'document_metadata_collection',
      results: [{
        sectionId: 'basic-info',
        annotations: [
          { tag: '借款主体', values: ['甲公司'], annotation: 'Section 明确了借款主体，请审批人核对申请主体是否一致。', evidence: { quote: '借款主体：甲公司' } },
          { tag: '借款金额', values: ['1000万元'], annotation: 'Section 明确了借款金额，请核对批复额度。', evidence: { quote: '申请金额：1000万元' } },
          { tag: '借款用途', values: ['水厂改扩建'], annotation: 'Section 明确了借款用途。', evidence: { quote: '申请用途：水厂改扩建' } }
        ]
      }]
    });
    const chunks: string[] = [];
    const step = Math.ceil(fullAnswer.length / 4);
    for (let i = 0; i < fullAnswer.length; i += step) chunks.push(fullAnswer.slice(i, i + step));
    mocks.streamAuditReview.mockImplementation(async (_payload, onDelta) => {
      let acc = '';
      for (const chunk of chunks) {
        await new Promise(resolve => setTimeout(resolve, 400));
        acc += chunk;
        onDelta?.(chunk, acc);
      }
      return acc;
    });
    const { default: AuditView } = await import('./AuditView.vue');
    const wrapper = mount(AuditView, {
      global: {
        stubs: { AgentRail: true, ToastNotice: true, UploadReviewPanel: UploadReviewPanelStub }
      }
    });
    await new Promise(resolve => setTimeout(resolve, 30));
    await wrapper.vm.$nextTick();

    await wrapper.get('button.soft-btn[title*="合同审批审核工作流"]').trigger('click');
    // 连续采样 ≥3 秒（每 250ms 一次）：结论卡一旦出现不得再归零（AI 审批不能清掉已识别要素）。
    const samples: number[] = [];
    const deadline = Date.now() + 3200;
    while (Date.now() < deadline) {
      await new Promise(resolve => setTimeout(resolve, 250));
      await wrapper.vm.$nextTick();
      samples.push(wrapper.findAll('.conclusion-card').length);
    }
    expect(samples.length).toBeGreaterThanOrEqual(12);
    const firstPositive = samples.findIndex(count => count > 0);
    expect(firstPositive).toBeGreaterThanOrEqual(0);
    for (let i = firstPositive; i < samples.length; i += 1) {
      expect(samples[i]).toBeGreaterThanOrEqual(1);
    }

    // 流式收尾：3 条审核要素结论全部稳定呈现，状态为「AI 已完成 · 待人工确认」，快照 dirty。
    await new Promise(resolve => setTimeout(resolve, 300));
    expect(wrapper.findAll('.conclusion-card')).toHaveLength(3);
    expect(wrapper.text()).toContain('AI 已完成 · 待人工确认');
    expect(wrapper.find('.snap-capsule').classes()).toContain('is-dirty');
    expect(mocks.streamAuditReview).toHaveBeenCalledWith(expect.objectContaining({
      target: 'audit',
      sections: [{ sectionId: 'basic-info', text: expect.stringContaining('甲公司') }]
    }), expect.any(Function), expect.any(AbortSignal));
    wrapper.unmount();
  }, 30000);

  it('AI 辅助审批请求失败 → 明确人工复核状态，不产生假结论', async () => {
    seedAuditDataset();
    mocks.streamAuditReview.mockRejectedValue(new Error('模拟网络错误：连接 FastGPT 失败'));
    const { default: AuditView } = await import('./AuditView.vue');
    const wrapper = mount(AuditView, {
      global: {
        stubs: { AgentRail: true, ToastNotice: true, UploadReviewPanel: UploadReviewPanelStub }
      }
    });
    await new Promise(resolve => setTimeout(resolve, 30));
    await wrapper.vm.$nextTick();

    await wrapper.get('button.soft-btn[title*="合同审批审核工作流"]').trigger('click');
    await new Promise(resolve => setTimeout(resolve, 150));
    await wrapper.vm.$nextTick();

    // 明确人工复核状态：chip 文案 + toast 均提示失败转人工。
    expect(wrapper.text()).toContain('AI 审批失败 · 转人工复核');
    expect(mocks.toast.mock.calls.at(-1)?.[0]).toContain('AI 辅助审批失败');
    // 不产生假结论：无结论卡、空态仍在、快照回非 dirty（材料已就绪）。
    expect(wrapper.findAll('.conclusion-card')).toHaveLength(0);
    expect(wrapper.text()).toContain('点击「AI 辅助审批」生成结论');
    expect(wrapper.find('.snap-capsule').classes()).toContain('is-info');
    // 未落任何确认数据（无假结论写入）。
    const stored = JSON.parse(localStorage.getItem('bon_review_confirmed_dataset_v3_audit') || '{}') as { auditConfirmations?: unknown[] };
    expect(stored.auditConfirmations ?? []).toHaveLength(0);
    wrapper.unmount();
  }, 20000);

  it('AI 辅助审批返回无可解析结构 → 明确人工复核状态，不产生假结论', async () => {
    seedAuditDataset();
    mocks.streamAuditReview.mockImplementation(async (_payload, onDelta) => {
      const answer = '未识别到明确的审核要素，请补充材料后转人工复核。';
      onDelta?.(answer, answer);
      return answer;
    });
    const { default: AuditView } = await import('./AuditView.vue');
    const wrapper = mount(AuditView, {
      global: {
        stubs: { AgentRail: true, ToastNotice: true, UploadReviewPanel: UploadReviewPanelStub }
      }
    });
    await new Promise(resolve => setTimeout(resolve, 30));
    await wrapper.vm.$nextTick();

    await wrapper.get('button.soft-btn[title*="合同审批审核工作流"]').trigger('click');
    // 等待增量解析收尾（260ms 收尾延迟 + 200ms 解析定时器）。
    await new Promise(resolve => setTimeout(resolve, 700));
    await wrapper.vm.$nextTick();

    // 明确人工复核状态：无可解析结构 → 未形成明确结论 · 转人工复核。
    expect(wrapper.text()).toContain('未形成明确结论 · 转人工复核');
    expect(mocks.toast.mock.calls.at(-1)?.[0]).toContain('未识别到明确审核要素');
    // 不产生假结论：无结论卡、空态仍在。
    expect(wrapper.findAll('.conclusion-card')).toHaveLength(0);
    expect(wrapper.text()).toContain('点击「AI 辅助审批」生成结论');
    wrapper.unmount();
  }, 20000);
});

describe('AuditView · 只读查看模式（任务链路进入）', () => {
  beforeEach(() => {
    localStorage.clear();
    mocks.toast.mockReset();
    mocks.loadFiles.mockReset();
  });

  afterEach(() => localStorage.clear());

  it('mode=readonly 时隐藏上传引导与 AI 审批/确认操作，内嵌审阅面板不渲染', async () => {
    seedAuditDataset();
    const { default: AuditView } = await import('./AuditView.vue');
    const { routeLocationKey } = await import('vue-router');
    const wrapper = mount(AuditView, {
      global: {
        provide: {
          [routeLocationKey as symbol]: { query: { mode: 'readonly' } }
        },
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

    // 审批意见正常展示（只读查看）
    expect(wrapper.text()).toContain('审批意见');
    // AI 对齐 / AI 审批 / 确认结论 / 再审一份 隐藏
    expect(wrapper.text()).not.toContain('AI 辅助对齐');
    expect(wrapper.text()).not.toContain('AI 辅助审批');
    expect(wrapper.text()).not.toContain('确认审核结论');
    expect(wrapper.text()).not.toContain('再审一份');
    // 内嵌 UploadReviewPanel 不渲染（防批注增删）
    expect(wrapper.find('.upload-review-panel-stub').exists()).toBe(false);
    // 结论删除按钮隐藏
    expect(wrapper.find('.cc-del').exists()).toBe(false);
    // 宽屏切换与导出（查看能力）保留
    expect(wrapper.text()).toContain('宽屏审阅');
    expect(wrapper.text()).toContain('导出 Word');

    wrapper.unmount();
  });

  it('无 mode=readonly 时保持完整功能（对照组）', async () => {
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

    expect(wrapper.text()).toContain('AI 辅助审批');
    expect(wrapper.text()).toContain('确认审核结论');
    expect(wrapper.find('.upload-review-panel-stub').exists()).toBe(true);

    wrapper.unmount();
  });
});

/* ============ R2 场景壳：真实 UploadReviewPanel 组件（非 stub）第二套顶栏收敛 ============
 * 挂载真实组件验证 content 模式 DOM 中不存在 review-head / DirectoryBar、
 * ReviewFileNav 显示当前包全部文件、loadFiles 只把当前包文件交给 legacy（包外文件被过滤）。
 * legacy loader 已在文件顶部 mock 为空操作。 */
function auditOpenContext(): ReviewContext {
  return {
    target: 'audit',
    scene: 'open',
    mode: 'embedded',
    package: {
      packageId: 'audit:open',
      label: '开户申请',
      files: [
        { fileId: '申请材料.docx', fileName: '申请材料.docx', slotId: 'form', slotLabel: '申请表' },
        { fileId: '开户批复.pdf', fileName: '开户批复.pdf', slotId: 'approval', slotLabel: '批复' },
        { fileId: '补充材料.pdf', fileName: '补充材料.pdf', slotId: 'supplement', slotLabel: '补充材料' }
      ],
      fileCount: 3
    },
    features: { showFileNav: true }
  };
}

describe('UploadReviewPanel R2 content 模式（真实组件）', () => {
  it('embedded/content 模式 DOM 中不存在 review-head 与 DirectoryBar，ReviewFileNav 显示当前包全部文件', async () => {
    const { default: UploadReviewPanel } = await import('../components/upload-review/UploadReviewPanel.vue');
    const wrapper = mount(UploadReviewPanel, {
      props: {
        target: 'audit',
        scene: 'open',
        mode: 'embedded',
        chrome: 'content',
        reviewContext: auditOpenContext()
      }
    });
    await new Promise(resolve => setTimeout(resolve, 20));
    await wrapper.vm.$nextTick();

    // 第二套顶栏不存在（模板 v-if 不渲染，不是 CSS 隐藏）：
    // review-head（Review 自己页面级 header）与 DirectoryBar（卡片包/文件维度顶栏）均无。
    expect(wrapper.find('.review-head').exists()).toBe(false);
    expect(wrapper.find('.directory-bar').exists()).toBe(false);
    // 场景级包导航在 content 模式下也没有（DirectoryBar 的包切换不渲染）。
    expect(wrapper.find('.db-track').exists()).toBe(false);
    // 无任何隐藏挂载区/伪装节点（legacy 对顶栏按钮引用均可选/宽容）。
    expect(wrapper.find('.review-legacy-mount').exists()).toBe(false);
    expect(wrapper.find('.review-head').exists()).toBe(false);
    expect(wrapper.find('#sideAddFile').exists()).toBe(false);
    // embedded 模式保留隐藏 legacy 状态桥接节点，避免 bootstrap 解析时写入 null；不渲染第二套可见操作栏。
    expect(wrapper.find('#confirmReviewBtn').exists()).toBe(true);
    expect(wrapper.find('#confirmReviewBtn').element.hasAttribute('hidden')).toBe(true);
    expect(wrapper.find('#nextStepBtn').exists()).toBe(true);
    expect(wrapper.find('#nextStepBtn').element.hasAttribute('hidden')).toBe(true);

    // 统一契约 ReviewFileNav：显示当前包全部文件（3 个材料槽，不丢文件）。
    const fileNav = wrapper.find('.review-file-nav');
    expect(fileNav.exists()).toBe(true);
    const tabNames = wrapper.findAll('.rfn-name').map(node => node.text());
    expect(tabNames).toEqual(['申请材料.docx', '开户批复.pdf', '补充材料.pdf']);

    // legacy #fileTabs 保留节点（legacy renderTabs DOM 契约）但 content 模式不显示（ReviewFileNav 接管）。
    expect(wrapper.find('#fileTabs').exists()).toBe(true);
    expect(wrapper.find('#fileTabs').isVisible()).toBe(false);
    // 当前资料包内的 Review 内容保留：审阅画布 + 正文。
    expect(wrapper.find('#reviewCanvas').exists()).toBe(true);
    expect(wrapper.find('#reviewContent').exists()).toBe(true);
    wrapper.unmount();
  });

  it('content 模式 loadFiles 只把当前包全部文件交给 legacy，包外文件被过滤', async () => {
    const handleFilesMock = vi.fn();
    const originalApi = window.uploadReviewPageApi;
    Object.defineProperty(window, 'uploadReviewPageApi', {
      value: { handleFiles: handleFilesMock },
      configurable: true,
      writable: true
    });
    const { default: UploadReviewPanel } = await import('../components/upload-review/UploadReviewPanel.vue');
    const wrapper = mount(UploadReviewPanel, {
      props: {
        target: 'audit',
        scene: 'open',
        mode: 'embedded',
        reviewContext: auditOpenContext()
      }
    });
    await new Promise(resolve => setTimeout(resolve, 20));
    await wrapper.vm.$nextTick();

    const api = (wrapper.vm as { loadFiles: (files: unknown[]) => unknown }).loadFiles;
    api([
      { file: new File(['借款主体：甲公司'], '申请材料.md', { type: 'text/markdown' }), slotId: 'form' },
      { file: new File(['批复内容'], '开户批复.md'), slotId: 'approval' },
      { file: new File(['补充内容'], '补充材料.md'), slotId: 'supplement' },
      { file: new File(['变更内容'], '变更申请书.md'), slotId: 'form' }
    ]);

    // content 模式按 reviewContext.package.files 过滤：3 个包内文件全部保留，change 包文件（变更申请书）被过滤。
    expect(handleFilesMock).toHaveBeenCalledTimes(1);
    const received = handleFilesMock.mock.calls[0]?.[0] as Array<{ file: File; slotId?: string }>;
    expect(received).toHaveLength(3);
    expect(received.map(source => source.file.name)).toEqual(['申请材料.md', '开户批复.md', '补充材料.md']);
    expect(received.map(source => source.slotId)).toEqual(['form', 'approval', 'supplement']);
    expect(received.some(source => source.file.name.includes('变更申请书'))).toBe(false);
    wrapper.unmount();
    Object.defineProperty(window, 'uploadReviewPageApi', { value: originalApi, configurable: true, writable: true });
  });

  it('full chrome（page 模式）保留 review-head 与 legacy #fileTabs；content 模式可经 mode 单独触发', async () => {
    const { default: UploadReviewPanel } = await import('../components/upload-review/UploadReviewPanel.vue');
    const pageWrapper = mount(UploadReviewPanel, {
      props: { target: 'audit', mode: 'page' }
    });
    await new Promise(resolve => setTimeout(resolve, 20));
    await pageWrapper.vm.$nextTick();
    expect(pageWrapper.find('.review-head').exists()).toBe(true);
    expect(pageWrapper.find('#fileTabs').exists()).toBe(true);
    expect(pageWrapper.find('.review-file-nav').exists()).toBe(false);
    pageWrapper.unmount();

    // chrome='content' 且 mode='page' 时同样收敛为仅内容（chrome 显式覆盖）。
    const chromeWrapper = mount(UploadReviewPanel, {
      props: { target: 'audit', mode: 'page', chrome: 'content', reviewContext: auditOpenContext() }
    });
    await new Promise(resolve => setTimeout(resolve, 20));
    expect(chromeWrapper.find('.review-head').exists()).toBe(false);
    expect(chromeWrapper.find('.directory-bar').exists()).toBe(false);
    expect(chromeWrapper.find('.review-file-nav').exists()).toBe(true);
    chromeWrapper.unmount();
  });
});
