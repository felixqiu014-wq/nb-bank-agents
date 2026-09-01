// 资金预测会话装配测试：读确认数据 → 模型 / 空态 / 历史演示快照兜底。

import { beforeEach, describe, expect, it } from 'vitest';
import { writeJson } from '../../utils/storage';
import { loadForecastSession } from './forecast-session';

const FORECAST_KEY = 'bon_review_confirmed_dataset_v3_forecast';

function buildDataset(): Record<string, unknown> {
  return {
    target: 'forecast',
    confirmedAt: '2026-08-13T00:00:00.000Z',
    tables: [
      { tableId: 'bankBalance', records: [{ balanceDate: '2026-07-31', accountName: '银行存款', bookBalance: '3200000' }] },
      { tableId: 'receivablePlan', records: [] },
      { tableId: 'payablePlan', records: [] },
      { tableId: 'billAsset', records: [] },
      { tableId: 'forecastCredit', records: [] },
      { tableId: 'cashflowEvent', records: [
        { field_1: '起始可用资金', field_2: '3200000' },
        { field_1: '安全线', field_2: '2000000' },
        { field_1: '2026-08-14', field_2: '流入', field_3: '经营活动', field_4: '现销回款', field_5: '420000' }
      ] }
    ]
  };
}

describe('资金预测会话装配', () => {
  beforeEach(() => localStorage.clear());

  it('从已确认数据集加载业务会话（客户配置基准原样采用）', () => {
    writeJson(FORECAST_KEY, buildDataset());
    const session = loadForecastSession();

    expect(session.source).toBe('uploaded');
    expect(session.snapshotId).toBe('2026-08-13T00:00:00.000Z');
    expect(session.dataset?.target).toBe('forecast');
    expect(session.model).not.toBeNull();
    expect(session.model?.bankBalance).toBe(3200000);
    expect(session.model?.safeLine).toBe(2000000);
    expect(session.model?.events).toHaveLength(1);
  });

  it('没有确认数据时返回空态', () => {
    const session = loadForecastSession();
    expect(session.source).toBe('empty');
    expect(session.model).toBeNull();
    expect(session.dataset).toBeNull();
    expect(session.snapshotId).toBe('');
  });

  it('历史演示快照（__mockData）不进入业务模型，按空数据处理', () => {
    writeJson(FORECAST_KEY, {
      ...buildDataset(),
      __mockData: true,
      files: [{ name: 'mock-forecast.xlsx' }]
    });
    const session = loadForecastSession();
    expect(session.source).toBe('empty');
    expect(session.model).toBeNull();
  });

  it('非 forecast 场景的确认数据不串场', () => {
    writeJson(FORECAST_KEY, { target: 'financing', tables: [{ tableId: 'financingLedger', records: [] }] });
    const session = loadForecastSession();
    expect(session.source).toBe('empty');
  });
});
