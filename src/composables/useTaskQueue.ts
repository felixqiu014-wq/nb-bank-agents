// 任务队列 · 响应式单例：面板开关 + 状态栏任务列表。
// 模块级状态（非组件实例状态），任何页面/组件调用都共享同一面板与数据。

import { computed, ref } from 'vue';
import {
  closeTaskRecord,
  deriveTasks,
  markTaskUpload,
  markTaskVisited,
  readTaskStore,
  registerTaskInstance,
  saveTaskStore,
  TARGET_TO_AGENT,
  type AgentKey,
  type TaskKind
} from '../services/tasks/task-store';

const panelOpen = ref(false);
const revision = ref(0);

function refresh(): void {
  revision.value += 1;
}

export function useTaskQueue() {
  const tasks = computed(() => {
    void revision.value; // 依赖 revision，任务变化时重算
    return deriveTasks(readTaskStore());
  });

  function open(): void {
    panelOpen.value = true;
    refresh();
  }

  function close(): void {
    panelOpen.value = false;
  }

  function toggle(): void {
    if (panelOpen.value) close();
    else open();
  }

  /** 关闭单条任务。 */
  function closeTask(key: string, kind: TaskKind, cid?: string): void {
    saveTaskStore(closeTaskRecord(readTaskStore(), key, kind, cid));
    refresh();
  }

  /** 确认审阅后注册数据实例（target → 智能体）。 */
  function registerConfirmed(target: string, confirmedAt?: string): void {
    const key = TARGET_TO_AGENT[target];
    if (!key || !confirmedAt) return;
    saveTaskStore(registerTaskInstance(readTaskStore(), key, confirmedAt));
    refresh();
  }

  /** 进入上传页：标记进行中的上传流程。 */
  function markUpload(target: string): void {
    const key = TARGET_TO_AGENT[target];
    if (!key) return;
    saveTaskStore(markTaskUpload(readTaskStore(), key));
    refresh();
  }

  /** 进入智能体页面：visitedAt + 确认实例流转 analysis。 */
  function markVisited(key: AgentKey, confirmedAt: string | null): void {
    saveTaskStore(markTaskVisited(readTaskStore(), key, confirmedAt));
    refresh();
  }

  return {
    panelOpen,
    tasks,
    open,
    close,
    toggle,
    closeTask,
    registerConfirmed,
    markUpload,
    markVisited
  };
}
