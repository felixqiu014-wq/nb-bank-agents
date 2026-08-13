import { beforeEach, describe, expect, it, vi } from 'vitest';
import { reactive } from 'vue';
import { useFinancingReport } from './useFinancingReport';

const mocks = vi.hoisted(() => ({
  streamFinancingReportEdit: vi.fn()
}));

vi.mock('../../services/financing/financing-report-edit', () => ({
  streamFinancingReportEdit: mocks.streamFinancingReportEdit
}));

const store = {
  getReportDraft: vi.fn(() => ''),
  setReportDraft: vi.fn(),
  getKpis: vi.fn(() => ({ totalOutstanding: 100, weightedCostRate: 3, totalCredit: 200, currentMonthDue: 10 })),
  getAlerts: vi.fn(() => ({
    principal: { sub: '本金 10' },
    interest: { sub: '利息 1' },
    nextDate: { sub: '2026-08-10' }
  })),
  getCreditSummary: vi.fn(() => ({ count: 1, total: 200, used: 100, remain: 100, rows: [] })),
  getBankExposure: vi.fn(() => []),
  getEntityDistribution: vi.fn(() => []),
  getLpr: vi.fn(() => ({ current: { date: '', y1: '', y5: '' }, history: [] })),
  getInterest: vi.fn(() => ({ x: [], total: [], banks: {} })),
  getLedger: vi.fn(() => ({ label: '测试', columns: [], allColumns: [], rows: [] })),
  getState: vi.fn(() => ({ source: { type: 'review-dataset', snapshotId: 'snapshot-1', confirmedAt: '', dataset: null } }))
};

describe('useFinancingReport', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.streamFinancingReportEdit.mockResolvedValue('改写后的报告');
  });

  it('AI 草案生成期间只更新预览，采纳后才调用 Store 保存', async () => {
    const modalOpen = reactive({ reportModal: false });
    const toast = vi.fn();
    const reportSub = document.createElement('p');
    const reportDoc = document.createElement('article');
    document.body.append(reportSub, reportDoc);
    const controller = useFinancingReport({
      store: store as never,
      modalOpen,
      toast,
      getActiveLedger: () => 'loans'
    });
    controller.reportSub.value = reportSub;
    controller.reportDoc.value = reportDoc;

    await expect(controller.runReportEdit('把风险写得更保守')).resolves.toContain('草案已生成');
    expect(controller.reportPreview.value).toBe('改写后的报告');
    expect(store.setReportDraft).not.toHaveBeenCalled();

    controller.adoptReportEdit();
    expect(store.setReportDraft).toHaveBeenCalledWith('改写后的报告');
    expect(controller.reportPreview.value).toBe('');

    controller.dispose();
    reportSub.remove();
    reportDoc.remove();
  });

  it('取消请求不会保存草案，并能识别报告修改意图', async () => {
    let signal: AbortSignal | undefined;
    mocks.streamFinancingReportEdit.mockImplementation((_payload, _onDelta, requestSignal) => {
      signal = requestSignal;
      return new Promise((_resolve, reject) => {
        requestSignal?.addEventListener('abort', () => reject(Object.assign(new Error('取消'), { name: 'AbortError' })), { once: true });
      });
    });
    const controller = useFinancingReport({
      store: store as never,
      modalOpen: reactive({ reportModal: false }),
      toast: vi.fn(),
      getActiveLedger: () => 'loans'
    });
    const pending = controller.runReportEdit('删除额度预警');
    controller.cancelReportEdit();
    await expect(pending).resolves.toContain('已取消');
    // 在报告服务 chunk 加载完成前取消时，不应再发起服务调用。
    expect(mocks.streamFinancingReportEdit).not.toHaveBeenCalled();
    expect(signal).toBeUndefined();
    expect(store.setReportDraft).not.toHaveBeenCalled();
    expect(controller.parseReportEditIntent('请把融资报告改得更保守')).toEqual({
      type: 'edit-report',
      instruction: '请把融资报告改得更保守'
    });
    expect(controller.parseReportEditIntent('未来三个月有哪些融资到期')).toBeNull();
    controller.dispose();
  });
});
