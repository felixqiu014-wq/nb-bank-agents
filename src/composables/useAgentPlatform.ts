import { computed, ref } from 'vue';
import {
  DEFAULT_DEPARTMENT_POLICY, MOCK_TASKS, PLATFORM_STORAGE_KEYS, PLATFORM_USER, ROLE_USERS, SYSTEM_ADMIN_USER_ID,
  loadAgentRegistry, saveAgentRegistry, loadAgentDepartmentBindings, loadDepartments, loadDirectoryUsers,
  saveAgentDepartmentBindings, saveDepartments, saveDirectoryUsers,
  canManageDepartment, canAssignDepartmentPermissions, canAssignAgentOpsPermissions, canOperateAgents, canUseAgent, createDemoTask, type AgentManifest, type DepartmentPolicy,
  type AgentDepartmentBinding, type DirectoryUser, type PlatformDepartment, type PlatformRole, type PlatformUser, type TaskRun
} from '../domain/agent-platform';
import { AGENT_DISPLAY_NAMES } from '../domain/agent-identity';

const currentRole = ref<PlatformRole>(readRole());
const policy = ref<DepartmentPolicy>(readPolicy());
const tasks = ref<TaskRun[]>(readTasks());
const agents = ref<AgentManifest[]>(loadAgentRegistry());
const directoryUsers = ref<DirectoryUser[]>(loadDirectoryUsers());
const departments = ref<PlatformDepartment[]>(loadDepartments());
const agentDepartmentBindings = ref<AgentDepartmentBinding[]>(loadAgentDepartmentBindings());

function readRole(): PlatformRole {
  const value = window.localStorage.getItem(PLATFORM_STORAGE_KEYS.role);
  return value && value in ROLE_USERS ? value as PlatformRole : 'department_admin';
}
function readPolicy(): DepartmentPolicy {
  try {
    const value: unknown = JSON.parse(window.localStorage.getItem(PLATFORM_STORAGE_KEYS.policy) || '');
    if (isDepartmentPolicy(value)) return value;
  } catch { /* use the demo policy below */ }
  return { ...DEFAULT_DEPARTMENT_POLICY, enabledAgentKeys: [...DEFAULT_DEPARTMENT_POLICY.enabledAgentKeys] };
}
function readTasks(): TaskRun[] {
  let storedTasks: TaskRun[] = [];
  try {
    const value: unknown = JSON.parse(window.localStorage.getItem(PLATFORM_STORAGE_KEYS.tasks) || '[]');
    storedTasks = Array.isArray(value) ? value as TaskRun[] : [];
  } catch {
    storedTasks = [];
  }
  const migratedTasks = storedTasks.map(migrateTaskName);
  const storedTaskIds = new Set(migratedTasks.map(task => task.taskId));
  return [...MOCK_TASKS.filter(task => !storedTaskIds.has(task.taskId)), ...migratedTasks];
}
function migrateTaskName(task: TaskRun): TaskRun {
  const canonicalName = AGENT_DISPLAY_NAMES[task.agentKey];
  if (!canonicalName) return task;
  const result = task.result && task.result.title === `${task.agentName}结果`
    ? { ...task.result, title: `${canonicalName}结果` }
    : task.result;
  return { ...task, agentName: canonicalName, result };
}
function isDepartmentPolicy(value: unknown): value is DepartmentPolicy {
  if (!value || typeof value !== 'object') return false;
  const candidate = value as Partial<DepartmentPolicy>;
  return typeof candidate.departmentId === 'string' && Array.isArray(candidate.enabledAgentKeys)
    && candidate.enabledAgentKeys.every(key => typeof key === 'string');
}
function persist(): void {
  window.localStorage.setItem(PLATFORM_STORAGE_KEYS.role, currentRole.value);
  window.localStorage.setItem(PLATFORM_STORAGE_KEYS.policy, JSON.stringify(policy.value));
  window.localStorage.setItem(PLATFORM_STORAGE_KEYS.tasks, JSON.stringify(tasks.value));
  saveAgentRegistry(agents.value);
  saveDirectoryUsers(directoryUsers.value);
  saveDepartments(departments.value);
  saveAgentDepartmentBindings(agentDepartmentBindings.value);
}

