import { onBeforeUnmount, ref } from 'vue';

export interface ToastController {
  visible: ReturnType<typeof ref<boolean>>;
  text: ReturnType<typeof ref<string>>;
  show: (message: string) => void;
}

/** 统一业务页提示条，避免每个页面重复维护定时器和清理逻辑。 */
export function useToast(duration = 2200): ToastController {
  const visible = ref(false);
  const text = ref('已更新');
  let timer: ReturnType<typeof setTimeout> | undefined;

  function show(message: string): void {
    text.value = message;
    visible.value = true;
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      visible.value = false;
      timer = undefined;
    }, duration);
  }

  onBeforeUnmount(() => {
    if (timer) clearTimeout(timer);
  });

  return { visible, text, show };
}
