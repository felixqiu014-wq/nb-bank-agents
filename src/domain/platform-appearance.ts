export interface PlatformAppearance {
  platformLogo: string;
  robotLogo: string;
  theme: AppearanceThemeKey;
}

export type AppearanceThemeKey = 'orange' | 'blue' | 'green' | 'red' | 'ink';

export interface AppearanceTheme {
  key: AppearanceThemeKey;
  label: string;
  description: string;
  color: string;
  warm: string;
  soft: string;
  deep: string;
}

export const PLATFORM_APPEARANCE_STORAGE_KEY = 'bon_platform_appearance_v1';
export const DEFAULT_PLATFORM_APPEARANCE: PlatformAppearance = {
  platformLogo: '/assets/bon-logo.png',
  robotLogo: '/assets/bon-logo.png',
  theme: 'orange'
};

export const APPEARANCE_THEMES: AppearanceTheme[] = [
  { key: 'orange', label: '暖橙', description: '沿用当前平台识别色', color: '#ff8503', warm: '#f5821f', soft: '#ffb60a', deep: '#b25e00' },
  { key: 'blue', label: '深海蓝', description: '稳重、清晰的工作色调', color: '#2672c8', warm: '#3d8bdd', soft: '#78b4ed', deep: '#18508f' },
  { key: 'green', label: '松柏绿', description: '克制、可靠的运营色调', color: '#2c8a68', warm: '#42a77f', soft: '#79c5a5', deep: '#1e644b' },
  { key: 'red', label: '朱砂红', description: '强调行动和风险提示', color: '#c4513b', warm: '#d86a52', soft: '#ef9b84', deep: '#8f3425' },
  { key: 'ink', label: '砚墨黑', description: '低彩度、专注内容本身', color: '#5d5a54', warm: '#77736b', soft: '#aaa59b', deep: '#3d3a35' }
];

export function appearanceTheme(key: AppearanceThemeKey): AppearanceTheme {
  return APPEARANCE_THEMES.find(theme => theme.key === key) || APPEARANCE_THEMES[0];
}

function isAppearanceThemeKey(value: unknown): value is AppearanceThemeKey {
  return APPEARANCE_THEMES.some(theme => theme.key === value);
}

function isImageSource(value: unknown): value is string {
  return typeof value === 'string' && (value.startsWith('/') || value.startsWith('data:image/'));
}

export function loadPlatformAppearance(storage: Storage = window.localStorage): PlatformAppearance {
  const raw = storage.getItem(PLATFORM_APPEARANCE_STORAGE_KEY);
  if (!raw) return { ...DEFAULT_PLATFORM_APPEARANCE };
  try {
    const value: unknown = JSON.parse(raw);
    if (!value || typeof value !== 'object') return { ...DEFAULT_PLATFORM_APPEARANCE };
    const candidate = value as Partial<PlatformAppearance>;
    return {
      platformLogo: isImageSource(candidate.platformLogo) ? candidate.platformLogo : DEFAULT_PLATFORM_APPEARANCE.platformLogo,
      robotLogo: isImageSource(candidate.robotLogo) ? candidate.robotLogo : DEFAULT_PLATFORM_APPEARANCE.robotLogo,
      theme: isAppearanceThemeKey(candidate.theme) ? candidate.theme : DEFAULT_PLATFORM_APPEARANCE.theme
    };
  } catch {
    return { ...DEFAULT_PLATFORM_APPEARANCE };
  }
}

export function savePlatformAppearance(appearance: PlatformAppearance, storage: Storage = window.localStorage): void {
  storage.setItem(PLATFORM_APPEARANCE_STORAGE_KEY, JSON.stringify(appearance));
}

function hexToRgb(hex: string): string {
  const normalized = hex.replace('#', '');
  const value = Number.parseInt(normalized, 16);
  return `${value >> 16}, ${value >> 8 & 255}, ${value & 255}`;
}

export function applyPlatformAppearance(appearance: PlatformAppearance): void {
  const theme = appearanceTheme(appearance.theme);
  const root = document.documentElement;
  root.style.setProperty('--brand', theme.color);
  root.style.setProperty('--brand-warm', theme.warm);
  root.style.setProperty('--brand-soft', theme.soft);
  root.style.setProperty('--brand-deep', theme.deep);
  root.style.setProperty('--brand-faint', `rgba(${hexToRgb(theme.color)}, .08)`);
  root.style.setProperty('--gold', theme.color);
  root.style.setProperty('--gold-soft', theme.soft);
  root.style.setProperty('--gold-deep', theme.deep);
  root.style.setProperty('--gold-faint', `rgba(${hexToRgb(theme.color)}, .32)`);
  root.style.setProperty('--line-gold', `rgba(${hexToRgb(theme.color)}, .45)`);
  root.style.setProperty('--shadow-brand', `0 12px 28px -10px rgba(${hexToRgb(theme.color)}, .35)`);
  const favicon = document.querySelector<HTMLLinkElement>('link[rel~="icon"]');
  if (favicon) favicon.href = appearance.platformLogo;
}

export function getPlatformAppearance(): PlatformAppearance {
  return loadPlatformAppearance();
}