export function useAgentPlatform() {
  const user = computed<PlatformUser>(() => {
    const baseUser = ROLE_USERS[currentRole.value] || PLATFORM_USER;
    const directoryUser = directoryUsers.value.find(item => item.userId === baseUser.userId);
    return {
      ...baseUser,
      departmentAdminGranted: Boolean(directoryUser?.departmentAdminGranted),
      agentOpsGranted: Boolean(directoryUser?.agentOpsGranted)
    };
  });
  const availableAgents = computed(() => agents.value.filter(agent => canUseAgent(user.value, agent, policy.value)));
  const roleOptions = Object.entries(ROLE_USERS).map(([value, roleUser]) => ({ value: value as PlatformRole, label: roleUser.roles.map(role => role === 'business' ? '业务人员' : role === 'department_admin' ? '部门管理员' : role === 'operator' ? '运维人员' : '超级管理员').join(' / '), name: roleUser.displayName }));
  function setRole(role: PlatformRole): void { currentRole.value = role; persist(); }
  function toggleDepartmentAgent(agentKey: string): void {
    const enabled = new Set(policy.value.enabledAgentKeys);
    if (enabled.has(agentKey)) enabled.delete(agentKey); else enabled.add(agentKey);
    policy.value = { ...policy.value, enabledAgentKeys: [...enabled] };
    persist();
  }
  function upsertAgent(agent: AgentManifest): void {
    const index = agents.value.findIndex(item => item.key === agent.key);
    if (index < 0) agents.value = [...agents.value, agent];
    else agents.value = agents.value.map(item => item.key === agent.key ? agent : item);
    persist();
  }
  function setAgentStatus(agentKey: string, status: AgentManifest['status']): void {
    agents.value = agents.value.map(agent => agent.key === agentKey ? { ...agent, status } : agent);
    persist();
  }
  function upsertDirectoryUser(userRecord: DirectoryUser): void {
    if (userRecord.userId === SYSTEM_ADMIN_USER_ID || userRecord.roles.includes('super_admin')) return;
    const normalizedUser = {
      ...userRecord,
      roles: userRecord.roles.includes('department_admin')
        ? userRecord.roles.filter(role => role !== 'business')
        : [...userRecord.roles]
    };
    const index = directoryUsers.value.findIndex(item => item.userId === normalizedUser.userId);
    if (index < 0) directoryUsers.value = [...directoryUsers.value, normalizedUser];
    else directoryUsers.value = directoryUsers.value.map(item => item.userId === normalizedUser.userId ? normalizedUser : item);
    persist();
  }
  function setDirectoryUserStatus(userId: string, status: DirectoryUser['status']): void {
    if (userId === SYSTEM_ADMIN_USER_ID) return;
    directoryUsers.value = directoryUsers.value.map(userRecord => userRecord.userId === userId ? { ...userRecord, status } : userRecord);
    persist();
  }
  function setDepartmentAdminGranted(userId: string, granted: boolean): void {
    const target = directoryUsers.value.find(userRecord => userRecord.userId === userId);
    if (!target || !canAssignDepartmentPermissions(user.value)
      || (user.value.roles.includes('department_admin') && target.departmentId !== user.value.departmentId)
      || !target.roles.includes('business')
      || target.roles.some(role => role === 'department_admin' || role === 'operator' || role === 'super_admin')
      || target.userId === user.value.userId) return;
    directoryUsers.value = directoryUsers.value.map(userRecord => userRecord.userId === userId
      ? { ...userRecord, departmentAdminGranted: granted }
      : userRecord);
    persist();
  }
  function setAgentOpsGranted(userId: string, granted: boolean): void {
    const target = directoryUsers.value.find(userRecord => userRecord.userId === userId);
    if (!target || !canAssignAgentOpsPermissions(user.value)
      || !target.roles.some(role => role === 'business' || role === 'department_admin')
      || target.roles.some(role => role === 'operator' || role === 'super_admin')
      || (user.value.roles.includes('department_admin') && target.departmentId !== user.value.departmentId)
      || target.userId === user.value.userId) return;
    directoryUsers.value = directoryUsers.value.map(userRecord => userRecord.userId === userId
      ? { ...userRecord, agentOpsGranted: granted }
      : userRecord);
    persist();
  }
  function upsertDepartment(department: PlatformDepartment): void {
    const index = departments.value.findIndex(item => item.departmentId === department.departmentId);
    if (index < 0) departments.value = [...departments.value, department];
    else departments.value = departments.value.map(item => item.departmentId === department.departmentId ? department : item);
    persist();
  }
  function setDepartmentStatus(departmentId: string, status: PlatformDepartment['status']): void {
    departments.value = departments.value.map(department => department.departmentId === departmentId ? { ...department, status } : department);
    persist();
  }
  function setAgentDevelopmentDepartment(agentKey: string, departmentId: string): void {
    const bindings = agentDepartmentBindings.value.filter(binding => !(binding.agentKey === agentKey && binding.role === 'development'));
    agentDepartmentBindings.value = [...bindings, { agentKey, departmentId, role: 'development' }];
    persist();
  }
  function runAgent(agent: AgentManifest): TaskRun | null {
    if (!canUseAgent(user.value, agent, policy.value)) return null;
    const task = createDemoTask(agent, user.value);
    tasks.value = [task, ...tasks.value.filter(item => item.taskId !== task.taskId)].slice(0, 12);
    persist();
    return task;
  }
  function confirmTask(taskId: string): void {
    tasks.value = tasks.value.map(task => task.taskId === taskId ? { ...task, status: 'completed', stage: '已确认', updatedAt: new Date().toISOString(), result: task.result ? { ...task.result, status: 'confirmed' } : undefined } : task);
    persist();
  }
  return {
    user, currentRole, roleOptions, policy, tasks, availableAgents, agents, directoryUsers, departments, agentDepartmentBindings,
    setRole, toggleDepartmentAgent, upsertAgent, setAgentStatus, upsertDirectoryUser, setDirectoryUserStatus, setDepartmentAdminGranted, setAgentOpsGranted, upsertDepartment,
    setDepartmentStatus, setAgentDevelopmentDepartment, runAgent, confirmTask,
    canManageDepartment: computed(() => canManageDepartment(user.value)),
    canOperateAgents: computed(() => canOperateAgents(user.value)),
    canAssignDepartmentPermissions: computed(() => canAssignDepartmentPermissions(user.value)),
    canAssignAgentOpsPermissions: computed(() => canAssignAgentOpsPermissions(user.value))
  };
}
