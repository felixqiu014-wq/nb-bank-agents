// 资金头寸管理页 · 导出按钮纵向工作流复原（FC-06 恢复）测试
// 覆盖：主图卡 foot「一键下载」存在并可触发真实导出；打开底表穿透模态后「一键下载」按钮存在并导出；
//       快照区/断言卡正常 + 轨道不再承载导出工具（无重复入口）。
import { nextTick } from 'vue';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mount } from '@vue/test-utils';

// 确认数据 key（与 review-dataset-store.reviewDatasetKey('forecast') 一致）
const FORECAST_KEY = 'bon_review_confirmed_dataset_v3_forecast';

const xlsxWriteFile = vi.hoisted(() => vi.fn());
const chartClickHandler = vi.hoisted(() => ({
  current: null as ((params: { dataIndex?: number }) => void) | null
}));

vi.mock('../utils/vendor-loader', () => ({
  ensureEcharts: vi.fn(async () => {
    const chart = () => ({
      setOption: vi.fn(),
      resize: vi.fn(),
      dispose: vi.fn(),
      off: vi.fn(),
      on: vi.fn((event: string, handler: unknown) => {
        if (event === 'click') chartClickHandler.current = handler as (params: { dataIndex?: number }) => void;
      })
    });
    window.echarts = { init: chart, getInstanceByDom: () => undefined };
  }),
  ensureXLSX: vi.fn(async () => {
    window.XLSX = {
      utils: {
        aoa_to_sheet: vi.fn(() => ({})),
        book_new: vi.fn(() => ({})),
        book_append_sheet: vi.fn()
      },
      writeFile: xlsxWriteFile
    } as unknown as typeof window.XLSX;
  })
}));

vi.mock('../bot/index', () => ({
  registerBot: vi.fn(),
  mountBot: vi.fn(() => ({ destroy: vi.fn() }))
}));

/** 最小 forecast 确认数据集：客户验收配置键值对 + 三条现金流事件（经营×2、筹资×1）。 */
const forecastFixture = {
  version: 3,
  metadataVersion: '0.1.0',
  target: 'forecast',
  confirmedAt: '2026-08-13T10:00:00.000Z',
  files: [],
  tables: [
    {
      tableId: 'cashflowEvent',
      records: [
        // 客户验收配置键值对（field_1=键、field_2=值，纯中文键）
        { field_1: '起始可用资金', field_2: '1000万' },
        { field_1: '安全线', field_2: '200万' },
        { field_1: '预测起始日', field_2: '2026-08-13' },
        { field_1: '已批未提授信', field_2: '500万' },
        { field_1: '票据资产存量', field_2: '300万' },
        // 现金流事件（field_1=日期、field_2=方向、field_3=类别、field_4=事项、field_5=金额、field_6=依据）
        { field_1: '2026-08-13', field_2: '流入', field_3: '经营活动', field_4: '日常经营回款', field_5: '100万', field_6: '银企直联 · 流水汇总' },
        { field_1: '2026-08-14', field_2: '流出', field_3: '经营活动', field_4: '供应商付款', field_5: '60万', field_6: '采购合同' },
        { field_1: '2026-08-15', field_2: '流入', field_3: '筹资活动', field_4: '银行借款到账', field_5: '300万', field_6: '借款合同' }
      ]
    },
    { tableId: 'bankBalance', records: [] },
    { tableId: 'receivablePlan', records: [] },
    { tableId: 'payablePlan', records: [] },
    { tableId: 'billAsset', records: [] },
    { tableId: 'forecastCredit', records: [] }
  ],
  documents: [],
  extractions: { schemaVersion: '1', fields: [], errors: [] }
};

async function mountView(): Promise<ReturnType<typeof mount>> {
  const { default: ForecastView } = await import('./ForecastView.vue');
  const wrapper = mount(ForecastView, {
    global: {
      stubs: {
        RouterLink: { template: '<a><slot /></a>' }
      }
    }
  });
  await nextTick();
  return wrapper;
}

/** 等待 onMounted 图表加载链（120ms 定时器 + ensureEcharts.then）完成后返回。 */
async function waitForCharts(): Promise<void> {
  await new Promise(resolve => setTimeout(resolve, 220));
  await nextTick();
}

