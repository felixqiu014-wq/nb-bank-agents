// 任务队列 · 领域层：智能体任务实例的状态模型（迁移自 v2 scripts/agent-nav.js）。
// 状态 = 数据实例（按智能体 + confirmedAt 标识），流转：upload → review → analysis。
// 纯函数 + localStorage 持久化，不依赖 Vue / DOM，可直接单元测试。

import { AGENT_DISPLAY_NAMES } from '../../domain/agent-identity';

export type AgentKey = 'financing' | 'forecast' | 'analysis' | 'audit' | 'reimburse' | 'bill';
export type TaskKind = 'upload' | 'review' | 'analysis';

/** 已确认数据实例：审阅中 → 进入分析页后流转为 analysis。 */
export interface TaskInstanceRecord {
  kind: 'review' | 'analysis';
  at: number;
}

/** 单个智能体的任务记录。 */
export interface AgentTaskRecord {
  /** 进行中的上传流程（进入上传页未确认）时间戳。 */
  uploadAt?: number;
  /** 访问过智能体页面（分析兜底用）时间戳。 */
  visitedAt?: number;
  /** 已确认数据实例，key = confirmedAt（数据实例唯一标识）。 */
  instances?: Record<string, TaskInstanceRecord>;
}

export type AgentTaskStore = Record<string, AgentTaskRecord>;

/** 状态栏展示的任务行。 */
export interface TaskRow {
  agentKey: AgentKey;
  kind: TaskKind;
  cid?: string;
  label: string;
  href: string;
  progress: number;
  stage: string;
}

/** 智能体注册表：顺序即状态栏展示顺序。 */
export interface TaskAgentMeta {
  key: AgentKey;
  label: string;
  href: string;
  icon: string;
}

export const TASK_AGENTS: TaskAgentMeta[] = [
  { key: 'financing', label: AGENT_DISPLAY_NAMES.financing, href: '/financing', icon: '融' },
  { key: 'forecast', label: AGENT_DISPLAY_NAMES.forecast, href: '/forecast', icon: '测' },
  { key: 'analysis', label: AGENT_DISPLAY_NAMES.analysis, href: '/analysis', icon: '析' },
  { key: 'audit', label: AGENT_DISPLAY_NAMES.audit, href: '/audit', icon: '审' },
  { key: 'reimburse', label: AGENT_DISPLAY_NAMES.reimburse, href: '/reimburse', icon: '票' },
  { key: 'bill', label: AGENT_DISPLAY_NAMES.bill, href: '/bill', icon: '据' }
];

export const TARGET_TO_AGENT: Record<string, AgentKey> = {
  financing: 'financing',
  forecast: 'forecast',
  analysis: 'analysis',
  audit: 'audit',
  reimburse: 'reimburse',
  bill: 'bill'
};

export const TASK_STORE_KEY = 'agentNavState_v1';

/* ---------- 持久化 ---------- */

export function readTaskStore(storage: Storage = window.localStorage): AgentTaskStore {
  try {
    const raw = storage.getItem(TASK_STORE_KEY);
    if (!raw) return {};
    const value: unknown = JSON.parse(raw);
    if (typeof value !== 'object' || value === null || Array.isArray(value)) return {};
    return value as AgentTaskStore;
  } catch {
    return {};
  }
}

export function saveTaskStore(store: AgentTaskStore, storage: Storage = window.localStorage): void {
  try {
    storage.setItem(TASK_STORE_KEY, JSON.stringify(store));
  } catch { /* 存储不可用时仅保留内存态 */ }
}

/* ---------- 实例注册与流转（纯函数，返回新 store） ---------- */

/** 同一 confirmedAt 只注册一次；analyzed 时从 review 流转为 analysis。 */
export function registerTaskInstance(
  store: AgentTaskStore,
  key: string,
  confirmedAt: string,
  { analyzed = false } = {}
): AgentTaskStore {
  if (!confirmedAt || !key) return store;
  const next: AgentTaskStore = { ...store };
  const rec: AgentTaskRecord = { ...(next[key] || {}) };
  rec.instances = { ...(rec.instances || {}) };
  if (!rec.instances[confirmedAt]) {
    rec.instances[confirmedAt] = { kind: analyzed ? 'analysis' : 'review', at: Date.now() };
  } else if (analyzed && rec.instances[confirmedAt].kind !== 'analysis') {
    rec.instances[confirmedAt] = { ...rec.instances[confirmedAt], kind: 'analysis' };
  }
  next[key] = rec;
  return next;
}

