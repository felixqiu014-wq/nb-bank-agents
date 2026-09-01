// TasksView 任务链路入口：从任务详情进入 Agent 页必须带只读标记（mode=readonly），
// 与「我的 Agent」新建任务入口（完整功能）区分。
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { nextTick } from 'vue';
import { mount, RouterLinkStub } from '@vue/test-utils';

const pushMock = vi.hoisted(() => vi.fn());

vi.mock('vue-router', async importOriginal => {
  const actual = await importOriginal<typeof import('vue-router')>();
  return { ...actual, useRouter: () => ({ push: pushMock }) };
});

function mountTasks() {
  return import('./TasksView.vue').then(module =>
    mount(module.default, {
      global: {
        stubs: { RouterLink: RouterLinkStub }
      }
    })
  );
}

describe('TasksView · 进入 Agent 只读链路', () => {
  beforeEach(() => {
    localStorage.clear();
    pushMock.mockReset();
  });

  afterEach(() => {
    localStorage.clear();
  });

  it('从任务详情「查看结果」进入时携带 mode=readonly，并保留原 route query', async () => {
    const wrapper = await mountTasks();
    await nextTick();

    // mock 任务中 bill（票据管理助手）为已完成状态，详情底部展示「查看结果」
    const billRow = wrapper.findAll('.task-record').find(row => row.text().includes('票据管理助手'));
    expect(billRow).toBeDefined();
    await billRow!.find('.task-record-summary').trigger('click');
    await nextTick();

    const viewButton = wrapper.findAll('.task-detail-foot button').find(button => button.text() === '查看结果');
    expect(viewButton).toBeDefined();
    await viewButton!.trigger('click');

    expect(pushMock).toHaveBeenCalledWith({
      name: 'bill',
      params: undefined,
      query: { demo: '1', mode: 'readonly' }
    });

    wrapper.unmount();
  });

  it('按分类和处理状态筛选任务记录', async () => {
    const wrapper = await mountTasks();
    await nextTick();

    await wrapper.find('button[aria-label="按分类筛选任务"]').trigger('click');
    const categoryOption = wrapper.findAll('.ui-select-option').find(option => option.text() === '资金');
    expect(categoryOption).toBeDefined();
    await categoryOption!.trigger('click');
    await nextTick();

    await wrapper.find('button[aria-label="按处理状态筛选任务"]').trigger('click');
    const statusOption = wrapper.findAll('.ui-select-option').find(option => option.text() === '分析中');
    expect(statusOption).toBeDefined();
    await statusOption!.trigger('click');
    await nextTick();

    const rows = wrapper.findAll('.task-record');
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.every(row => row.find('.task-status').text() === '分析中')).toBe(true);
    expect(wrapper.find('.task-count').text()).toContain(`${rows.length} 条记录`);

    wrapper.unmount();
  });

  it('无 route 的待建设 Agent 不产生跳转', async () => {
    const wrapper = await mountTasks();
    await nextTick();

    // 直接向 store 注入一条指向待建设 Agent 的任务，验证守卫逻辑
    const { useAgentPlatform } = await import('../composables/useAgentPlatform');
    const { tasks } = useAgentPlatform();
    tasks.value = [{
      taskId: 'task-planned-1',
      agentKey: 'wealth',
      agentName: '理财管理助手',
      status: 'completed',
      startedAt: '2026-08-20T10:00:00+08:00',
      updatedAt: '2026-08-20T10:30:00+08:00',
      progress: 100,
      stage: '已完成',
      owner: '张三',
      departmentId: 'finance'
    }];
    await nextTick();

    const row = wrapper.findAll('.task-record').find(item => item.text().includes('理财管理助手'));
    expect(row).toBeDefined();
    await row!.find('.task-record-summary').trigger('click');
    await nextTick();

    const viewButton = wrapper.findAll('.task-detail-foot button').find(button => button.text() === '查看结果');
    expect(viewButton).toBeDefined();
    await viewButton!.trigger('click');
    expect(pushMock).not.toHaveBeenCalled();

    wrapper.unmount();
  });
});
