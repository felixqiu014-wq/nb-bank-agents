// Vendor 懒加载器：按需加载仍以浏览器全局方式提供的大体积第三方库。

const vendorBase = '/vendor';
type VendorKey = 'echarts' | 'docx' | 'xlsx';
const ready: Partial<Record<VendorKey, Promise<void>>> = {};

function loadScript(src: string): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(`script[data-vendor="${src}"]`);
    if (existing) {
      if (existing.dataset.loaded === 'true') {
        resolve();
        return;
      }
      existing.addEventListener('load', () => resolve(), { once: true });
      existing.addEventListener('error', () => reject(new Error(`加载失败：${src}`)), { once: true });
      return;
    }

    const script = document.createElement('script');
    script.src = src;
    script.dataset.vendor = src;
    script.addEventListener('load', () => {
      script.dataset.loaded = 'true';
      resolve();
    }, { once: true });
    script.addEventListener('error', () => {
      // 删除失败节点，下一次按需加载才能真正重试，而不是复用已失败的 script。
      script.remove();
      reject(new Error(`加载失败：${src}`));
    }, { once: true });
    document.head.appendChild(script);
  });
}

function ensureVendor(key: VendorKey, globalReady: () => boolean, filename: string): Promise<void> {
  if (globalReady()) return Promise.resolve();
  const current = ready[key];
  if (current) return current;

  const loading = loadScript(`${vendorBase}/${filename}`).catch(error => {
    delete ready[key];
    throw error;
  });
  ready[key] = loading;
  return loading;
}

/* ---------- 统一 tooltip 边界约束（全站图表共用，一处配置） ---------- */

/** 默认 tooltip 约束：ECharts 内置 confine（不超出容器/视口）+ 统一类名（样式见 system.css .ec-tooltip）。 */
export const DEFAULT_TOOLTIP: Record<string, unknown> = {
  confine: true,
  className: 'ec-tooltip'
};

/** 给 ECharts option 合并统一 tooltip 边界约束：保留面板已有的 trigger/formatter 等配置，
 *  仅叠加 confine + className；无 tooltip 的 option（如占位 graphic 图）原样返回，避免误注入。 */
export function applyDefaultTooltip(option: unknown): unknown {
  if (!option || typeof option !== 'object') return option;
  const record = option as Record<string, unknown>;
  const tooltip = record.tooltip;
  if (tooltip && typeof tooltip === 'object') {
    return { ...record, tooltip: { ...DEFAULT_TOOLTIP, ...(tooltip as Record<string, unknown>) } };
  }
  return record;
}

/** 记录已被 patch 的 echarts 全局对象（WeakSet，随 window.echarts 替换自动失效，比单一布尔更健壮）。 */
const patchedEcharts = new WeakSet<object>();

/** 一次性安装：包装 echarts.init，让所有实例的 setOption 自动合并统一 tooltip 边界约束。
 *  各图表面板零散配置（含未来新增图表）统一被覆盖，无需逐个改动。
 *
 *  注意：包装函数内对原始方法必须用 .call(instance) / .call(echarts) 保留 this 绑定——
 *  ECharts 的 setOption 内部依赖实例上下文（如读取 this.__flagInMainProcess），
 *  若以裸函数引用直接调用，this 将为 undefined，导致所有图表渲染崩溃（历史事故）。 */
export function patchEchartsTooltip(): void {
  // EChartsInstance 为 vendor.d.ts 模块作用域类型，此处用内联最小契约即可。
  const echarts = window.echarts as unknown as
    | { init: (...args: unknown[]) => { setOption: (...args: unknown[]) => unknown } }
    | undefined;
  if (!echarts || patchedEcharts.has(echarts)) return;
  patchedEcharts.add(echarts);
  const originalInit = echarts.init;
  echarts.init = (...args: unknown[]): { setOption: (...args: unknown[]) => unknown } => {
    const instance = originalInit.call(echarts, ...args);
    const originalSetOption = instance.setOption;
    if (typeof originalSetOption === 'function') {
      instance.setOption = (option: unknown, opts?: unknown): void => {
        originalSetOption.call(instance, applyDefaultTooltip(option), opts);
      };
    }
    return instance;
  };
}

export function ensureEcharts(): Promise<void> {
  return ensureVendor('echarts', () => Boolean(window.echarts), 'echarts.min.js').then(() => {
    // vendor 就绪后安装统一 tooltip 注入（幂等）；已就绪（缓存命中）路径同样会执行。
    patchEchartsTooltip();
  });
}

export function ensureDocx(): Promise<void> {
  return ensureVendor('docx', () => Boolean(window.docx), 'docx.umd.js');
}

export function ensureXLSX(): Promise<void> {
  return ensureVendor('xlsx', () => Boolean(window.XLSX), 'xlsx.full.min.js');
}