/** 进入上传页：刷新进行中的上传流程时间戳。 */
export function markTaskUpload(store: AgentTaskStore, key: string): AgentTaskStore {
  if (!key) return store;
  const next: AgentTaskStore = { ...store };
  next[key] = { ...(next[key] || {}), uploadAt: Date.now() };
  return next;
}

/** 访问智能体页面：记录 visitedAt，并把当前确认数据实例流转为 analysis。 */
export function markTaskVisited(
  store: AgentTaskStore,
  key: string,
  confirmedAt: string | null
): AgentTaskStore {
  if (!key) return store;
  let next: AgentTaskStore = { ...store };
  const rec: AgentTaskRecord = { ...(next[key] || {}) };
  rec.visitedAt = Date.now();
  next[key] = rec;
  if (confirmedAt) next = registerTaskInstance(next, key, confirmedAt, { analyzed: true });
  return next;
}

/** 关闭任务：上传任务删 uploadAt；实例任务删对应 confirmedAt；无残留时删除整个智能体记录。 */
export function closeTaskRecord(
  store: AgentTaskStore,
  key: string,
  kind: TaskKind,
  cid?: string
): AgentTaskStore {
  const next: AgentTaskStore = { ...store };
  const rec = next[key];
  if (!rec) return next;
  const record: AgentTaskRecord = { ...rec };
  if (kind === 'upload') {
    delete record.uploadAt;
  } else if (cid && record.instances) {
    const instances = { ...record.instances };
    delete instances[cid];
    record.instances = Object.keys(instances).length ? instances : undefined;
  } else {
    delete record.visitedAt;
  }
  if (!record.uploadAt && !record.visitedAt && !record.instances) delete next[key];
  else next[key] = record;
  return next;
}

/* ---------- 任务行推导（复刻 v2 renderPanel 规则） ---------- */

function shortTime(iso: string): string {
  try {
    const d = new Date(iso);
    const p = (n: number): string => String(n).padStart(2, '0');
    return `${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
  } catch {
    return '';
  }
}

/** 上传审阅页入口（未确认的进行中流程）。 */
function uploadHref(agentKey: AgentKey): string {
  return `/upload-review?target=${agentKey}`;
}

export function deriveTasks(store: AgentTaskStore): TaskRow[] {
  const tasks: TaskRow[] = [];
  TASK_AGENTS.forEach(agent => {
    const rec = store[agent.key];
    if (!rec) return;
    const entries = Object.entries(rec.instances || {})
      .sort((a, b) => (a[0] < b[0] ? 1 : -1)); // 新的在前
    const hasInstance = entries.length > 0;

    // 上传任务：仅当存在晚于所有实例的进行中上传流程
    const latestInstanceAt = entries.length
      ? Math.max(...entries.map(([, inst]) => inst.at))
      : 0;
    if (rec.uploadAt && (!hasInstance || rec.uploadAt > latestInstanceAt)) {
      tasks.push({
        agentKey: agent.key,
        kind: 'upload',
        label: `${agent.label} · 上传`,
        href: uploadHref(agent.key),
        progress: 25,
        stage: '资料上传'
      });
    }

    // 数据实例任务：每份确认数据一行，审阅 → 分析流转
    entries.forEach(([cid, inst]) => {
      const time = shortTime(cid);
      if (inst.kind === 'analysis') {
        tasks.push({
          agentKey: agent.key,
          kind: 'analysis',
          cid,
          label: `${agent.label} · 分析${time ? ` ${time}` : ''}`,
          // 任务链路进入 = 只读查看分析结果
          href: `${agent.href}?mode=readonly`,
          progress: 100,
          stage: '持续追踪'
        });
      } else {
        tasks.push({
          agentKey: agent.key,
          kind: 'review',
          cid,
          label: `${agent.label} · 审阅${time ? ` ${time}` : ''}`,
          href: uploadHref(agent.key),
          progress: 50,
          stage: '审阅确认'
        });
      }
    });

    // 兜底：访问过智能体页面但无确认实例（如仅演示数据）→ 固定 75%，不冒充持续追踪
    if (!hasInstance && rec.visitedAt) {
      tasks.push({
        agentKey: agent.key,
        kind: 'analysis',
        label: `${agent.label} · 分析`,
        // 任务链路进入 = 只读查看分析结果
        href: `${agent.href}?mode=readonly`,
        progress: 75,
        stage: '智能分析'
      });
    }
  });
  return tasks;
}
