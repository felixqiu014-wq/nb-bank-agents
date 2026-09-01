import { createRouter, createWebHashHistory, type RouteRecordRaw } from 'vue-router';
import { useTaskQueue } from '../composables/useTaskQueue';
import { loadReviewDataset } from '../services/storage/review-dataset-store';
import type { AgentKey } from '../services/tasks/task-store';
import { loadDirectoryUsers, PLATFORM_STORAGE_KEYS, ROLE_USERS, type PlatformRole } from '../domain/agent-platform';

const routes: RouteRecordRaw[] = [
  { path: '/', name: 'home', component: () => import('../views/HomeView.vue') },
  { path: '/tasks', name: 'tasks', component: () => import('../views/TasksView.vue') },
  { path: '/department', name: 'department', component: () => import('../views/DepartmentView.vue') },
  { path: '/operator', name: 'operator', component: () => import('../views/OperatorView.vue') },
  { path: '/platform', name: 'platform', component: () => import('../views/PlatformAdminView.vue') },
  { path: '/ai-config', name: 'ai-config', component: () => import('../views/AiConfigView.vue') },
  { path: '/knowledge-preview', name: 'knowledge-preview', component: () => import('../views/KnowledgePreviewView.vue') },
  { path: '/financing', name: 'financing', component: () => import('../views/FinancingView.vue') },
  { path: '/bill', name: 'bill', component: () => import('../views/BillView.vue') },
  { path: '/forecast', name: 'forecast', component: () => import('../views/ForecastView.vue') },
  { path: '/analysis', name: 'analysis', component: () => import('../views/AnalysisView.vue') },
  { path: '/audit', name: 'audit', component: () => import('../views/AuditView.vue') },
  { path: '/treasury-check', name: 'treasury-check', component: () => import('../views/TreasuryCheckView.vue') },
  {
    path: '/reimburse',
    name: 'reimburse',
    component: () => import('../views/ReimburseView.vue'),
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
  reimburse: 'reimburse',
  bill: 'bill'
};

const router = createRouter({
  history: createWebHashHistory(),
  routes,
  scrollBehavior: () => ({ top: 0 })
});

const BUSINESS_ROUTE_NAMES = new Set(['home', 'tasks', 'department', 'platform', 'ai-config', 'knowledge-preview', 'financing', 'bill', 'forecast', 'analysis', 'audit', 'reimburse', 'treasury-check', 'upload-review']);

function currentPlatformRole(): PlatformRole {
  const value = window.localStorage.getItem(PLATFORM_STORAGE_KEYS.role);
  return value === 'business' || value === 'department_admin' || value === 'operator' || value === 'super_admin'
    ? value
    : 'department_admin';
}

function currentUserAccess(): { departmentAdmin: boolean; agentOps: boolean } {
  const role = currentPlatformRole();
  const roleUser = ROLE_USERS[role];
  const directoryUser = loadDirectoryUsers().find(user => user.userId === roleUser.userId);
  return {
    departmentAdmin: role === 'department_admin' || role === 'super_admin' || Boolean(directoryUser?.departmentAdminGranted),
    agentOps: role === 'operator' || role === 'super_admin' || Boolean(directoryUser?.agentOpsGranted)
  };
}

router.beforeEach(to => {
  const role = currentPlatformRole();
  const access = currentUserAccess();
  const routeName = typeof to.name === 'string' ? to.name : '';
  if (role === 'operator' && !['operator', 'ai-config', 'knowledge-preview'].includes(routeName)) return { name: 'operator' };
  if (role === 'department_admin') {
    if (routeName === 'department') return true;
    if (routeName === 'operator' && access.agentOps) return true;
    if (access.agentOps && ['ai-config', 'knowledge-preview'].includes(routeName)) return true;
    return { name: 'department' };
  }
  if (role === 'super_admin' && !['platform', 'operator', 'ai-config', 'knowledge-preview'].includes(routeName)) return { name: 'platform' };
  if (routeName === 'operator' && !access.agentOps) return { name: 'home' };
  if (['ai-config', 'knowledge-preview'].includes(routeName) && !access.agentOps) return { name: 'home' };
  if (routeName === 'department' && !access.departmentAdmin) return { name: 'home' };
  if (routeName === 'platform' && role !== 'super_admin') return { name: 'home' };
  if (routeName && !BUSINESS_ROUTE_NAMES.has(routeName) && routeName !== 'operator') return { name: 'home' };
  return true;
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
