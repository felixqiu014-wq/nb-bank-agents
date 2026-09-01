import { afterEach, describe, expect, it } from 'vitest';
import {
  AGENT_MANIFESTS, DEFAULT_DEPARTMENT_POLICY, PLATFORM_STORAGE_KEYS, PLATFORM_USER, ROLE_USERS, canAssignAgentOpsPermissions, canAssignDepartmentPermissions, canManageDepartment, canOperateAgents, canUseAgent, createDemoTask,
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
      super_admin: '超级管理员'
    });
  });

  it('migrates only unchanged legacy display names from local storage', () => {
    localStorage.setItem(PLATFORM_STORAGE_KEYS.directoryUsers, JSON.stringify([
      { userId: 'user-li-na', displayName: '李娜', account: 'li.na', title: '资金专员', departmentId: 'finance', roles: ['business'], status: 'active' },
      { userId: 'user-wu-yue', displayName: '自定义姓名', account: 'wu.yue', title: '财务主管', departmentId: 'finance', roles: ['department_admin'], status: 'active' }
    ]));

    expect(loadDirectoryUsers().map(user => user.displayName)).toEqual(['超级管理员', '张三', '自定义姓名']);
  });

  it('only exposes published agents enabled for the users department', () => {
    const financing = AGENT_MANIFESTS.find(agent => agent.key === 'financing')!;
    const reimburse = AGENT_MANIFESTS.find(agent => agent.key === 'reimburse')!;
    const wealth = AGENT_MANIFESTS.find(agent => agent.key === 'wealth')!;
    expect(canUseAgent(ROLE_USERS.business, financing, DEFAULT_DEPARTMENT_POLICY)).toBe(true);
    expect(canUseAgent(ROLE_USERS.business, reimburse, DEFAULT_DEPARTMENT_POLICY)).toBe(true);
    expect(canUseAgent(ROLE_USERS.business, wealth, DEFAULT_DEPARTMENT_POLICY)).toBe(false);
    expect(canUseAgent(ROLE_USERS.operator, financing, DEFAULT_DEPARTMENT_POLICY)).toBe(false);
  });

  it('uses the requested public names and categories for built-in agents', () => {
    expect(Object.fromEntries(AGENT_MANIFESTS.map(agent => [agent.key, [agent.name, agent.category]]))).toEqual({
      financing: ['融资管理助手', '资金'],
      forecast: ['资金头寸管理', '资金'],
      analysis: ['数据指标动态看板', '经营分析'],
      bill: ['票据管理助手', '资金'],
      audit: ['方案预审', '定制'],
      reimburse: ['费用报销智审', '内控'],
      recon: ['供应商协同对账', '核算'],
      voucher: ['智能制证助手', '核算'],
      payroll: ['薪酬核对助手', '核算'],
      wealth: ['理财管理助手', '资金'],
      fx: ['汇率管理驾驶舱', '资金'],
      ask: ['经营问数智能洞察', '经营分析'],
      tax: ['税务健康度分析', '经营分析'],
      budget: ['预算执行红绿灯', '经营分析'],
      'payment-compliance': ['付款合规风控', '内控'],
      'supplier-check': ['供应商穿透核查', '内控'],
      'clause-score': ['财务条款合规打分', '内控'],
      'annual-report': ['年报复核', '定制'],
      announcement: ['公告预检', '定制'],
      'annual-release': ['年报宣发', '定制'],
      'three-meeting': ['三会智能助理', '定制'],
      'soe-brief': ['国企快报', '定制'],
      'treasury-check': ['司库核对', '定制']
    });
  });

  it('registers planned agents as display-only directory entries without routes', () => {
    const planned = AGENT_MANIFESTS.filter(agent => agent.status === 'planned');
    expect(planned).toHaveLength(16);
    planned.forEach(agent => {
      expect(agent.route).toBeNull();
      expect(canUseAgent(ROLE_USERS.business, agent, DEFAULT_DEPARTMENT_POLICY)).toBe(false);
      expect(canUseAgent(ROLE_USERS.super_admin, agent, DEFAULT_DEPARTMENT_POLICY)).toBe(false);
    });
  });

  it('publishes treasury-check with a dedicated route enabled for the default department', () => {
    const treasuryCheck = AGENT_MANIFESTS.find(agent => agent.key === 'treasury-check')!;
    expect(treasuryCheck.status).toBe('published');
    expect(treasuryCheck.route).toEqual({ name: 'treasury-check' });
    expect(treasuryCheck.requiresUpload).toBe(true);
    expect(canUseAgent(ROLE_USERS.business, treasuryCheck, DEFAULT_DEPARTMENT_POLICY)).toBe(true);
  });

  it('migrates saved built-in identities to the current public names', () => {
    localStorage.setItem(PLATFORM_STORAGE_KEYS.agents, JSON.stringify([{ ...AGENT_MANIFESTS[0], name: '融资管理', category: '资金管理' }]));
    expect(loadAgentRegistry().find(agent => agent.key === 'financing')).toMatchObject({ name: '融资管理助手', category: '资金' });
  });

  it('drops stale planned snapshots once a built-in agent ships as published', () => {
    const builtIn = AGENT_MANIFESTS.find(agent => agent.key === 'treasury-check')!;
    const staleSnapshot = { ...builtIn, status: 'planned', route: null, tags: ['规划中'], requiresUpload: false };
    localStorage.setItem(PLATFORM_STORAGE_KEYS.agents, JSON.stringify([staleSnapshot]));

    const registry = loadAgentRegistry();
    const agent = registry.find(item => item.key === 'treasury-check')!;
    expect(agent.status).toBe('published');
    expect(agent.route).toEqual({ name: 'treasury-check' });
    expect(canUseAgent(ROLE_USERS.business, agent, DEFAULT_DEPARTMENT_POLICY)).toBe(true);
  });

  it('keeps operator-managed status overrides for live agents', () => {
    const builtIn = AGENT_MANIFESTS.find(agent => agent.key === 'treasury-check')!;
    const opsOverride = { ...builtIn, status: 'testing' };
    localStorage.setItem(PLATFORM_STORAGE_KEYS.agents, JSON.stringify([opsOverride]));

    const agent = loadAgentRegistry().find(item => item.key === 'treasury-check')!;
    expect(agent.status).toBe('testing');
  });

  it('removes the legacy business role from saved department administrators', () => {
    localStorage.setItem(PLATFORM_STORAGE_KEYS.directoryUsers, JSON.stringify([
      { ...ROLE_USERS.department_admin, roles: ['department_admin', 'business'], status: 'active' }
    ]));

    expect(loadDirectoryUsers().find(user => user.userId === 'user-wu-yue')?.roles).toEqual(['department_admin']);
  });

  it('removes the legacy business role from saved super administrators', () => {
    localStorage.setItem(PLATFORM_STORAGE_KEYS.directoryUsers, JSON.stringify([
      { ...ROLE_USERS.super_admin, roles: ['super_admin', 'business'], status: 'active' }
    ]));

    expect(loadDirectoryUsers().find(user => user.userId === 'user-zhao-min')?.roles).toEqual(['super_admin']);
  });

  it('keeps only the canonical built-in super administrator account', () => {
    localStorage.setItem(PLATFORM_STORAGE_KEYS.directoryUsers, JSON.stringify([
      { userId: 'user-zhao-min', displayName: '自定义名称', account: 'changed', title: '员工', departmentId: 'finance', roles: ['super_admin'], status: 'disabled' },
      { userId: 'user-extra-admin', displayName: '第二个管理员', account: 'extra', title: '员工', departmentId: 'finance', roles: ['super_admin'], status: 'active' }
    ]));

    const systemAdmins = loadDirectoryUsers().filter(user => user.roles.includes('super_admin'));
    expect(systemAdmins).toHaveLength(1);
    expect(systemAdmins[0]).toMatchObject({ userId: 'user-zhao-min', displayName: '超级管理员', account: 'admin', title: '系统账号', departmentId: '', status: 'active' });
  });

  it('allows super admins to use published agents regardless of department policy', () => {
    const financing = AGENT_MANIFESTS.find(agent => agent.key === 'financing')!;
    const policy = { departmentId: 'finance', enabledAgentKeys: [] };
    expect(canUseAgent(ROLE_USERS.super_admin, financing, policy)).toBe(true);
  });

  it('keeps delegated admin capability separate from the business role', () => {
    const delegatedBusinessUser = { ...ROLE_USERS.business, departmentAdminGranted: true };
    expect(delegatedBusinessUser.roles).toEqual(['business']);
    expect(canManageDepartment(delegatedBusinessUser)).toBe(true);
    expect(canAssignDepartmentPermissions(delegatedBusinessUser)).toBe(false);
    expect(canOperateAgents({ ...ROLE_USERS.business, agentOpsGranted: true })).toBe(true);
    expect(canAssignAgentOpsPermissions({ ...ROLE_USERS.business, agentOpsGranted: true })).toBe(false);
    expect(canAssignDepartmentPermissions(ROLE_USERS.department_admin)).toBe(true);
    expect(canAssignAgentOpsPermissions(ROLE_USERS.department_admin)).toBe(false);
    expect(canAssignDepartmentPermissions(ROLE_USERS.operator)).toBe(false);
    expect(canAssignAgentOpsPermissions(ROLE_USERS.operator)).toBe(true);
  });

  it('does not expose agents before they are published', () => {
    const financing = AGENT_MANIFESTS.find(agent => agent.key === 'financing')!;
    expect(canUseAgent(PLATFORM_USER, { ...financing, status: 'draft' }, DEFAULT_DEPARTMENT_POLICY)).toBe(false);
    expect(canUseAgent(PLATFORM_USER, { ...financing, status: 'testing' }, DEFAULT_DEPARTMENT_POLICY)).toBe(false);
    expect(canUseAgent(PLATFORM_USER, { ...financing, status: 'pending-release' }, DEFAULT_DEPARTMENT_POLICY)).toBe(false);
    expect(canUseAgent(PLATFORM_USER, { ...financing, status: 'planned' }, DEFAULT_DEPARTMENT_POLICY)).toBe(false);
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
