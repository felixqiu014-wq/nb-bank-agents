import type { RouteLocationRaw } from 'vue-router';
import { AGENT_CATEGORY_BY_KEY, AGENT_DISPLAY_NAMES } from './agent-identity';

export type PlatformRole = 'business' | 'department_admin' | 'operator' | 'super_admin';
export type AgentTemplate = 'task' | 'review' | 'dashboard' | 'chat';
export type AgentStatus = 'draft' | 'testing' | 'pending-release' | 'published' | 'disabled';
export type TaskRunStatus = 'queued' | 'running' | 'awaiting_confirmation' | 'completed' | 'failed';

export interface AgentCapability {
  key: string;
  name: string;
  description: string;
}

export interface AgentManifest {
  key: string;
  name: string;
  shortDescription: string;
  description: string;
  category: string;
  mark: string;
  template: AgentTemplate;
  route: RouteLocationRaw;
  status: AgentStatus;
  version: string;
  owner: string;
  capabilities: AgentCapability[];
  tags: string[];
  requiresUpload: boolean;
  needsConfirmation: boolean;
}

export interface AgentResult {
  taskId: string;
  agentKey: string;
  status: 'draft' | 'ready' | 'confirmed' | 'failed';
  title: string;
  summary: string;
  highlights: string[];
  generatedAt: string;
  requiresConfirmation: boolean;
}

export interface TaskRun {
  taskId: string;
  agentKey: string;
  agentName: string;
  status: TaskRunStatus;
  startedAt: string;
  updatedAt: string;
  progress: number;
  stage: string;
  result?: AgentResult;
  owner: string;
  departmentId: string;
}

export const MOCK_TASKS: TaskRun[] = [
  {
    taskId: 'mock-task-financing-analysis',
    agentKey: 'financing',
    agentName: AGENT_DISPLAY_NAMES.financing,
    status: 'running',
    startedAt: '2026-08-20T09:18:00+08:00',
    updatedAt: '2026-08-20T09:26:00+08:00',
    progress: 68,
    stage: '智能分析',
    owner: '李四',
    departmentId: 'finance'
  },
  {
    taskId: 'mock-task-forecast-analysis',
    agentKey: 'forecast',
    agentName: AGENT_DISPLAY_NAMES.forecast,
    status: 'running',
    startedAt: '2026-08-20T09:05:00+08:00',
    updatedAt: '2026-08-20T09:23:00+08:00',
    progress: 42,
    stage: '现金流建模',
    owner: '李四',
    departmentId: 'finance'
  },
  {
    taskId: 'mock-task-audit-analysis',
    agentKey: 'audit',
    agentName: AGENT_DISPLAY_NAMES.audit,
    status: 'running',
    startedAt: '2026-08-20T08:52:00+08:00',
    updatedAt: '2026-08-20T09:21:00+08:00',
    progress: 85,
    stage: '风险项复核',
    owner: '李四',
    departmentId: 'finance'
  },
  {
    taskId: 'mock-task-financing-confirmation',
    agentKey: 'financing',
    agentName: AGENT_DISPLAY_NAMES.financing,
    status: 'awaiting_confirmation',
    startedAt: '2026-08-19T16:42:00+08:00',
    updatedAt: '2026-08-19T17:08:00+08:00',
    progress: 100,
    stage: '等待确认',
    owner: '李四',
    departmentId: 'finance',
    result: {
      taskId: 'mock-task-financing-confirmation',
      agentKey: 'financing',
      status: 'ready',
      title: `${AGENT_DISPLAY_NAMES.financing}结果`,
      summary: '融资台账分析已完成，结果等待人工确认。',
      highlights: ['融资台账已整理', '到期风险已识别'],
      generatedAt: '2026-08-19T17:08:00+08:00',
      requiresConfirmation: true
    }
  },
  {
    taskId: 'mock-task-bill-completed',
    agentKey: 'bill',
    agentName: AGENT_DISPLAY_NAMES.bill,
    status: 'completed',
    startedAt: '2026-08-18T10:12:00+08:00',
    updatedAt: '2026-08-18T10:28:00+08:00',
    progress: 100,
    stage: '已完成',
    owner: '李四',
    departmentId: 'finance',
    result: {
      taskId: 'mock-task-bill-completed',
      agentKey: 'bill',
      status: 'confirmed',
      title: `${AGENT_DISPLAY_NAMES.bill}结果`,
      summary: '票据台账分析已完成并确认。',
      highlights: ['到期票据已汇总', '承兑风险已检查'],
      generatedAt: '2026-08-18T10:28:00+08:00',
      requiresConfirmation: false
    }
  }
];

