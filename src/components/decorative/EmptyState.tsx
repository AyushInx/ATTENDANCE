import React from 'react';
import { StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import Animated, { Easing, FadeInDown } from 'react-native-reanimated';
import Svg, { Circle, G, Line, Path, Rect } from 'react-native-svg';
import { colors, fontFamily, fontSize, lineHeight, spacing } from '../../theme';

export type EmptyStateVariant = 'flower' | 'notebook' | 'teacup';

export interface EmptyStateProps {
  /** Minimal line-art illustration variant. */
  variant?: EmptyStateVariant;
  /** Primary heading shown beneath the illustration. */
  title: string;
  /** Optional muted supporting message. */
  subtitle?: string;
  /** Optional container style override. */
  style?: StyleProp<ViewStyle>;
}

const ILLUSTRATION_SIZE = 104;

function FlowerIllustration() {
  return (
    <Svg width={ILLUSTRATION_SIZE} height={ILLUSTRATION_SIZE} viewBox="0 0 96 96">
      <Path
        d="M50 14 C70 15, 84 32, 82 52 C80 72, 64 84, 46 82 C26 80, 14 64, 16 44 C18 24, 32 13, 50 14 Z"
        fill={colors.lilacMist}
      />
      <G
        stroke={colors.primary}
        strokeWidth={1.6}
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        {/* Stem */}
        <Path d="M48 44 L48 76" fill="none" />
        {/* Leaves */}
        <Path
          d="M48 64 C40 62, 35 56, 36 50 C42 50, 47 56, 48 64 Z"
          fill={colors.primarySoft}
        />
        <Path
          d="M48 58 C56 56, 61 50, 60 44 C54 44, 49 50, 48 58 Z"
          fill={colors.primarySoft}
        />
        {/* Petals */}
        <Path
          d="M48 20 C53 20, 55 27, 51 32 C49 34, 47 34, 45 32 C41 27, 43 20, 48 20 Z"
          fill={colors.primarySoft}
        />
        <Path
          d="M62 29 C65 33, 61 39, 55 39 C53 39, 51 37, 52 35 C54 29, 59 26, 62 29 Z"
          fill={colors.primarySoft}
        />
        <Path
          d="M57 45 C53 48, 47 45, 48 39 C48 37, 50 36, 52 37 C57 39, 60 43, 57 45 Z"
          fill={colors.primarySoft}
        />
        <Path
          d="M39 45 C36 43, 39 39, 44 37 C46 36, 48 37, 48 39 C49 45, 43 48, 39 45 Z"
          fill={colors.primarySoft}
        />
        <Path
          d="M34 29 C37 26, 42 29, 44 35 C45 37, 43 39, 41 39 C35 39, 31 33, 34 29 Z"
          fill={colors.primarySoft}
        />
        {/* Center */}
        <Circle cx={48} cy={35} r={4} fill={colors.lilacMist} />
      </G>
    </Svg>
  );
}

function NotebookIllustration() {
  return (
    <Svg width={ILLUSTRATION_SIZE} height={ILLUSTRATION_SIZE} viewBox="0 0 96 96">
      <Path
        d="M48 14 C68 14, 83 30, 82 50 C81 70, 65 83, 46 82 C26 81, 14 66, 15 46 C16 26, 30 14, 48 14 Z"
        fill={colors.lilacMist}
      />
      <G
        stroke={colors.primary}
        strokeWidth={1.6}
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        {/* Cover */}
        <Rect x={28} y={22} width={40} height={52} rx={6} fill={colors.primarySoft} />
        <Rect x={33} y={22} width={35} height={52} rx={5} fill={colors.lilacMist} />
        {/* Bookmark ribbon */}
        <Path d="M55 22 L55 34 L58.5 31 L62 34 L62 22" fill={colors.primarySoft} />
        {/* Binding rings */}
        <Path d="M25 32 L31 32" fill="none" />
        <Path d="M25 44 L31 44" fill="none" />
        <Path d="M25 56 L31 56" fill="none" />
        <Path d="M25 64 L31 64" fill="none" />
        {/* Ruled planner lines */}
        <Line x1={40} y1={42} x2={61} y2={42} />
        <Line x1={40} y1={50} x2={57} y2={50} />
        <Line x1={40} y1={58} x2={53} y2={58} />
      </G>
    </Svg>
  );
}

function TeacupIllustration() {
  return (
    <Svg width={ILLUSTRATION_SIZE} height={ILLUSTRATION_SIZE} viewBox="0 0 96 96">
      <Path
        d="M49 15 C69 16, 84 31, 82 51 C80 71, 64 83, 45 82 C26 81, 14 65, 16 45 C18 25, 31 14, 49 15 Z"
        fill={colors.lilacMist}
      />
      <G
        stroke={colors.primary}
        strokeWidth={1.6}
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        {/* Steam wisps */}
        <Path d="M40 34 C38 30, 42 26, 40 22" fill="none" />
        <Path d="M52 33 C50 29, 54 25, 52 21" fill="none" />
        {/* Handle */}
        <Path d="M64 46 C71 46, 73 57, 63 59" fill="none" />
        {/* Cup body */}
        <Path
          d="M28 42 L64 42 L62 56 C61 63, 55 68, 46 68 C37 68, 31 63, 30 56 Z"
          fill={colors.primarySoft}
        />
        {/* Rim highlight */}
        <Line x1={32} y1={46} x2={59} y2={46} />
        {/* Saucer */}
        <Path d="M23 72 C32 75, 60 75, 69 72" fill="none" />
      </G>
    </Svg>
  );
}

const ILLUSTRATIONS: Record<EmptyStateVariant, () => React.ReactElement> = {
  flower: FlowerIllustration,
  notebook: NotebookIllustration,
  teacup: TeacupIllustration,
};

/**
 * Centered editorial empty state with simple lilac line-art illustration.
 */
export function EmptyState({
  variant = 'flower',
  title,
  subtitle,
  style,
}: EmptyStateProps) {
  const Illustration = ILLUSTRATIONS[variant];

  return (
    <Animated.View
      entering={FadeInDown.duration(240).easing(Easing.out(Easing.cubic))}
      style={[styles.container, style]}
    >
      <View style={styles.illustrationWrap}>
        <Illustration />
      </View>
      <Text style={styles.title}>{title}</Text>
      {subtitle ? <Text style={styles.subtitle}>{subtitle}</Text> : null}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  container: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing[6],
    paddingVertical: spacing[8],
  },
  illustrationWrap: {
    marginBottom: spacing[4],
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: {
    fontFamily: fontFamily.heading,
    fontSize: fontSize.sectionTitle,
    lineHeight: lineHeight.sectionTitle,
    color: colors.text,
    textAlign: 'center',
    marginBottom: spacing[2],
  },
  subtitle: {
    fontFamily: fontFamily.body,
    fontSize: fontSize.body,
    lineHeight: lineHeight.body,
    color: colors.textMuted,
    textAlign: 'center',
    maxWidth: 280,
  },
});

export default EmptyState;
