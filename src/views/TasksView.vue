<template>
  <div class="platform-page">
    <PlatformRail active="tasks" />
    <main id="main-content" class="platform-main">
      <PlatformHeader title="我的任务" subtitle="查看分析中、待确认和已完成的 Agent 任务" />

      <section class="platform-section task-page-section">
        <div class="platform-section-head task-page-head">
          <div>
            <div class="task-page-title"><h2>任务记录</h2><span class="task-count">{{ filteredTasks.length }} 条记录</span></div>
            <p>按最近更新时间排列，打开任意记录查看完整结果。</p>
          </div>
          <div class="task-page-controls">
            <div class="task-page-filters" role="search" aria-label="任务列表筛选">
              <UiSelect v-model="taskCategory" label="分类" aria-label="按分类筛选任务" :width="132" :options="taskCategoryOptions" />
              <UiSelect v-model="taskStatus" label="处理状态" aria-label="按处理状态筛选任务" :width="144" :options="taskStatusOptions" />
            </div>
          </div>
        </div>

        <div v-if="filteredTasks.length" class="task-category-list">
          <section v-for="group in taskGroups" :key="group.category" class="task-category-section" :aria-label="`${group.category}任务`">
            <div class="platform-section-head task-category-head"><div><h3>{{ group.category }}</h3></div><span>{{ group.tasks.length }} 条任务</span></div>
            <div v-if="group.tasks.length" class="task-list">
              <article v-for="task in group.tasks" :key="task.taskId" class="task-row task-record" :class="{ 'is-selected': selectedTaskId === task.taskId }">
                <button class="task-record-summary" type="button" @click="openDetail(task.taskId)">
                  <span class="task-record-agent">{{ task.agentName }}</span>
                  <strong>{{ task.result?.title || `${task.agentName}任务结果` }}</strong>
                  <span class="task-record-meta">{{ task.stage }} · {{ task.owner }} · 更新于 {{ formatTime(task.updatedAt) }}</span>
                  <span v-if="task.status === 'running'" class="task-progress" :aria-label="`分析进度 ${task.progress}%`">
                    <span class="task-progress-label"><span>分析进度</span><strong>{{ task.progress }}%</strong></span>
                    <span class="task-progress-track" role="progressbar" :aria-valuenow="task.progress" aria-valuemin="0" aria-valuemax="100"><i :style="{ width: `${task.progress}%` }"></i></span>
                  </span>
                </button>
                <span class="task-status" :class="{ done: task.status === 'completed', running: task.status === 'running' }">{{ statusLabel(task.status) }}</span>
                <div class="task-record-actions">
                  <UiButton size="sm" @click="openDetail(task.taskId)">查看详情</UiButton>
                  <UiButton v-if="task.status === 'awaiting_confirmation'" variant="primary" size="sm" @click="confirmTask(task.taskId)">确认结果</UiButton>
                </div>
              </article>
            </div>
            <div v-else class="task-category-empty">当前筛选条件下暂无任务</div>
          </section>
        </div>
        <div v-else class="empty-state">{{ tasks.length ? '当前筛选条件下暂无任务记录' : '暂无任务记录' }}</div>
      </section>
    </main>

    <div v-if="selectedTask" class="task-detail-layer" role="presentation" @click.self="closeDetail">
      <aside class="task-detail-panel" role="dialog" aria-modal="true" aria-labelledby="task-detail-title">
        <header class="task-detail-head">
          <div>
            <span class="task-detail-kicker">任务详情</span>
            <h2 id="task-detail-title">{{ selectedTask.agentName }}</h2>
            <p>{{ selectedAgent?.category || 'Agent 任务' }}</p>
          </div>
          <button class="task-detail-close" type="button" aria-label="关闭任务详情" @click="closeDetail">×</button>
        </header>

        <div class="task-detail-body">
          <section class="task-detail-statusbar">
            <div>
              <span class="task-detail-label">当前状态</span>
            <strong :class="{ done: selectedTask.status === 'completed', running: selectedTask.status === 'running' }">{{ statusLabel(selectedTask.status) }}</strong>
            </div>
            <span v-if="selectedTask.status === 'awaiting_confirmation'" class="task-detail-status-note">需要你确认后归档</span>
            <span v-else-if="selectedTask.status === 'running'" class="task-detail-status-note is-running">分析进度 {{ selectedTask.progress }}%</span>
            <span v-else-if="selectedTask.status === 'completed'" class="task-detail-status-note is-done">结果已确认</span>
          </section>

          <section v-if="selectedTask.status === 'running'" class="task-detail-progress" aria-label="分析进度">
            <div><span>分析进度</span><strong>{{ selectedTask.progress }}%</strong></div>
            <span class="task-progress-track" role="progressbar" :aria-valuenow="selectedTask.progress" aria-valuemin="0" aria-valuemax="100"><i :style="{ width: `${selectedTask.progress}%` }"></i></span>
          </section>

          <section class="task-detail-facts" aria-label="任务信息">
            <div><span>任务阶段</span><strong>{{ selectedTask.stage }}</strong></div>
            <div><span>发起人</span><strong>{{ selectedTask.owner }}</strong></div>
            <div><span>所属部门</span><strong>{{ departmentName }}</strong></div>
            <div><span>开始时间</span><strong>{{ formatDateTime(selectedTask.startedAt) }}</strong></div>
            <div><span>最近更新</span><strong>{{ formatDateTime(selectedTask.updatedAt) }}</strong></div>
            <div><span>任务编号</span><strong>{{ selectedTask.taskId }}</strong></div>
          </section>

          <section class="task-result-section">
            <div class="task-detail-section-head">
              <div><span class="task-detail-label">本次处理结果</span><h3>{{ selectedTask.result?.title || '结果尚未生成' }}</h3></div>
              <span v-if="selectedTask.result" class="task-result-state">{{ resultStatusLabel }}</span>
            </div>
            <p v-if="selectedTask.result" class="task-result-summary">{{ selectedTask.result.summary }}</p>
            <div v-if="selectedTask.result?.highlights.length" class="task-highlight-list">
              <div v-for="(highlight, index) in selectedTask.result.highlights" :key="highlight" class="task-highlight">
                <span>{{ String(index + 1).padStart(2, '0') }}</span>
                <strong>{{ highlight }}</strong>
              </div>
            </div>
            <div v-else class="task-result-empty">当前记录还没有可展示的结果内容。</div>
          </section>

          <section v-if="selectedTask.result" class="task-result-meta">
            <span>结果生成于 {{ formatDateTime(selectedTask.result.generatedAt) }}</span>
            <span>{{ selectedTask.result.requiresConfirmation ? '需人工确认' : '无需人工确认' }}</span>
          </section>
        </div>

        <footer class="task-detail-foot">
          <UiButton @click="closeDetail">关闭</UiButton>
          <UiButton v-if="selectedTask.status === 'awaiting_confirmation'" variant="primary" @click="confirmTask(selectedTask.taskId)">确认结果</UiButton>
          <UiButton v-else variant="secondary" @click="openAgent(selectedTask.agentKey)">查看结果</UiButton>
        </footer>
      </aside>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';
