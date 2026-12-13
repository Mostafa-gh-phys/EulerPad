import type {ThemeMode} from '../types/notebook';

export interface ThemeDefinition {
  id: ThemeMode;
  label: string;
  category: 'day' | 'night' | 'auto';
  description: string;
  swatchBg: string;
  swatchSurface: string;
  swatchAccent: string;
  paperBg: string;
  paperGrid: string;
  paperMargin: string;
}

export const THEME_DEFINITIONS: ThemeDefinition[] = [
  {
    id: 'day-paper',
    label: 'Crisp Daylight',
    category: 'day',
    description: 'Clean porcelain slate and crisp cobalt ink',
    swatchBg: '#F8FAFC',
    swatchSurface: '#FFFFFF',
    swatchAccent: '#2563EB',
    paperBg: '#FFFFFF',
    paperGrid: '#CBD5E1',
    paperMargin: '#FCA5A5',
  },
  {
    id: 'day-sepia',
    label: 'Warm Parchment',
    category: 'day',
    description: 'Eye-comfort archival cream & antique amber',
    swatchBg: '#F4EFE4',
    swatchSurface: '#FCF9F1',
    swatchAccent: '#B45309',
    paperBg: '#FCF9F1',
    paperGrid: '#DDD3BE',
    paperMargin: '#D97706',
  },
  {
    id: 'day-sage',
    label: 'Sage Botanical',
    category: 'day',
    description: 'Soft mineral mint lab surface for long study',
    swatchBg: '#EFF5F1',
    swatchSurface: '#F9FCFA',
    swatchAccent: '#0D9488',
    paperBg: '#F9FCFA',
    paperGrid: '#CBE0D5',
    paperMargin: '#14B8A6',
  },
  {
    id: 'night-midnight',
    label: 'Midnight Slate',
    category: 'night',
    description: 'Deep navy slate with high-clarity sky blue',
    swatchBg: '#090E1A',
    swatchSurface: '#111827',
    swatchAccent: '#38BDF8',
    paperBg: '#111827',
    paperGrid: '#334155',
    paperMargin: '#7F1D1D',
  },
  {
    id: 'night-nord',
    label: 'Arctic Nord',
    category: 'night',
    description: 'Calm polar twilight with glacial cyan ink',
    swatchBg: '#242933',
    swatchSurface: '#2E3440',
    swatchAccent: '#88C0D0',
    paperBg: '#2B303B',
    paperGrid: '#434C5E',
    paperMargin: '#BF616A',
  },
  {
    id: 'night-obsidian',
    label: 'Obsidian Chalk',
    category: 'night',
    description: 'True dark OLED slate with warm amber contrast',
    swatchBg: '#07080B',
    swatchSurface: '#101218',
    swatchAccent: '#F59E0B',
    paperBg: '#0D0F14',
    paperGrid: '#262B36',
    paperMargin: '#92400E',
  },
  {
    id: 'system',
    label: 'System Auto',
    category: 'auto',
    description: 'Follows your OS light or dark appearance',
    swatchBg: '#94A3B8',
    swatchSurface: '#E2E8F0',
    swatchAccent: '#2563EB',
    paperBg: '#FFFFFF',
    paperGrid: '#CBD5E1',
    paperMargin: '#FCA5A5',
  },
];

export function normalizeThemeMode(
  theme: ThemeMode,
  systemDark: boolean
): Exclude<ThemeMode, 'light' | 'dark' | 'system'> {
  if (theme === 'light') return 'day-paper';
  if (theme === 'dark') return 'night-midnight';
  if (theme === 'system') return systemDark ? 'night-midnight' : 'day-paper';
  return theme;
}

export function isNightTheme(theme: ThemeMode, systemDark: boolean): boolean {
  const resolved = normalizeThemeMode(theme, systemDark);
  return resolved.startsWith('night-');
}

export function getThemeDefinition(
  theme: ThemeMode,
  systemDark = false
): ThemeDefinition {
  const resolved = normalizeThemeMode(theme, systemDark);
  return (
    THEME_DEFINITIONS.find((t) => t.id === resolved) ?? THEME_DEFINITIONS[0]
  );
}
