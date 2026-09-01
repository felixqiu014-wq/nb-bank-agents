// v2 保留的浏览器 vendor 全局对象暂未 npm 化，先以最小契约描述。

interface EChartsInstance {
  setOption(option: unknown, opts?: unknown): void;
  resize(): void;
  on(event: string, handler: (params: unknown) => void): void;
  off(event: string): void;
  dispose(): void;
}

interface EChartsGlobal {
  init(element: HTMLElement): EChartsInstance;
  getInstanceByDom(element: HTMLElement): EChartsInstance | undefined;
}

interface XlsxGlobal {
  utils: Record<string, (...args: unknown[]) => unknown>;
  read(source: unknown, options?: Record<string, unknown>): unknown;
  writeFile(workbook: unknown, filename: string): void;
}

declare global {
  interface Window {
    echarts?: EChartsGlobal;
    XLSX?: XlsxGlobal;
    marked?: { parse(source: string): string };
    docx?: Record<string, unknown>;
  }
}

export {};
