import { createRouter, createWebHashHistory, type RouteRecordRaw } from 'vue-router';
import { useTaskQueue } from '../composables/useTaskQueue';
import { loadReviewDataset } from '../services/storage/review-dataset-store';
import type { AgentKey } from '../services/tasks/task-store';

const routes: RouteRecordRaw[] = [
  { path: '/', name: 'home', component: () => import('../views/HomeView.vue') },
  { path: '/ai-config', name: 'ai-config', component: () => import('../views/AiConfigView.vue') },
  { path: '/financing', name: 'financing', component: () => import('../views/FinancingView.vue') },
  { path: '/forecast', name: 'forecast', component: () => import('../views/ForecastView.vue') },
  { path: '/analysis', name: 'analysis', component: () => import('../views/AnalysisView.vue') },
  { path: '/audit', name: 'audit', component: () => import('../views/AuditView.vue') },
  {
    path: '/reimburse',
    name: 'reimburse',
    component: () => import('../views/MigrationPlaceholderView.vue'),
    meta: { title: '发票报销', source: '发票报销.html' }
  },
  { path: '/upload-review', name: 'upload-review', component: () => import('../views/UploadReviewView.vue') },
  // 未匹配路径（含旧书签 /#/task-queue 等）统一回首页。
  { path: '/:pathMatch(.*)*', redirect: '/' }
];

/** 智能体页面路由 → 任务 agentKey。 */
const AGENT_ROUTES: Record<string, AgentKey> = {
  financing: 'financing',
  forecast: 'forecast',
  analysis: 'analysis',
  audit: 'audit',
  reimburse: 'reimburse'
};

const router = createRouter({
  history: createWebHashHistory(),
  routes,
  scrollBehavior: () => ({ top: 0 })
});

// 任务跟踪：上传页标记进行中流程；智能体页面标记访问并流转确认实例为 analysis。
router.afterEach(to => {
  const routeName = typeof to.name === 'string' ? to.name : '';
  const { markUpload, markVisited } = useTaskQueue();
  if (routeName === 'upload-review') {
    const target = String(to.query.target || '');
    if (target) markUpload(target);
    return;
  }
  if (routeName && AGENT_ROUTES[routeName]) {
    const key = AGENT_ROUTES[routeName];
    const confirmedAt = loadReviewDataset(key)?.confirmedAt || null;
    markVisited(key, confirmedAt);
  }
});

export default router;
