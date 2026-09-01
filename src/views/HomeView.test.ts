// HomeView「我的 Agent」目录：分类分组 + 待建设（纯展示）卡片。
// 可用 Agent（published 且部门已开通）可打开介绍浮层并进入；待建设 Agent 仅展示，禁用入口。
import { nextTick } from 'vue';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mount, RouterLinkStub, type VueWrapper } from '@vue/test-utils';
import { summarizeTodos } from '../composables/useTaskQueue';
import { botConfigs } from '../bot/bots.config';
import { PLATFORM_STORAGE_KEYS } from '../domain/agent-platform';

const pushMock = vi.hoisted(() => vi.fn());

vi.mock('vue-router', async importOriginal => {
  const actual = await importOriginal<typeof import('vue-router')>();
  return { ...actual, useRouter: () => ({ push: pushMock }) };
});

function mountHome() {
  return import('../views/HomeView.vue').then(module =>
    mount(module.default, {
      global: {
        stubs: { RouterLink: RouterLinkStub }
      }
    })
  );
}

function directorySections(wrapper: VueWrapper) {
  return wrapper.findAll('.agent-category-list .agent-category-section');
}

function directoryCards(wrapper: VueWrapper) {
  return wrapper.findAll('.agent-category-list .agent-workspace-card');
}

function findCard(wrapper: VueWrapper, name: string) {
  const card = directoryCards(wrapper).find(item => item.find('h3').text() === name);
  if (!card) throw new Error(`未找到 Agent 卡片：${name}`);
  return card;
}

describe('HomeView · Agent 目录分组', () => {
  beforeEach(() => {
    localStorage.clear();
    // 首页目录面向业务人员：useAgentPlatform 为模块级单例，需在首次挂载前写入角色。
    localStorage.setItem(PLATFORM_STORAGE_KEYS.role, 'business');
    pushMock.mockReset();
  });

  afterEach(() => {
    localStorage.clear();
  });

  it('按 核算/资金/经营分析/内控/定制 分组展示全部 23 个目录卡片', async () => {
    const wrapper = await mountHome();
    await nextTick();

    const sections = directorySections(wrapper);
    expect(sections.map(section => section.find('.agent-category-head h2').text())).toEqual(['核算', '资金', '经营分析', '内控', '定制']);
    expect(sections.map(section => section.findAll('.agent-workspace-card').length)).toEqual([3, 5, 4, 4, 7]);

    const names = directoryCards(wrapper).map(card => card.find('h3').text());
    expect(names).toHaveLength(23);
    expect(new Set(names).size).toBe(23);
    const expected = [
      '供应商协同对账', '智能制证助手', '薪酬核对助手',
      '资金头寸管理', '融资管理助手', '票据管理助手', '理财管理助手', '汇率管理驾驶舱',
      '经营问数智能洞察', '数据指标动态看板', '税务健康度分析', '预算执行红绿灯',
      '付款合规风控', '供应商穿透核查', '财务条款合规打分', '费用报销智审',
      '年报复核', '公告预检', '年报宣发', '三会智能助理', '国企快报', '方案预审', '司库核对'
    ];
    expected.forEach(name => expect(names).toContain(name));

    // 目录只保留客户目标名称，不出现任何原名后缀
    const allText = names.join('');
    expect(allText).not.toContain('原资金预测');
    expect(allText).not.toContain('原发票报销');
    expect(allText).not.toContain('原采购支付审核');
    expect(allText).not.toContain('申请辅助审核');

    wrapper.unmount();
  });

  it('可用卡片打开介绍浮层，进入按钮保持可用', async () => {
    const wrapper = await mountHome();
    await nextTick();

    const card = findCard(wrapper, '融资管理助手');
    expect(card.classes()).not.toContain('is-planned');
    expect(card.find('.agent-workspace-action').attributes('disabled')).toBeUndefined();

    await card.find('.agent-workspace-card-main').trigger('click');
    await nextTick();
    expect(wrapper.find('.agent-intro-layer').exists()).toBe(true);
    expect(wrapper.find('#agent-intro-title').text()).toBe('融资管理助手');

    await wrapper.find('.agent-intro-close').trigger('click');
    await nextTick();
    expect(wrapper.find('.agent-intro-layer').exists()).toBe(false);

    wrapper.unmount();
  });

  it('待建设卡片：纯展示、禁用入口、不打开介绍浮层', async () => {
    const wrapper = await mountHome();
    await nextTick();

    const planned = findCard(wrapper, '理财管理助手');
    expect(planned.classes()).toContain('is-planned');

    const action = planned.find('.agent-workspace-action');
    expect(action.attributes('disabled')).toBeDefined();
    expect(action.text()).toContain('待建设');

    await planned.find('.agent-workspace-card-main').trigger('click');
    await nextTick();
    expect(wrapper.find('.agent-intro-layer').exists()).toBe(false);

    wrapper.unmount();
  });

  it('搜索同时覆盖可用与待建设 Agent，无命中时展示空态', async () => {
    const wrapper = await mountHome();
    await nextTick();

    const search = wrapper.find('.platform-search');
    await search.setValue('汇率');
    await nextTick();
    const hits = directoryCards(wrapper);
    expect(hits).toHaveLength(1);
    expect(hits[0].find('h3').text()).toBe('汇率管理驾驶舱');
    expect(directorySections(wrapper)).toHaveLength(1);

    await search.setValue('不存在的Agent');
    await nextTick();
    expect(directoryCards(wrapper)).toHaveLength(0);
    expect(wrapper.find('.empty-state').exists()).toBe(true);

    wrapper.unmount();
  });
});