describe('ForecastView 底表穿透「一键下载」恢复（T26-P0）', () => {
  beforeEach(() => {
    localStorage.clear();
    localStorage.setItem(FORECAST_KEY, JSON.stringify(forecastFixture));
    chartClickHandler.current = null;
    xlsxWriteFile.mockReset();
    if (!window.requestAnimationFrame) {
      window.requestAnimationFrame = callback => window.setTimeout(callback, 0);
    }
  });

  afterEach(() => {
    localStorage.clear();
    chartClickHandler.current = null;
  });

  it('打开底表穿透模态后「一键下载」按钮存在，点击触发真实 XLSX 导出', async () => {
    const wrapper = await mountView();
    await waitForCharts();

    // 回归约束：断言卡仍在（结论先行 + 3 张断言卡不因恢复按钮受影响）
    expect(wrapper.text()).toContain('预计预测期最低水位');

    // 模拟主图节点点击 → 打开「预测节点底表穿透」模态
    expect(chartClickHandler.current).toBeTruthy();
    chartClickHandler.current?.({ dataIndex: 0 });
    await nextTick();

    expect(wrapper.text()).toContain('预测节点底表穿透');
    expect(wrapper.find('.detail-table tbody tr').exists()).toBe(true);
    const downloadBtn = wrapper.get('[data-test="forecast-detail-download"]');
    expect(downloadBtn.text()).toContain('一键下载');

    // 点击一键下载 → 复用 downloadDetail('xlsx')：真实 XLSX 下载（.xlsx 文件名）+ Toast 导出行数
    await downloadBtn.trigger('click');
    await new Promise(resolve => setTimeout(resolve, 30));
    await nextTick();

    expect(xlsxWriteFile).toHaveBeenCalledTimes(1);
    expect(String(xlsxWriteFile.mock.calls[0][1])).toMatch(/\.xlsx$/);
    expect(wrapper.text()).toContain('已导出');
  });

  it('主图 foot「一键下载」可达 + 快照区正常（回归约束，导出已归位主图动作区）', async () => {
    const wrapper = await mountView();
    await waitForCharts();

    // SnapshotCapsule 快照区正常渲染
    expect(wrapper.find('.snap-capsule').exists()).toBe(true);

    // 主图卡 foot 一键下载按钮（FC-06 恢复：导出按纵向工作流归位主图动作区，不再收进轨道工具区）
    const mainDownload = wrapper.get('[data-test="forecast-main-download"]');
    expect(mainDownload.text()).toContain('一键下载');
    await mainDownload.trigger('click');
    await new Promise(resolve => setTimeout(resolve, 30));
    await nextTick();

    expect(xlsxWriteFile).toHaveBeenCalled();
    expect(String(xlsxWriteFile.mock.calls[0][1])).toMatch(/\.xlsx$/);

    // 轨道不再承载导出工具（工具区仅保留回顶），避免重复入口
    expect(wrapper.find('.sr-export').exists()).toBe(false);
  });
});

describe('ForecastView · 只读查看模式（任务链路进入）', () => {
  beforeEach(() => {
    localStorage.clear();
    localStorage.setItem(FORECAST_KEY, JSON.stringify(forecastFixture));
    if (!window.requestAnimationFrame) {
      window.requestAnimationFrame = callback => window.setTimeout(callback, 0);
    }
  });

  afterEach(() => {
    localStorage.clear();
  });

  it('mode=readonly 时隐藏上传/沙盘/手工调整操作，保留下载与查看', async () => {
    const { default: ForecastView } = await import('./ForecastView.vue');
    const { routeLocationKey } = await import('vue-router');
    const wrapper = mount(ForecastView, {
      global: {
        provide: {
          [routeLocationKey as symbol]: { query: { mode: 'readonly' } }
        },
        stubs: {
          RouterLink: { template: '<a><slot /></a>' }
        }
      }
    });
    await nextTick();
    await waitForCharts();

    // 页头「＋ 上传资料」隐藏
    expect(wrapper.find('.back-upload-btn').exists()).toBe(false);
    // 沙盘操作区（手工调整/沙盘推演/一键覆盖）隐藏
    expect(wrapper.find('.sandbox-actions').exists()).toBe(false);
    // 条件删除、历史删除按钮隐藏
    expect(wrapper.find('.chip-x').exists()).toBe(false);
    expect(wrapper.find('.hi-x').exists()).toBe(false);
    // 快照回滚胶囊隐藏
    expect(wrapper.find('.snap-capsule').exists()).toBe(false);
    // 主图一键下载（导出）保留
    expect(wrapper.get('[data-test="forecast-main-download"]').text()).toContain('一键下载');
    // 断言卡正常渲染
    expect(wrapper.text()).toContain('预计预测期最低水位');

    wrapper.unmount();
  });

  it('无 mode=readonly 时保持完整功能（对照组）', async () => {
    const wrapper = await mountView();

    expect(wrapper.find('.back-upload-btn').exists()).toBe(true);
    expect(wrapper.find('.sandbox-actions').exists()).toBe(true);

    wrapper.unmount();
  });
});
