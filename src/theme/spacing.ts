/**
 * Spacing on a 4pt grid.
 * Usage: spacing[4] = 16px
 */

export const spacing = {
  0: 0,
  0.5: 2,
  1: 4,
  2: 8,
  3: 12,
  4: 16,
  5: 20,
  6: 24,
  7: 28,
  8: 32,
  9: 36,
  10: 40,
  12: 48,
  14: 56,
  16: 64,
} as const;

export const radii = {
  card: 22,
  button: 16,
  chip: 999,
  input: 16,
  modal: 24,
} as const;

export const shadow = {
  card: {
    shadowColor: '#8B67D6',
    shadowOpacity: 0.08,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 6 },
    elevation: 4,
  },
  small: {
    shadowColor: '#8B67D6',
    shadowOpacity: 0.06,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 3 },
    elevation: 2,
  },
  tab: {
    shadowColor: '#8B67D6',
    shadowOpacity: 0.1,
    shadowRadius: 20,
    shadowOffset: { width: 0, height: -4 },
    elevation: 8,
  },
} as const;
