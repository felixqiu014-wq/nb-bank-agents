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

export function ensureEcharts(): Promise<void> {
  return ensureVendor('echarts', () => Boolean(window.echarts), 'echarts.min.js');
}

export function ensureDocx(): Promise<void> {
  return ensureVendor('docx', () => Boolean(window.docx), 'docx.umd.js');
}

export function ensureXLSX(): Promise<void> {
  return ensureVendor('xlsx', () => Boolean(window.XLSX), 'xlsx.full.min.js');
}