export interface PlatformUser {
  userId: string;
  displayName: string;
  departmentId: string;
  departmentName: string;
  roles: PlatformRole[];
}

export type DirectoryUserStatus = 'active' | 'disabled';
export type DepartmentStatus = 'active' | 'disabled';

export interface DirectoryUser {
  userId: string;
  displayName: string;
  account: string;
  title: string;
  departmentId: string;
  roles: PlatformRole[];
  status: DirectoryUserStatus;
}

export interface PlatformDepartment {
  departmentId: string;
  name: string;
  code: string;
  managerUserId: string;
  description: string;
  status: DepartmentStatus;
}

export type AgentDepartmentBindingRole = 'development' | 'access';

export interface AgentDepartmentBinding {
  agentKey: string;
  departmentId: string;
  role: AgentDepartmentBindingRole;
}

export interface DepartmentPolicy {
  departmentId: string;
  enabledAgentKeys: string[];
}

export const PLATFORM_USER: PlatformUser = {
  userId: 'user-wu-yue',
  displayName: '李四',
  departmentId: 'finance',
  departmentName: '财务管理部',
  roles: ['business', 'department_admin']
};

export const ROLE_LABELS: Record<PlatformRole, string> = {
  business: '业务人员',
  department_admin: '部门管理员',
  operator: '运维人员',
  super_admin: '超级管理员'
};

export const ROLE_USERS: Record<PlatformRole, PlatformUser> = {
  business: { ...PLATFORM_USER, userId: 'user-li-na', displayName: '张三', roles: ['business'] },
  department_admin: PLATFORM_USER,
  operator: { ...PLATFORM_USER, userId: 'user-chen-wei', displayName: '王五', roles: ['operator'] },
  super_admin: { ...PLATFORM_USER, userId: 'user-zhao-min', displayName: '陈六', departmentId: 'platform', departmentName: '平台管理组', roles: ['super_admin', 'business'] }
};

export const PLATFORM_DEPARTMENTS: PlatformDepartment[] = [
  { departmentId: 'platform', name: '平台管理组', code: 'PLATFORM', managerUserId: 'user-zhao-min', description: '负责平台治理、账号和 Agent 生命周期管理。', status: 'active' },
  { departmentId: 'finance', name: '财务管理部', code: 'FINANCE', managerUserId: 'user-wu-yue', description: '负责融资、核算及财务经营分析。', status: 'active' },
  { departmentId: 'treasury', name: '资金管理部', code: 'TREASURY', managerUserId: 'user-wang-shan', description: '负责资金计划、现金水位和流动性管理。', status: 'active' },
  { departmentId: 'operations', name: '经营分析部', code: 'OPERATIONS', managerUserId: 'user-liu-yuan', description: '负责经营指标、成本归因和利润分析。', status: 'active' },
  { departmentId: 'risk', name: '内控管理部', code: 'RISK', managerUserId: 'user-chen-wei', description: '负责申请辅助审核和内控规则维护。', status: 'active' }
];

export const DIRECTORY_USERS: DirectoryUser[] = [
  { userId: 'user-zhao-min', displayName: '陈六', account: 'zhao.min', title: '平台管理员', departmentId: 'platform', roles: ['super_admin', 'business'], status: 'active' },
  { userId: 'user-wu-yue', displayName: '李四', account: 'wu.yue', title: '财务主管', departmentId: 'finance', roles: ['department_admin', 'business'], status: 'active' },
  { userId: 'user-li-na', displayName: '张三', account: 'li.na', title: '资金专员', departmentId: 'finance', roles: ['business'], status: 'active' },
  { userId: 'user-chen-wei', displayName: '王五', account: 'chen.wei', title: 'Agent 运维负责人', departmentId: 'platform', roles: ['operator'], status: 'active' },
  { userId: 'user-zhou-ning', displayName: '周宁', account: 'zhou.ning', title: '核算专员', departmentId: 'finance', roles: ['business'], status: 'active' },
  { userId: 'user-wang-shan', displayName: '王珊', account: 'wang.shan', title: '资金管理部负责人', departmentId: 'treasury', roles: ['department_admin', 'business'], status: 'active' },
  { userId: 'user-liu-yuan', displayName: '刘源', account: 'liu.yuan', title: '经营分析负责人', departmentId: 'operations', roles: ['department_admin', 'business'], status: 'active' }
];

