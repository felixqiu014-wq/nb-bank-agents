import { beforeEach, describe, expect, it } from 'vitest';
import {
  closeTaskRecord,
  deriveTasks,
  markTaskUpload,
  markTaskVisited,
  readTaskStore,
  registerTaskInstance,
  saveTaskStore,
  TASK_STORE_KEY,
  type AgentTaskStore
} from './task-store';

const CONFIRMED_AT = '2026-08-02T08:00:00Z';

describe('task-store · 实例注册与流转', () => {
  it('注册新确认实例为 review', () => {
    const store = registerTaskInstance({}, 'financing', CONFIRMED_AT);
    expect(store.financing.instances?.[CONFIRMED_AT]).toMatchObject({ kind: 'review' });
  });

  it('同一 confirmedAt 只注册一次，不覆盖已有记录', () => {
    let store = registerTaskInstance({}, 'financing', CONFIRMED_AT);
    const firstAt = store.financing.instances?.[CONFIRMED_AT]?.at;
    store = registerTaskInstance(store, 'financing', CONFIRMED_AT);
    expect(store.financing.instances?.[CONFIRMED_AT]?.at).toBe(firstAt);
    expect(Object.keys(store.financing.instances || {})).toHaveLength(1);
  });

  it('analyzed 时把 review 流转为 analysis', () => {
    let store = registerTaskInstance({}, 'financing', CONFIRMED_AT);
    store = registerTaskInstance(store, 'financing', CONFIRMED_AT, { analyzed: true });
    expect(store.financing.instances?.[CONFIRMED_AT]?.kind).toBe('analysis');
  });

  it('markTaskUpload 记录上传时间戳', () => {
    const store = markTaskUpload({}, 'forecast');
    expect(store.forecast.uploadAt).toBeTypeOf('number');
  });

  it('markTaskVisited 记录访问并把当前确认实例流转 analysis', () => {
    let store = registerTaskInstance({}, 'financing', CONFIRMED_AT);
    store = markTaskVisited(store, 'financing', CONFIRMED_AT);
    expect(store.financing.visitedAt).toBeTypeOf('number');
    expect(store.financing.instances?.[CONFIRMED_AT]?.kind).toBe('analysis');
  });
});

describe('task-store · 关闭任务', () => {
  it('关闭上传任务只删 uploadAt', () => {
    let store = markTaskUpload({}, 'forecast');
    store = closeTaskRecord(store, 'forecast', 'upload');
    expect(store.forecast?.uploadAt).toBeUndefined();
  });

  it('关闭实例任务删除对应 confirmedAt，无残留时删除智能体记录', () => {
    let store = registerTaskInstance({}, 'financing', CONFIRMED_AT);
    store = closeTaskRecord(store, 'financing', 'review', CONFIRMED_AT);
    expect(store.financing).toBeUndefined();
  });

  it('关闭 analysis 兜底任务删除 visitedAt', () => {
    let store = markTaskVisited({}, 'audit', null);
    store = closeTaskRecord(store, 'audit', 'analysis');
    expect(store.audit?.visitedAt).toBeUndefined();
    expect(store.audit).toBeUndefined();
  });
});

describe('task-store · 任务行推导（v2 规则）', () => {
  it('确认实例 → 审阅 50%，进入分析页流转 → 追踪 100%', () => {
    let store = registerTaskInstance({}, 'financing', CONFIRMED_AT);
    let tasks = deriveTasks(store);
    expect(tasks).toHaveLength(1);
    expect(tasks[0]).toMatchObject({ agentKey: 'financing', kind: 'review', progress: 50, stage: '审阅确认' });
    expect(tasks[0].href).toBe('/upload-review?target=financing');

    store = markTaskVisited(store, 'financing', CONFIRMED_AT);
    tasks = deriveTasks(store);
    expect(tasks[0]).toMatchObject({ kind: 'analysis', progress: 100, stage: '持续追踪' });
    expect(tasks[0].href).toBe('/financing?mode=readonly');
  });

  it('进行中的上传流程（晚于所有实例）→ 资料上传 25%', () => {
    const store = markTaskUpload({}, 'forecast');
    const tasks = deriveTasks(store);
    expect(tasks).toHaveLength(1);
    expect(tasks[0]).toMatchObject({ kind: 'upload', progress: 25, stage: '资料上传' });
    expect(tasks[0].href).toBe('/upload-review?target=forecast');
  });

  it('已有更新确认实例时不再显示过时的上传任务', () => {
    let store = registerTaskInstance({}, 'financing', CONFIRMED_AT);
    // uploadAt 早于实例 at（用过去时间模拟）
    store = { ...store, financing: { ...store.financing, uploadAt: 1 } };
    const tasks = deriveTasks(store);
    expect(tasks.filter(task => task.kind === 'upload')).toHaveLength(0);
  });

  it('仅访问过智能体页（无确认实例）→ 智能分析 75% 兜底', () => {
    const store = markTaskVisited({}, 'audit', null);
    const tasks = deriveTasks(store);
    expect(tasks).toHaveLength(1);
    expect(tasks[0]).toMatchObject({ kind: 'analysis', progress: 75, stage: '智能分析', href: '/audit?mode=readonly' });
  });

  it('按智能体注册表顺序展示', () => {
    let store = markTaskVisited({}, 'audit', null);
    store = markTaskVisited(store, 'financing', null);
    const tasks = deriveTasks(store);
    expect(tasks.map(task => task.agentKey)).toEqual(['financing', 'audit']);
  });

  it('任务链路 href：analysis 行带只读标记，upload/review 行仍指向上传审阅页', () => {
    let store = markTaskUpload({}, 'financing');
    store = registerTaskInstance(store, 'financing', CONFIRMED_AT);
    let tasks = deriveTasks(store);
    // review 行 → 上传审阅页（可继续操作）
    expect(tasks.find(task => task.kind === 'review')?.href).toBe('/upload-review?target=financing');
    // upload 行已被确认实例取代，不出现
    expect(tasks.find(task => task.kind === 'upload')).toBeUndefined();

    store = markTaskVisited(store, 'financing', CONFIRMED_AT);
    tasks = deriveTasks(store);
    // analysis 行 → Agent 页只读查看
    expect(tasks.find(task => task.kind === 'analysis')?.href).toBe('/financing?mode=readonly');
  });
});

describe('task-store · 持久化', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('saveTaskStore 后可 readTaskStore 还原', () => {
    const store = registerTaskInstance({}, 'financing', CONFIRMED_AT);
    saveTaskStore(store);
    const restored = readTaskStore();
    expect(restored.financing.instances?.[CONFIRMED_AT]?.kind).toBe('review');
  });

  it('损坏的存储内容返回空对象', () => {
    localStorage.setItem(TASK_STORE_KEY, 'not-json');
    expect(readTaskStore()).toEqual({});
  });

  it('完整链路：上传 → 确认 → 访问 → 状态栏任务推导', () => {
    let store: AgentTaskStore = markTaskUpload({}, 'financing');
    store = registerTaskInstance(store, 'financing', CONFIRMED_AT);
    store = markTaskVisited(store, 'financing', CONFIRMED_AT);
    saveTaskStore(store);
    const tasks = deriveTasks(readTaskStore());
    expect(tasks.some(task => task.kind === 'analysis' && task.progress === 100)).toBe(true);
    expect(tasks.some(task => task.kind === 'upload')).toBe(false); // 已被确认实例取代
  });
});
