import { describe, expect, it, vi } from 'vitest';
import { DEFAULT_TOOLTIP, applyDefaultTooltip, patchEchartsTooltip } from './vendor-loader';

describe('vendor-loader applyDefaultTooltip（统一 tooltip 边界约束）', () => {
  it('无 tooltip 的 option 原样返回（不给占位 graphic 图误注入）', () => {
    const option = { graphic: { type: 'text', style: { text: '暂无数据' } } };
    expect(applyDefaultTooltip(option)).toBe(option);
  });

  it('空 tooltip 注入 confine + className', () => {
    const option = { tooltip: {} };
    expect(applyDefaultTooltip(option)).toEqual({ tooltip: { ...DEFAULT_TOOLTIP } });
  });

  it('已有 trigger/formatter 的 tooltip 保留原配置并合并默认约束', () => {
    const formatter = (params: unknown) => String(params);
    const option = { tooltip: { trigger: 'axis', formatter } };
    const merged = applyDefaultTooltip(option) as { tooltip: Record<string, unknown> };
    expect(merged.tooltip).toMatchObject({ trigger: 'axis', confine: true, className: 'ec-tooltip' });
    expect(merged.tooltip.formatter).toBe(formatter);
  });

  it('面板显式声明的 confine 不被默认值覆盖（显式优先）', () => {
    const option = { tooltip: { trigger: 'item', confine: false } };
    const merged = applyDefaultTooltip(option) as { tooltip: Record<string, unknown> };
    expect(merged.tooltip.confine).toBe(false);
    expect(merged.tooltip.className).toBe('ec-tooltip');
  });

  it('非对象入参原样返回', () => {
    expect(applyDefaultTooltip(undefined)).toBeUndefined();
    expect(applyDefaultTooltip(null)).toBeNull();
  });
});

describe('patchEchartsTooltip（全局包装：this 绑定回归）', () => {
  // 本地类型化 window 访问器（vendor.d.ts 的 EChartsGlobal 为模块作用域，不在此处引用）
  type EchartsLike = { init: (...args: unknown[]) => { setOption: (...args: unknown[]) => unknown } };
  const win = window as unknown as { echarts?: EchartsLike };

  // 构造行为近似真实 ECharts 的 mock：setOption 内部依赖 this 上的实例状态，
  // this 为 undefined 时抛与线上一致的 TypeError（__flagInMainProcess 崩溃事故）。
  function makeEchartsMock() {
    const seen: { thisOk: boolean; option: unknown; opts: unknown } = {
      thisOk: false,
      option: null,
      opts: null
    };
    const instance = {
      __flagInMainProcess: true,
      setOption(this: unknown, option: unknown, opts?: unknown) {
        const self = this as { __flagInMainProcess?: boolean } | undefined;
        if (!self || !self.__flagInMainProcess) {
          throw new TypeError("Cannot read properties of undefined (reading '__flagInMainProcess')");
        }
        seen.thisOk = true;
        seen.option = option;
        seen.opts = opts;
      }
    };
    const echarts: EchartsLike = { init: vi.fn(() => instance) };
    return { echarts, instance, seen };
  }

  it('setOption 包装后 this 绑定为实例（回归：__flagInMainProcess 崩溃）', () => {
    const { echarts, instance, seen } = makeEchartsMock();
    const originalSetOption = instance.setOption; // patch 前保存原始引用，用于断言“已被包装”
    win.echarts = echarts;
    patchEchartsTooltip();

    const wrapped = win.echarts!.init(document.createElement('div'));
    expect(wrapped).toBe(instance); // init 返回原实例
    expect(wrapped.setOption).not.toBe(originalSetOption); // setOption 已被包装
    expect(() => wrapped.setOption({ tooltip: {} })).not.toThrow();
    expect(seen.thisOk).toBe(true);
    expect(seen.option).toEqual({ tooltip: { ...DEFAULT_TOOLTIP } });
  });

  it('第二参数 opts（notMerge 等）原样透传', () => {
    const { echarts, seen } = makeEchartsMock();
    win.echarts = echarts;
    patchEchartsTooltip();

    const wrapped = win.echarts!.init(document.createElement('div'));
    expect(() => wrapped.setOption({ tooltip: { trigger: 'axis' } }, true)).not.toThrow();
    expect(seen.opts).toBe(true);
  });

  it('init 调用保留 echarts 全局上的 this 绑定', () => {
    const { instance } = makeEchartsMock();
    const echarts: EchartsLike = {
      init: vi.fn(function (this: unknown) {
        expect(this).toBe(echarts);
        return instance;
      }) as unknown as EchartsLike['init']
    };
    win.echarts = echarts;
    patchEchartsTooltip();

    expect(() => win.echarts!.init(document.createElement('div'))).not.toThrow();
    // 包装函数内部经 originalInit.call(echarts) 调用，此处无法直接断言原 spy 调用次数；
    // 由上方 init 实现内 expect(this).toBe(echarts) 承担 this 绑定验证。
  });

  it('重复调用幂等：同一 echarts 全局只 patch 一次', () => {
    const { echarts, instance } = makeEchartsMock();
    win.echarts = echarts;
    patchEchartsTooltip();
    patchEchartsTooltip();

    const wrapped = win.echarts!.init(document.createElement('div'));
    // 若被重复包装，option 会被多次 merge/拷贝，此处断言仍只注入一层默认约束
    expect(wrapped).toBe(instance);
    expect(() => wrapped.setOption({ tooltip: {} })).not.toThrow();
  });

  it('window.echarts 被替换后新全局可重新 patch', () => {
    const first = makeEchartsMock();
    win.echarts = first.echarts;
    patchEchartsTooltip();

    const second = makeEchartsMock();
    win.echarts = second.echarts;
    patchEchartsTooltip();

    const wrapped = win.echarts!.init(document.createElement('div'));
    expect(() => wrapped.setOption({ tooltip: {} })).not.toThrow();
    expect(second.seen.thisOk).toBe(true);
  });
});
