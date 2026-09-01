// AI 配置页 · 导出配置按钮纵向工作流复原（C4 恢复）测试
// 覆盖：标题栏动作区提供「导出配置」入口（与保存/恢复默认同级，不再收进轨道工具区）；
//       导出 ai-config.json，内容为当前配置（JSON Blob 真实下载）。
import { nextTick } from 'vue';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mount } from '@vue/test-utils';
import { STORAGE_KEY } from '../bot/ai-config-data';

/** jsdom 的 Blob 无 text()，用 FileReader 读取内容。 */
function readBlobText(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsText(blob);
  });
}

describe('AiConfigView 导出配置恢复（T26-P2）', () => {
  let createObjectUrl: ReturnType<typeof vi.fn>;
  let createElementSpy: { mockRestore(): void };
  let lastAnchor: HTMLAnchorElement | null = null;

  beforeEach(() => {
    localStorage.clear();
    lastAnchor = null;
    createObjectUrl = vi.fn((_blob: Blob) => `blob:mock-${Math.random().toString(36).slice(2)}`);
    URL.createObjectURL = createObjectUrl as unknown as typeof URL.createObjectURL;
    URL.revokeObjectURL = vi.fn() as unknown as typeof URL.revokeObjectURL;
    // 先在 spy 前保存原生实现，避免 mock 内部递归调用自身。
    const nativeCreateElement = document.createElement.bind(document);
    createElementSpy = vi.spyOn(document, 'createElement').mockImplementation((tag: string) => {
      const el = nativeCreateElement(tag);
      if (tag === 'a') {
        lastAnchor = el as HTMLAnchorElement;
        el.click = vi.fn();
      }
      return el;
    });
    if (!window.requestAnimationFrame) {
      window.requestAnimationFrame = callback => window.setTimeout(callback, 0);
    }
  });

  afterEach(() => {
    localStorage.clear();
    createElementSpy.mockRestore();
    URL.createObjectURL = undefined as unknown as typeof URL.createObjectURL;
    URL.revokeObjectURL = undefined as unknown as typeof URL.revokeObjectURL;
  });

  it('标题栏动作区提供导出配置入口，导出 ai-config.json 且内容为当前配置', async () => {
    // 预置一条 localStorage 配置（覆盖默认），导出内容应包含覆盖值
    localStorage.setItem(STORAGE_KEY, JSON.stringify({
      version: 1,
      bots: { home: { name: '自定义首页助手', subtitle: '自定义副标题' } }
    }));

    const { default: AiConfigView } = await import('./AiConfigView.vue');
    const wrapper = mount(AiConfigView, {
      global: { stubs: { RouterLink: { template: '<a><slot /></a>' } } }
    });
    await nextTick();

    // 标题栏动作区出现「导出配置」按钮（与保存/恢复默认同级，C4 动作分级恢复）
    const exportBtn = wrapper.findAll('.actions .btn').find(btn => btn.text().includes('导出配置'));
    expect(exportBtn).toBeTruthy();
    await exportBtn?.trigger('click');
    await nextTick();

    // 轨道不再承载导出工具（无重复入口）
    expect(wrapper.find('.sr-export').exists()).toBe(false);

    // JSON Blob 下载：文件名 ai-config.json + 内容为当前配置（含 localStorage 覆盖值）
    expect(createObjectUrl).toHaveBeenCalledTimes(1);
    const blob = createObjectUrl.mock.calls[0][0] as Blob;
    expect(blob.type).toContain('application/json');
    const content = JSON.parse(await readBlobText(blob)) as { bots: { home: { name: string } } };
    expect(content.bots.home.name).toBe('自定义首页助手');
    expect(lastAnchor?.download).toBe('ai-config.json');
    expect(lastAnchor?.href).toMatch(/^blob:/);
  });
});
