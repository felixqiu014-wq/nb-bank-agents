import { computed, ref } from 'vue';
import {
  applyPlatformAppearance,
  DEFAULT_PLATFORM_APPEARANCE,
  loadPlatformAppearance,
  savePlatformAppearance,
  type PlatformAppearance
} from '../domain/platform-appearance';

const appearance = ref<PlatformAppearance>(loadPlatformAppearance());
applyPlatformAppearance(appearance.value);

export function usePlatformAppearance() {
  const platformLogo = computed(() => appearance.value.platformLogo);

  function setAppearance(next: PlatformAppearance): void {
    appearance.value = { ...next };
    savePlatformAppearance(appearance.value);
    applyPlatformAppearance(appearance.value);
  }

  function resetAppearance(): void {
    setAppearance({ ...DEFAULT_PLATFORM_APPEARANCE });
  }

  return { appearance, platformLogo, setAppearance, resetAppearance };
}
