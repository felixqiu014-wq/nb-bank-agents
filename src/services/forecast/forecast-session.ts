// 资金预测应用层：把上传确认数据装配成页面可消费的会话输入（对齐票据/付款/融资 session 定位）。

import { agentData } from '../../domain/agent-data';
import { loadReviewDataset } from '../storage/review-dataset-store';
import type {
  ForecastDataSource,
  ForecastModel,
  ForecastSessionInputs
} from './forecast-types';

/** 读取当前确认快照并装配业务模型；历史演示快照只作为无数据处理，不进入业务模型。 */
export function loadForecastSession(): ForecastSessionInputs {
  const persisted = loadReviewDataset('forecast') as (Record<string, unknown> & { confirmedAt?: string }) | null;
  const dataset = persisted && agentData.isSyntheticDataset(persisted) ? null : persisted;
  const model = dataset ? (agentData.buildForecastModel(dataset) as ForecastModel | null) : null;
  const source: ForecastDataSource = model ? 'uploaded' : 'empty';
  return {
    snapshotId: String(persisted?.confirmedAt || ''),
    dataset,
    model,
    source
  };
}

export type { ForecastDataSource, ForecastSessionInputs };
