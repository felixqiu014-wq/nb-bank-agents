import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import router from './index';
import { DIRECTORY_USERS, PLATFORM_STORAGE_KEYS } from '../domain/agent-platform';

describe('platform permission routes', () => {
  beforeAll(() => {
    window.scrollTo = () => undefined;
  });

  afterEach(async () => {
    localStorage.removeItem(PLATFORM_STORAGE_KEYS.role);
    localStorage.removeItem(PLATFORM_STORAGE_KEYS.directoryUsers);
    await router.push('/');
  });

  it('allows delegated business users to open department and agent operations pages', async () => {
    localStorage.setItem(PLATFORM_STORAGE_KEYS.role, 'business');
    localStorage.setItem(PLATFORM_STORAGE_KEYS.directoryUsers, JSON.stringify(DIRECTORY_USERS.map(user => user.userId === 'user-li-na'
      ? { ...user, departmentAdminGranted: true, agentOpsGranted: true }
      : user)));

    await router.push('/department');
    expect(router.currentRoute.value.name).toBe('department');
    await router.push('/operator');
    expect(router.currentRoute.value.name).toBe('operator');
  });

  it('keeps permission assignment routes unavailable to delegated business users', async () => {
    localStorage.setItem(PLATFORM_STORAGE_KEYS.role, 'business');
    localStorage.setItem(PLATFORM_STORAGE_KEYS.directoryUsers, JSON.stringify(DIRECTORY_USERS.map(user => user.userId === 'user-li-na'
      ? { ...user, agentOpsGranted: true }
      : user)));

    await router.push('/operator?tab=permissions');
    expect(router.currentRoute.value.name).toBe('operator');
    expect(router.currentRoute.value.query.tab).toBe('permissions');
  });

  it('keeps permission assignment unavailable to standalone department administrators', async () => {
    localStorage.setItem(PLATFORM_STORAGE_KEYS.role, 'department_admin');

    await router.push('/');
    expect(router.currentRoute.value.name).toBe('department');
    await router.push('/tasks');
    expect(router.currentRoute.value.name).toBe('department');
    await router.push('/operator?tab=permissions');
    expect(router.currentRoute.value.name).toBe('department');
  });

  it('allows department administrators with agent operations permission to use operations pages', async () => {
    localStorage.setItem(PLATFORM_STORAGE_KEYS.role, 'department_admin');
    localStorage.setItem(PLATFORM_STORAGE_KEYS.directoryUsers, JSON.stringify(DIRECTORY_USERS.map(user => user.userId === 'user-wu-yue'
      ? { ...user, agentOpsGranted: true }
      : user)));

    await router.push('/operator');
    expect(router.currentRoute.value.name).toBe('operator');
    await router.push('/ai-config');
    expect(router.currentRoute.value.name).toBe('ai-config');
  });

  it('limits standalone super administrators to platform operations', async () => {
    localStorage.setItem(PLATFORM_STORAGE_KEYS.role, 'super_admin');

    await router.push('/');
    expect(router.currentRoute.value.name).toBe('platform');
    await router.push('/tasks');
    expect(router.currentRoute.value.name).toBe('platform');
    await router.push('/operator');
    expect(router.currentRoute.value.name).toBe('operator');
  });
});
