import { afterEach, describe, expect, it } from 'vitest';
import {
  AGENT_MANIFESTS, DEFAULT_DEPARTMENT_POLICY, PLATFORM_STORAGE_KEYS, PLATFORM_USER, ROLE_USERS, canUseAgent, createDemoTask,
  loadAgentRegistry, loadDirectoryUsers, saveAgentRegistry
} from './agent-platform';

describe('agent platform domain', () => {
  afterEach(() => {
    localStorage.removeItem(PLATFORM_STORAGE_KEYS.agents);
    localStorage.removeItem(PLATFORM_STORAGE_KEYS.directoryUsers);
  });

  it('uses generic display names for role demo users', () => {
    expect(Object.fromEntries(Object.entries(ROLE_USERS).map(([role, user]) => [role, user.displayName]))).toEqual({
      business: '张三',
      department_admin: '李四',
      operator: '王五',
      super_admin: '陈六'
    });
  });

  it('migrates only unchanged legacy display names from local storage', () => {
    localStorage.setItem(PLATFORM_STORAGE_KEYS.directoryUsers, JSON.stringify([
      { userId: 'user-li-na', displayName: '李娜', account: 'li.na', title: '资金专员', departmentId: 'finance', roles: ['business'], status: 'active' },
      { userId: 'user-wu-yue', displayName: '自定义姓名', account: 'wu.yue', title: '财务主管', departmentId: 'finance', roles: ['department_admin'], status: 'active' }
    ]));

    expect(loadDirectoryUsers().map(user => user.displayName)).toEqual(['张三', '自定义姓名']);
  });

  it('only exposes published agents enabled for the users department', () => {
    const financing = AGENT_MANIFESTS.find(agent => agent.key === 'financing')!;
    const reimburse = AGENT_MANIFESTS.find(agent => agent.key === 'reimburse')!;
    expect(canUseAgent(PLATFORM_USER, financing, DEFAULT_DEPARTMENT_POLICY)).toBe(true);
    expect(canUseAgent(PLATFORM_USER, reimburse, DEFAULT_DEPARTMENT_POLICY)).toBe(false);
    expect(canUseAgent(ROLE_USERS.operator, financing, DEFAULT_DEPARTMENT_POLICY)).toBe(false);
  });

  it('allows super admins to use published agents regardless of department policy', () => {
    const financing = AGENT_MANIFESTS.find(agent => agent.key === 'financing')!;
    const policy = { departmentId: 'finance', enabledAgentKeys: [] };
    expect(canUseAgent(ROLE_USERS.super_admin, financing, policy)).toBe(true);
  });

  it('does not expose agents before they are published', () => {
    const financing = AGENT_MANIFESTS.find(agent => agent.key === 'financing')!;
    expect(canUseAgent(PLATFORM_USER, { ...financing, status: 'draft' }, DEFAULT_DEPARTMENT_POLICY)).toBe(false);
    expect(canUseAgent(PLATFORM_USER, { ...financing, status: 'testing' }, DEFAULT_DEPARTMENT_POLICY)).toBe(false);
    expect(canUseAgent(PLATFORM_USER, { ...financing, status: 'pending-release' }, DEFAULT_DEPARTMENT_POLICY)).toBe(false);
  });

  it('persists custom drafts alongside built-in agents', () => {
    const custom = {
      ...AGENT_MANIFESTS[0],
      key: 'custom-contract',
      name: '合同要素抽取',
      status: 'draft' as const,
      route: { name: 'upload-review', query: { target: 'forecast' } }
    };
    saveAgentRegistry([custom]);
    const registry = loadAgentRegistry();
    expect(registry.some(agent => agent.key === 'financing')).toBe(true);
    expect(registry.find(agent => agent.key === custom.key)).toMatchObject({ name: custom.name, status: 'draft' });
  });

  it('creates a confirmation task for agents that require review', () => {
    const financing = AGENT_MANIFESTS.find(agent => agent.key === 'financing')!;
    const task = createDemoTask(financing, PLATFORM_USER);
    expect(task.status).toBe('awaiting_confirmation');
    expect(task.result?.status).toBe('ready');
    expect(task.result?.requiresConfirmation).toBe(true);
  });
});
