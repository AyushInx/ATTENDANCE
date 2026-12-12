/**
 * Typography tokens
 * Playfair Display for headings & numbers, Nunito for body/UI.
 */

export const fontFamily = {
  headingRegular: 'PlayfairDisplay_400Regular',
  heading: 'PlayfairDisplay_600SemiBold',
  headingBold: 'PlayfairDisplay_700Bold',
  body: 'Nunito_400Regular',
  bodySemiBold: 'Nunito_600SemiBold',
  bodyBold: 'Nunito_700Bold',
} as const;

export const fontSize = {
  screenTitle: 28,
  sectionTitle: 20,
  body: 15,
  bodySmall: 13,
  caption: 12,
  percentageLarge: 36,
  percentageSmall: 24,
  button: 15,
  input: 15,
  tab: 11,
} as const;

export const lineHeight = {
  screenTitle: 36,
  sectionTitle: 28,
  body: 22,
  caption: 16,
} as const;