export const AGENT_MANIFESTS: AgentManifest[] = [
  {
    key: 'financing', name: AGENT_DISPLAY_NAMES.financing, shortDescription: '统一处理融资台账、利率风险、还款计划和报告。', description: '上传融资资料后，形成融资结构、到期安排和风险提示。', category: AGENT_CATEGORY_BY_KEY.financing, mark: '融', template: 'dashboard', route: { name: 'financing', query: { demo: '1' } }, status: 'published', version: 'v1.2', owner: '财务数字化组', tags: ['融资台账', '利率风险'], requiresUpload: true, needsConfirmation: true,
    capabilities: [{ key: 'ledger', name: '融资台账', description: '归集合同、授信和还款数据' }, { key: 'report', name: '分析报告', description: '生成可复核的融资分析报告' }]
  },
  {
    key: 'forecast', name: AGENT_DISPLAY_NAMES.forecast, shortDescription: '滚动预测现金水位，支持沙盘推演和风险预警。', description: '基于资金底表预测未来水位，辅助每日资金安排。', category: AGENT_CATEGORY_BY_KEY.forecast, mark: '测', template: 'dashboard', route: { name: 'forecast', query: { demo: '1' } }, status: 'published', version: 'v1.1', owner: '资金管理组', tags: ['现金流', '沙盘推演'], requiresUpload: true, needsConfirmation: false,
    capabilities: [{ key: 'forecast', name: '滚动预测', description: '形成未来周期的现金水位' }, { key: 'scenario', name: '沙盘推演', description: '比较提款、延期等情景影响' }]
  },
  {
    key: 'analysis', name: AGENT_DISPLAY_NAMES.analysis, shortDescription: '从成本、利润和现金流看板定位经营变化。', description: '进入看板查看关键变化、归因和预警；正式数据仍通过上传审阅进入。', category: AGENT_CATEGORY_BY_KEY.analysis, mark: '析', template: 'dashboard', route: { name: 'analysis', query: { demo: '1' } }, status: 'published', version: 'v1.0', owner: '经营分析组', tags: ['成本归因', '利润分析'], requiresUpload: true, needsConfirmation: false,
    capabilities: [{ key: 'cost', name: '成本分析', description: '查看成本结构和异常变化' }, { key: 'profit', name: '利润分析', description: '定位利润变化和业财差异' }]
  },
  {
    key: 'bill', name: AGENT_DISPLAY_NAMES.bill, shortDescription: '查看票据台账、到期预警和承兑风险。', description: '进入票据看板查看台账结构、到期分布和风险提示；正式数据仍通过上传审阅进入。', category: AGENT_CATEGORY_BY_KEY.bill, mark: '据', template: 'dashboard', route: { name: 'bill', query: { demo: '1' } }, status: 'published', version: 'v1.0', owner: '资金管理组', tags: ['票据台账', '到期预警'], requiresUpload: true, needsConfirmation: false,
    capabilities: [{ key: 'ledger', name: '票据台账', description: '查看票据余额与状态流转' }, { key: 'warning', name: '到期预警', description: '定位即将到期和逾期票据' }]
  },
  {
    key: 'audit', name: AGENT_DISPLAY_NAMES.audit, shortDescription: '校验申请材料并生成可复核的审批意见。', description: '接收申请材料，完成要素校验、规则比对和意见生成。', category: AGENT_CATEGORY_BY_KEY.audit, mark: '审', template: 'review', route: { name: 'audit', query: { demo: '1' } }, status: 'published', version: 'v1.3', owner: '内控管理组', tags: ['材料校验', '审批意见'], requiresUpload: true, needsConfirmation: true,
    capabilities: [{ key: 'check', name: '材料校验', description: '识别缺失材料和关键要素' }, { key: 'opinion', name: '审批意见', description: '形成带依据的审核意见' }]
  },
  {
    key: 'reimburse', name: '发票报销', shortDescription: '核对发票、支付记录和报销事项，输出异常清单。', description: '按统一规则复核报销材料，减少重复核对。', category: '核算管理', mark: '票', template: 'task', route: { name: 'reimburse' }, status: 'testing', version: 'v0.5', owner: '财务数字化组', tags: ['三单匹配', '规则复核'], requiresUpload: true, needsConfirmation: true,
    capabilities: [{ key: 'match', name: '三单匹配', description: '核对发票、支付和报销事项' }, { key: 'risk', name: '异常复核', description: '标识重复或超标准事项' }]
  }
];

