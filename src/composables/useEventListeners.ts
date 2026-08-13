import { onBeforeUnmount, onMounted } from 'vue';

export interface EventBinding {
  target: EventTarget;
  type: string;
  listener: EventListener;
  options?: boolean | AddEventListenerOptions;
}

/** 统一管理页面级 DOM 事件的绑定和卸载，避免业务页遗漏 removeEventListener。 */
export function useEventListeners(bindings: EventBinding[]): void {
  onMounted(() => {
    bindings.forEach(({ target, type, listener, options }) => {
      target.addEventListener(type, listener, options);
    });
  });

  onBeforeUnmount(() => {
    bindings.forEach(({ target, type, listener, options }) => {
      target.removeEventListener(type, listener, options);
    });
  });
}
