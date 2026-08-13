<template>
  <Teleport to="body">
    <div
      v-if="panelOpen"
      class="agent-status-panel"
      :class="{ show: panelOpen }"
      role="dialog"
      aria-label="智能体状态栏"
      @click.self="close"
    >
      <header class="agent-status-head">
        <h3>智能体状态</h3>
        <button type="button" class="agent-status-close" aria-label="关闭状态栏" @click="close">×</button>
      </header>
      <div class="agent-status-list">
        <div
          v-for="task in tasks"
          :key="`${task.agentKey}-${task.kind}-${task.cid || ''}`"
          class="agent-status-row"
          role="button"
          tabindex="0"
          @click="go(task.href)"
          @keydown.enter="go(task.href)"
        >
          <span class="as-icon">{{ iconOf(task.agentKey) }}</span>
          <div class="as-main">
            <span class="as-name">{{ task.label }}</span>
            <span class="as-bar"><i :style="{ width: task.progress + '%' }"></i></span>
            <span class="as-stage">{{ task.stage }} {{ task.progress }}%</span>
          </div>
          <button
            type="button"
            class="as-close"
            :title="`关闭 ${task.label}`"
            :aria-label="`关闭 ${task.label}`"
            @click.stop="closeTask(task.agentKey, task.kind, task.cid)"
          >×</button>
        </div>
      </div>
      <div v-if="!tasks.length" class="agent-status-empty">
        暂无智能体任务<br>上传资料或进入智能体后，这里会显示任务进度
      </div>
    </div>
  </Teleport>
</template>

<script setup lang="ts">
import { useRouter } from 'vue-router';
import { useTaskQueue } from '../composables/useTaskQueue';
import { TASK_AGENTS } from '../services/tasks/task-store';

const router = useRouter();
const { panelOpen, tasks, close, closeTask } = useTaskQueue();

function iconOf(agentKey: string): string {
  return TASK_AGENTS.find(agent => agent.key === agentKey)?.icon || '·';
}

function go(href: string): void {
  close();
  router.push(href);
}
</script>

<style scoped>
.agent-status-panel {
  position: fixed;
  left: 96px;
  top: 50%;
  transform: translateY(-50%) translateX(-10px);
  width: 300px;
  max-height: 72vh;
  overflow-y: auto;
  background: var(--paper-1, #fff);
  border: 1px solid var(--line, #e4e1dc);
  border-radius: 10px;
  box-shadow: 0 24px 60px -24px rgba(42, 36, 28, .35);
  z-index: var(--z-popover);
  opacity: 0;
  pointer-events: none;
  transition: opacity .22s var(--expo, cubic-bezier(.22, 1, .36, 1)), transform .22s var(--expo, cubic-bezier(.22, 1, .36, 1));
}
.agent-status-panel.show {
  opacity: 1;
  pointer-events: auto;
  transform: translateY(-50%) translateX(0);
}
.agent-status-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 14px 16px;
  border-bottom: 1px solid var(--line, #e4e1dc);
}
.agent-status-head h3 { margin: 0; font-family: var(--serif, serif); font-size: 15px; }
.agent-status-close {
  border: 0;
  background: transparent;
  font-size: 18px;
  line-height: 1;
  color: var(--ink-mute, #707684);
  cursor: pointer;
  transition: color .2s var(--expo, cubic-bezier(.22, 1, .36, 1));
}
.agent-status-close:hover { color: var(--risk, #f24b44); }
.agent-status-list { padding: 8px; display: grid; gap: 6px; }
.agent-status-empty {
  padding: 28px 16px;
  text-align: center;
  color: var(--ink-mute, #707684);
  font-size: 12px;
  line-height: 1.9;
}
.agent-status-row {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 10px 12px;
  border: 1px solid var(--line, #e4e1dc);
  border-radius: 6px;
  cursor: pointer;
  transition: border-color .2s var(--expo, cubic-bezier(.22, 1, .36, 1)), transform .2s var(--expo, cubic-bezier(.22, 1, .36, 1));
}
.agent-status-row:hover { border-color: var(--line-gold, #e8b46e); transform: translateY(-1px); }
.as-icon {
  width: 34px;
  height: 34px;
  flex: 0 0 auto;
  display: grid;
  place-items: center;
  border-radius: 50%;
  background: var(--paper-2, #f1efe9);
  border: 1px solid var(--line-gold, #e8b46e);
  font-family: var(--serif, serif);
  font-size: 15px;
  color: var(--ink, #222735);
}
.as-main { flex: 1; min-width: 0; display: grid; gap: 5px; }
.as-name { font-size: 12px; color: var(--ink, #222735); }
.as-bar {
  display: block;
  height: 4px;
  border-radius: 2px;
  background: rgba(42, 36, 28, .08);
  overflow: hidden;
}
.as-bar i {
  display: block;
  height: 100%;
  background: linear-gradient(90deg, var(--gold, #ff8503), var(--brand, #ff8503));
  border-radius: 2px;
  transition: width .5s var(--expo, cubic-bezier(.22, 1, .36, 1));
}
.as-stage { font-size: 10px; color: var(--gold, #ff8503); letter-spacing: .06em; }
.as-close {
  flex: 0 0 auto;
  width: 22px;
  height: 22px;
  border: 0;
  border-radius: 50%;
  background: transparent;
  color: var(--ink-mute, #707684);
  font-size: 15px;
  line-height: 1;
  cursor: pointer;
  transition: color .2s var(--expo, cubic-bezier(.22, 1, .36, 1)), background .2s var(--expo, cubic-bezier(.22, 1, .36, 1));
}
.as-close:hover { color: var(--risk, #f24b44); background: rgba(242, 75, 68, .08); }
</style>
