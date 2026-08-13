import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  chatWithFastGPT: vi.fn(),
  loadFastGPTConfig: vi.fn()
}));

vi.mock('../fastgpt/chat.service', () => ({ chatWithFastGPT: mocks.chatWithFastGPT }));
vi.mock('../fastgpt/config-loader', () => ({ loadFastGPTConfig: mocks.loadFastGPTConfig }));

import { streamFinancingReportEdit } from './financing-report-edit';

const context = {
  source: 'financing-dashboard' as const,
  dataSource: 'review-dataset' as const,
  snapshotId: 'snapshot-1',
  confirmedAt: '2026-08-01',
  activeLedger: 'loans',
  kpis: { totalOutstanding: 100, weightedCostRate: 3.5, totalCredit: 200, currentMonthDue: 10 },
  alerts: { principal: 10, interest: 1, other: 0 },
  credit: { count: 1, total: 200, used: 100, remain: 100 },
  lpr: { date: '2026-08-01', y1: '3.10%', y5: '3.60%' },
  bankExposure: [],
  ledgers: {}
};

describe('融资报告 AI 改写', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.loadFastGPTConfig.mockReturnValue({
      baseUrl: 'https://fastgpt.test',
      apiKey: 'secret',
      appId: 'financing-app',
      path: '/chat'
    });
    mocks.chatWithFastGPT.mockResolvedValue({ answer: '改写后的报告', raw: null });
  });

  it('将报告、修改指令和融资上下文交给 AI，并通过回调返回草案', async () => {
    const controller = new AbortController();
    const onDelta = vi.fn();
    await expect(streamFinancingReportEdit({
      instruction: '把利率风险写得更保守，并保留所有数字',
      report: '当前存量融资 100 万元。',
      context
    }, onDelta, controller.signal)).resolves.toBe('改写后的报告');

    expect(mocks.chatWithFastGPT).toHaveBeenCalledWith(expect.objectContaining({
      signal: controller.signal,
      onText: onDelta,
      stream: true,
      detail: true,
      text: expect.stringContaining('把利率风险写得更保守')
    }));
  });

  it('缺少报告或工作流配置时不发起 AI 请求', async () => {
    await expect(streamFinancingReportEdit({ instruction: '修改', report: '', context })).rejects.toThrow(
      '当前没有可修改的融资报告'
    );
    expect(mocks.chatWithFastGPT).not.toHaveBeenCalled();

    mocks.loadFastGPTConfig.mockReturnValue({ baseUrl: '/api', apiKey: 'proxy', appId: '' });
    await expect(streamFinancingReportEdit({ instruction: '修改', report: '报告', context })).rejects.toThrow(
      '融资报告 AI 工作流未配置'
    );
  });
});