export const DEFAULT_DEPARTMENT_POLICY: DepartmentPolicy = {
  departmentId: 'finance',
  enabledAgentKeys: ['financing', 'forecast', 'analysis', 'audit', 'bill']
};

export const AGENT_DEPARTMENT_BINDINGS: AgentDepartmentBinding[] = [
  { agentKey: 'financing', departmentId: 'finance', role: 'development' },
  { agentKey: 'forecast', departmentId: 'treasury', role: 'development' },
  { agentKey: 'analysis', departmentId: 'operations', role: 'development' },
  { agentKey: 'audit', departmentId: 'risk', role: 'development' },
  { agentKey: 'reimburse', departmentId: 'finance', role: 'development' },
  { agentKey: 'bill', departmentId: 'finance', role: 'development' }
];

export const PLATFORM_STORAGE_KEYS = {
  role: 'bon_platform_role_v1',
  policy: 'bon_platform_department_policy_v1',
  tasks: 'bon_platform_task_runs_v1',
  agents: 'bon_platform_agents_v1',
  directoryUsers: 'bon_platform_directory_users_v1',
  departments: 'bon_platform_departments_v1',
  agentDepartments: 'bon_platform_agent_departments_v1'
} as const;

function isAgentStatus(value: unknown): value is AgentStatus {
  return ['draft', 'testing', 'pending-release', 'published', 'disabled'].includes(String(value));
}

function isAgentRecord(value: unknown): value is AgentManifest {
  if (!value || typeof value !== 'object') return false;
  const candidate = value as Partial<AgentManifest>;
  return typeof candidate.key === 'string'
    && typeof candidate.name === 'string'
    && typeof candidate.shortDescription === 'string'
    && typeof candidate.description === 'string'
    && typeof candidate.category === 'string'
    && typeof candidate.mark === 'string'
    && ['task', 'review', 'dashboard', 'chat'].includes(String(candidate.template))
    && isAgentStatus(candidate.status)
    && typeof candidate.version === 'string'
    && typeof candidate.owner === 'string'
    && Array.isArray(candidate.capabilities)
    && Array.isArray(candidate.tags)
    && Boolean(candidate.route);
}

export function loadAgentRegistry(): AgentManifest[] {
  let saved: AgentManifest[] = [];
  try {
    const value: unknown = JSON.parse(localStorage.getItem(PLATFORM_STORAGE_KEYS.agents) || '[]');
    saved = Array.isArray(value) ? value.filter(isAgentRecord) : [];
  } catch {
    saved = [];
  }

  const savedByKey = new Map(saved.map(agent => [agent.key, agent]));
  const builtIns = AGENT_MANIFESTS.map(agent => {
    const override = savedByKey.get(agent.key);
    return override ? {
      ...agent,
      ...override,
      name: agent.name,
      category: agent.category,
      mark: agent.mark,
      capabilities: override.capabilities.map(item => ({ ...item })),
      tags: [...override.tags]
    } : { ...agent, capabilities: agent.capabilities.map(item => ({ ...item })), tags: [...agent.tags] };
  });
  const custom = saved
    .filter(agent => !AGENT_MANIFESTS.some(base => base.key === agent.key))
    .map(agent => ({ ...agent, capabilities: agent.capabilities.map(item => ({ ...item })), tags: [...agent.tags] }));
  return [...builtIns, ...custom];
}

export function saveAgentRegistry(agents: AgentManifest[]): void {
  localStorage.setItem(PLATFORM_STORAGE_KEYS.agents, JSON.stringify(agents));
}

