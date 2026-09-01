import { beforeEach, describe, expect, it } from 'vitest';
import fixture from '../../../tests/fixtures/financing/standard-dataset.json';
import { agentData } from '../../domain/agent-data';
import { writeJson } from '../../utils/storage';
import { saveReviewDataset } from '../storage/review-dataset-store';
import { buildFinancingLedgerTabs } from './financing-ledger-template';
import { createFinancingStore } from './financing-store';
import { buildUploadedLprState, loadFinancingSession } from './financing-session';
import { createLocalFinancingRepository, financingSnapshotId } from './local-financing-repository';

describe('融资管理会话装配', () => {
  beforeEach(() => localStorage.clear());

  it('从第一套已确认数据集加载业务会话，不生成内置基线', () => {
    writeJson('bon_review_confirmed_dataset_v3_financing', fixture);
    const session = loadFinancingSession();

    expect(session.source).toBe('uploaded');
    expect(session.sourceType).toBe('review-dataset');
    expect(session.model?.ledger).toHaveLength(6); // 4 本币 + 外币贷款 1 + 进口押汇 1
    expect(session.dataset?.target).toBe('financing');
    // 独立外币表随确认数据集一并加载（示例装载 → saveReviewDataset → loadFinancingSession 正式链路等价）：
    // financingLedger 5 条（4 本币 + 1 押汇）+ forex 1 条（外币贷款 F-2026-005）
    expect(agentData.tableRecords(session.dataset, 'financingLedger')).toHaveLength(5);
    expect(agentData.tableRecords(session.dataset, 'forex')).toHaveLength(1);
  });

  it('旧快照无 forex + 新确认数据集含 forex 时读取新数据（版本优先规则，旧快照不覆盖新数据）', () => {
    // 构造旧快照：移除 forex 表，confirmedAt 早于新数据
    const oldTables = (fixture.tables || []).filter(table => table.tableId !== 'forex');
    writeJson('bon_financing_snapshot_v3', {
      target: 'financing',
      snapshotId: 'financing-old',
      revision: 1,
      confirmedAt: '2026-06-01T00:00:00.000Z',
      createdAt: '2026-06-01T00:00:00.000Z',
      data: { ...fixture, tables: oldTables, confirmedAt: '2026-06-01T00:00:00.000Z' }
    });
    // 新确认数据集（含 forex）经正式写入路径更新
    saveReviewDataset({ ...fixture, confirmedAt: '2026-08-20T00:00:00.000Z' });

    const session = loadFinancingSession();
    expect(session.source).toBe('uploaded');
    expect(agentData.tableRecords(session.dataset, 'forex')).toHaveLength(1);
    expect(session.model?.ledger).toHaveLength(6); // 4 本币 + 外币贷款 1 + 进口押汇 1
  });

  it('普通访问（无 demo 参数）预置正式 snapshot 后加载完整外币数据，外币台账可读', () => {
    // 预置正式 snapshot = 与上传确认一致的写入路径（saveReviewDataset → 确认数据 key + 快照缓存）
    saveReviewDataset(fixture);

    const session = loadFinancingSession();
    expect(session.source).toBe('uploaded');
    expect(agentData.tableRecords(session.dataset, 'financingLedger')).toHaveLength(5);
    expect(agentData.tableRecords(session.dataset, 'forex')).toHaveLength(1);

    // 外币 BI：装配到 store 后外币台账 sheet 与外币到期分布可读（无 URL 参数依赖）
    const store = createFinancingStore({
      model: session.model,
      dataset: session.dataset,
      snapshotId: session.snapshotId,
      tabs: buildFinancingLedgerTabs(),
      lpr: session.lpr,
      sourceType: session.sourceType,
      today: '2026-08-20'
    });
    expect(store.getLedger('forex').rows.length).toBeGreaterThan(0);
    const maturity = store.getMaturityDistribution();
    expect(maturity.foreignTypes?.length ?? 0).toBeGreaterThan(0);
    expect(maturity.points.some(point => point.foreign > 0)).toBe(true);
  });

  it('示例数据装载（正式 saveReviewDataset 链路）后读取会话含外币表', () => {
    // 上传审阅页「加载示例数据」确认后走 saveReviewDataset 正式写入，读取链路与正式上传一致
    saveReviewDataset(fixture);

    const session = loadFinancingSession();
    expect(session.source).toBe('uploaded');
    expect(session.sourceType).toBe('review-dataset');
    expect(agentData.tableRecords(session.dataset, 'forex')).toHaveLength(1);
  });

  it('没有确认数据或历史演示缓存时返回空态', () => {
    writeJson('bon_review_confirmed_dataset_v3_financing', {
      target: 'financing',
      __mockData: true,
      files: [{ name: 'mock-financing.xlsx' }],
      tables: [{ tableId: 'financingLedger', records: [{ loanBank: '演示银行' }] }]
    });

    const session = loadFinancingSession();

    expect(session.source).toBe('empty');
    expect(session.model).toBeNull();
    expect(session.lpr.current).toEqual({ date: '', y1: '', y5: '' });
  });

  it('LPR 辅助数据按期限和生效日归一化', () => {
    writeJson('bon_financing_lpr_v3', {
      source: 'lpr',
      rows: [
        { term: '1年期', valueText: '3.00%', effectiveDate: '2026-07-20' },
        { term: '5年期以上', valueText: '3.50%', effectiveDate: '2026-07-20' }
      ],
      documents: []
    });

    expect(buildUploadedLprState().current).toEqual({
      date: '2026-07-20',
      y1: '3.00%',
      y5: '3.50%'
    });
  });

  it('人工修订（revision/overrides）不进入底表装配（非 BI 数据源）', () => {
    // 底表：统一确认数据集（含 forex）
    saveReviewDataset({ ...fixture, confirmedAt: '2026-08-20T00:00:00.000Z' });
    // 人工修订：页面编辑态（ledgers/LPR/报告草稿），写入独立 revision key
    const repository = createLocalFinancingRepository(localStorage);
    repository.saveRevision({
      revisionId: 'revision-1',
      snapshotId: financingSnapshotId('2026-08-20T00:00:00.000Z'),
      baseRevision: 1,
      sourceConfirmedAt: '2026-08-20T00:00:00.000Z',
      changedAt: '2026-08-21T00:00:00.000Z',
      changedBy: 'test',
      reason: '人工修改',
      state: {
        ledgers: { loans: [{ __id: 'loans-1', balance: 1 }] },
        lpr: { current: { date: '2026-08-21', y1: '1.00%', y5: '1.50%' } },
        reportDraft: 'AI 修改后的报告'
      }
    });

    // BI 底表装配不被修订污染：仍是完整底表（含外币 forex），修订仅影响页面 Store 层。
    const session = loadFinancingSession();
    expect(session.source).toBe('uploaded');
    expect(agentData.tableRecords(session.dataset, 'financingLedger')).toHaveLength(5);
    expect(agentData.tableRecords(session.dataset, 'forex')).toHaveLength(1);
  });

  it('统一 key 为空时返回空态，不读旧快照 key（严格单链路）', () => {
    writeJson('bon_financing_snapshot_v3', {
      target: 'financing',
      snapshotId: 'financing-legacy',
      revision: 1,
      confirmedAt: '2026-07-01T00:00:00.000Z',
      createdAt: '2026-07-01T00:00:00.000Z',
      data: fixture
    });

    const session = loadFinancingSession();
    expect(session.source).toBe('empty');
    expect(session.model).toBeNull();
  });

  it('快照 Repository 保存后（兼容路径）不覆盖更新的统一确认数据', () => {
    const repository = createLocalFinancingRepository(localStorage);
    // 旧快照：无 forex，confirmedAt 早
    const oldTables = (fixture.tables || []).filter(
      (table: { tableId?: string }) => table.tableId !== 'forex'
    );
    repository.saveSnapshot({
      ...fixture,
      tables: oldTables,
      confirmedAt: '2026-06-01T00:00:00.000Z'
    } as Record<string, unknown>);
    // 统一确认数据：含 forex，confirmedAt 新
    saveReviewDataset({ ...fixture, confirmedAt: '2026-08-20T00:00:00.000Z' });

    const session = loadFinancingSession();
    expect(session.source).toBe('uploaded');
    expect(agentData.tableRecords(session.dataset, 'forex')).toHaveLength(1);
    expect(session.snapshotId).toBe(financingSnapshotId('2026-08-20T00:00:00.000Z'));
  });
});
