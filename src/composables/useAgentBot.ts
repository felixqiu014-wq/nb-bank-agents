import { onBeforeUnmount, onMounted, shallowRef, type Ref, type ShallowRef } from 'vue';
import type { BotRuntime } from '../bot';
import type { BotAdapterLike, BotConfig, BotRuntimeLike } from '../types/bot';

export interface AgentBotOptions {
  botKey: string;
  root: Ref<HTMLElement | null>;
  getConfig: () => BotConfig | undefined;
  buildConfig: (baseConfig: BotConfig) => BotConfig;
  getContext?: () => Record<string, unknown>;
  actions?: Record<string, (
    params: Record<string, unknown>,
    runtime: BotRuntimeLike
  ) => unknown | Promise<unknown>>;
  send?: BotAdapterLike['send'];
  onError?: (error: unknown) => void;
  autoMount?: boolean;
}

export interface AgentBotController {
  runtime: ShallowRef<BotRuntime | null>;
  mount: () => Promise<void>;
  destroy: () => void;
}

/** 页面只提供业务配置和 adapter，Runtime 的完整生命周期由 composable 管理。 */
export function useAgentBot(options: AgentBotOptions): AgentBotController {
  const runtime = shallowRef<BotRuntime | null>(null);

  let mountGeneration = 0;

  function destroy(): void {
    mountGeneration += 1;
    runtime.value?.destroy();
    runtime.value = null;
  }

  async function mount(): Promise<void> {
    const baseConfig = options.getConfig();
    const root = options.root.value;
    if (!baseConfig || !root) {
      options.onError?.(new Error(`未找到机器人配置或挂载点：${options.botKey}`));
      return;
    }

    const generation = ++mountGeneration;
    runtime.value?.destroy();
    runtime.value = null;

    try {
      // 机器人包含 DOMPurify、文件上传和对话运行时，不应进入看板首屏依赖图。
      const { mountBot, registerBot } = await import('../bot');
      if (generation !== mountGeneration || !options.root.value) return;
      registerBot(options.botKey, options.buildConfig(baseConfig));
      if (generation !== mountGeneration || !options.root.value) return;
      runtime.value = mountBot(options.botKey, options.root.value, {
        actions: options.actions,
        send: options.send,
        getContext: options.getContext
      });
    } catch (error) {
      if (generation === mountGeneration) options.onError?.(error);
    }
  }

  if (options.autoMount !== false) onMounted(mount);
  onBeforeUnmount(destroy);

  return { runtime, mount, destroy };
}