describe('HomeView · home 机器人快捷入口名称', () => {
  it('home 机器人快捷入口与引导文案使用客户名称（无原名后缀）', () => {
    const home = botConfigs.home;
    const forecastAction = home.quickActions?.find(item => item.url?.includes('target=forecast'));
    // 快捷入口 label 必须为客户目标名
    expect(forecastAction?.label).toBe('资金头寸管理');
    expect(forecastAction?.reply).toContain('资金头寸管理');
    // 欢迎语 / 占位符 / 副标题同口径
    expect(home.ui.welcome).toContain('资金头寸管理');
    expect(home.ui.placeholder).toContain('资金头寸管理');
    expect(home.ui.subtitle).toContain('资金头寸管理');
    // 不允许残留任何原名后缀
    expect(home.ui.welcome).not.toMatch(/原资金预测/);
    expect(home.ui.placeholder).not.toMatch(/原资金预测/);
    expect(home.ui.subtitle).not.toMatch(/原资金预测/);
    expect(home.quickActions ?? []).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ label: '资金头寸管理' }),
        expect.objectContaining({ label: '融资管理助手' })
      ])
    );
  });
});

describe('summarizeTodos 纯函数（useTaskQueue 派生）', () => {
  it('按 kind 分组任务行', () => {
    const tasks: import('../services/tasks/task-store').TaskRow[] = [
      { agentKey: 'financing', kind: 'review', label: '融资管理助手 · 审阅', href: '/upload-review?target=financing', progress: 50, stage: '审阅确认' },
      { agentKey: 'forecast', kind: 'upload', label: '资金头寸管理 · 上传', href: '/upload-review?target=forecast', progress: 25, stage: '资料上传' },
      { agentKey: 'analysis', kind: 'analysis', label: '数据指标动态看板 · 分析', href: '/analysis', progress: 100, stage: '持续追踪' },
      { agentKey: 'bill', kind: 'review', label: '票据管理助手 · 审阅', href: '/upload-review?target=bill', progress: 50, stage: '审阅确认' }
    ];
    const summary = summarizeTodos(tasks);
    expect(summary.upload.map(task => task.agentKey)).toEqual(['forecast']);
    expect(summary.review.map(task => task.agentKey)).toEqual(['financing', 'bill']);
    expect(summary.analysis.map(task => task.agentKey)).toEqual(['analysis']);
  });
});