export function loadDirectoryUsers(): DirectoryUser[] {
  const saved = localStorage.getItem(PLATFORM_STORAGE_KEYS.directoryUsers);
  const users = saved === null ? DIRECTORY_USERS : JSON.parse(saved) as DirectoryUser[];
  const renamedUsers: Record<string, { from: string; to: string }> = {
    'user-li-na': { from: '李娜', to: '张三' },
    'user-wu-yue': { from: '吴跃', to: '李四' },
    'user-chen-wei': { from: '陈玮', to: '王五' },
    'user-zhao-min': { from: '赵敏', to: '陈六' }
  };
  return users.map(user => {
    const rename = renamedUsers[user.userId];
    return { ...user, displayName: rename?.from === user.displayName ? rename.to : user.displayName, roles: [...user.roles] };
  });
}

export function saveDirectoryUsers(users: DirectoryUser[]): void {
  localStorage.setItem(PLATFORM_STORAGE_KEYS.directoryUsers, JSON.stringify(users));
}

export function loadDepartments(): PlatformDepartment[] {
  const saved = localStorage.getItem(PLATFORM_STORAGE_KEYS.departments);
  return saved === null ? PLATFORM_DEPARTMENTS.map(department => ({ ...department })) : JSON.parse(saved) as PlatformDepartment[];
}

export function saveDepartments(departments: PlatformDepartment[]): void {
  localStorage.setItem(PLATFORM_STORAGE_KEYS.departments, JSON.stringify(departments));
}

export function loadAgentDepartmentBindings(): AgentDepartmentBinding[] {
  const saved = localStorage.getItem(PLATFORM_STORAGE_KEYS.agentDepartments);
  return saved === null ? AGENT_DEPARTMENT_BINDINGS.map(binding => ({ ...binding })) : JSON.parse(saved) as AgentDepartmentBinding[];
}

export function saveAgentDepartmentBindings(bindings: AgentDepartmentBinding[]): void {
  localStorage.setItem(PLATFORM_STORAGE_KEYS.agentDepartments, JSON.stringify(bindings));
}

export const AGENT_TEMPLATE_STORAGE_KEY = 'bon_agent_template_overrides_v1';

export function loadAgentTemplateOverrides(): Record<string, AgentTemplate> {
  try {
    const saved = JSON.parse(localStorage.getItem(AGENT_TEMPLATE_STORAGE_KEY) || '{}');
    return Object.fromEntries(Object.entries(saved).filter(([, value]) => ['task', 'review', 'dashboard', 'chat'].includes(String(value)))) as Record<string, AgentTemplate>;
  } catch {
    return {};
  }
}

export function saveAgentTemplateOverride(agentKey: string, template: AgentTemplate): void {
  localStorage.setItem(AGENT_TEMPLATE_STORAGE_KEY, JSON.stringify({ ...loadAgentTemplateOverrides(), [agentKey]: template }));
}

export function roleLabel(role: PlatformRole): string { return ROLE_LABELS[role]; }

export function canUseAgent(user: PlatformUser, agent: AgentManifest, policy: DepartmentPolicy): boolean {
  if (agent.status !== 'published') return false;
  if (user.roles.includes('super_admin')) return true;
  return user.roles.includes('business') && policy.departmentId === user.departmentId && policy.enabledAgentKeys.includes(agent.key);
}

export function canManageDepartment(user: PlatformUser): boolean { return user.roles.includes('department_admin'); }
export function canOperateAgents(user: PlatformUser): boolean { return user.roles.includes('operator') || user.roles.includes('super_admin'); }

export function createDemoTask(agent: AgentManifest, user: PlatformUser): TaskRun {
  const now = new Date().toISOString();
  const taskId = `task-${agent.key}-${Date.now()}`;
  return {
    taskId, agentKey: agent.key, agentName: agent.name, status: agent.needsConfirmation ? 'awaiting_confirmation' : 'completed',
    startedAt: now, updatedAt: now, progress: 100, stage: agent.needsConfirmation ? '等待确认' : '已完成', owner: user.displayName, departmentId: user.departmentId,
    result: { taskId, agentKey: agent.key, status: agent.needsConfirmation ? 'ready' : 'confirmed', title: `${agent.name}结果`, summary: `${agent.name}已完成本次分析，当前结果可继续查看。`, highlights: agent.capabilities.map(item => `${item.name}已完成`), generatedAt: now, requiresConfirmation: agent.needsConfirmation }
  };
}