import { useRouter } from 'vue-router';
import PlatformHeader from '../components/PlatformHeader.vue';
import PlatformRail from '../components/PlatformRail.vue';
import UiButton from '../components/ui/UiButton.vue';
import UiSelect from '../components/ui/UiSelect.vue';
import { useAgentPlatform } from '../composables/useAgentPlatform';
import type { TaskRunStatus } from '../domain/agent-platform';
import { AGENT_CATEGORY_BY_KEY, AGENT_CATEGORY_ORDER } from '../domain/agent-identity';

const router = useRouter();
const { tasks, agents, departments, confirmTask } = useAgentPlatform();
const selectedTaskId = ref<string | null>(null);
const taskCategory = ref('');
const taskStatus = ref('');
const selectedTask = computed(() => tasks.value.find(task => task.taskId === selectedTaskId.value) || null);
const selectedAgent = computed(() => selectedTask.value ? agents.value.find(agent => agent.key === selectedTask.value?.agentKey) : null);
const departmentName = computed(() => departments.value.find(department => department.departmentId === selectedTask.value?.departmentId)?.name || '未指定部门');
const resultStatusLabel = computed(() => selectedTask.value?.result?.status === 'confirmed' ? '已确认' : selectedTask.value?.result?.status === 'failed' ? '处理失败' : '待确认');
const taskCategoryOptions = computed(() => [
  { value: '', label: '全部分类' },
  ...AGENT_CATEGORY_ORDER.map(category => ({ value: category, label: category }))
]);
const taskStatusOptions = computed(() => {
  const statusOrder: TaskRunStatus[] = ['queued', 'running', 'awaiting_confirmation', 'completed', 'failed'];
  return [
    { value: '', label: '全部处理状态' },
    ...statusOrder.map(status => ({ value: status, label: statusLabel(status) }))
  ];
});
const filteredTasks = computed(() => tasks.value.filter(task => (!taskCategory.value || AGENT_CATEGORY_BY_KEY[task.agentKey] === taskCategory.value)
  && (!taskStatus.value || task.status === taskStatus.value)));
const taskGroups = computed(() => AGENT_CATEGORY_ORDER
  .map(category => ({ category, tasks: filteredTasks.value.filter(task => AGENT_CATEGORY_BY_KEY[task.agentKey] === category) })));

function openDetail(taskId: string): void { selectedTaskId.value = taskId; }
function closeDetail(): void { selectedTaskId.value = null; }
function formatTime(value: string): string { return new Date(value).toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }); }
function formatDateTime(value: string): string { return new Date(value).toLocaleString('zh-CN', { year: 'numeric', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }); }
function statusLabel(status: TaskRunStatus): string { return ({ queued: '排队中', running: '分析中', awaiting_confirmation: '待确认', completed: '已完成', failed: '失败' } as Record<TaskRunStatus, string>)[status]; }
function openAgent(key: string): void {
  const agent = agents.value.find(item => item.key === key);
  if (!agent?.route) return;
  // 任务列表进入 = 只读查看分析结果；新建任务请从「我的 Agent」进入。
  if (typeof agent.route === 'object' && 'name' in agent.route) {
    router.push({ name: agent.route.name, params: agent.route.params, query: { ...agent.route.query, mode: 'readonly' } });
  } else {
    router.push(agent.route);
  }
}
</script>

<style scoped>
.task-page-head { align-items: flex-end; margin-bottom: 24px; }
.task-page-title { display: flex; align-items: baseline; gap: 10px; }
.task-page-controls, .task-page-filters { display: flex; align-items: flex-end; gap: 12px; }
.task-page-controls { gap: 18px; }
</style>
