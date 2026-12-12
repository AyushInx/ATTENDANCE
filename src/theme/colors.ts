/**
 * Design tokens – colors
 * Soft, feminine, calm palette inspired by a pretty paper planner.
 * Import from here; never hard-code hex values in components.
 */

export const colors = {
  background: '#FBF8FF',
  surface: '#FFFFFF',
  surfaceTint: '#F4EDFF',
  primary: '#B79CED',
  primaryDeep: '#8B67D6',
  primarySoft: '#E8DDFB',
  blush: '#F9DDEA',
  lilacMist: '#EFE7FB',
  text: '#2E2540',
  textMuted: '#7C7191',
  border: '#EADFF8',
  present: '#9AD3B0',
  absent: '#E88BA6',
  noClass: '#C9C0DA',
  warning: '#F6C79B',
} as const;

export type ColorToken = keyof typeof colors;

/** Curated pastel palette for subjects – 8 tones with matching tints */
export const subjectColors = [
  { name: 'lavender',   color: '#B79CED', tint: '#EDE6FB' },
  { name: 'orchid',     color: '#D4A5D0', tint: '#F5E8F4' },
  { name: 'blush',      color: '#E8A0B4', tint: '#FBE4EC' },
  { name: 'peach',      color: '#F0B88A', tint: '#FBE9D8' },
  { name: 'butter',     color: '#E8D57E', tint: '#FBF4D6' },
  { name: 'mint',       color: '#8ECFAA', tint: '#DDF3E6' },
  { name: 'sky',        color: '#8BB8E0', tint: '#DDEEF7' },
  { name: 'lilac-grey', color: '#B5ABCA', tint: '#E9E4F2' },
] as const;

export type SubjectColor = (typeof subjectColors)[number];

function parseHexRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((c) => c + c)
          .join('')
      : clean;
  const num = parseInt(full, 16);
  return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
}

/** Derives an rgba() color string from an existing design token hex color. */
export function withAlpha(hex: string, alpha: number): string {
  const [r, g, b] = parseHexRgb(hex);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

/** Derives a darker shade from a pastel design token hex color for readable text. */
export function darkenHex(hex: string, factor: number): string {
  const [r, g, b] = parseHexRgb(hex);
  const scale = Math.max(0, Math.min(1, 1 - factor));
  const dr = Math.round(r * scale);
  const dg = Math.round(g * scale);
  const db = Math.round(b * scale);
  return `rgb(${dr}, ${dg}, ${db})`;
}
