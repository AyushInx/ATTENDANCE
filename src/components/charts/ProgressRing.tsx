import React, { useEffect } from 'react';
import {
  StyleProp,
  StyleSheet,
  Text,
  TextStyle,
  View,
} from 'react-native';
import Animated, {
  Easing,
  useAnimatedProps,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import Svg, { Circle, CircleProps } from 'react-native-svg';
import { colors, fontFamily, fontSize } from '../../theme';

const AnimatedCircle = Animated.createAnimatedComponent(Circle);

const ANIMATION_DURATION_MS = 260;
const FADE_DURATION_MS = 240;

export interface ProgressRingProps {
  /** Attendance percentage from 0 to 100, or null when no classes exist. */
  percentage: number | null;
  /** Outer diameter of the ring in pixels. */
  size?: number;
  /** Stroke thickness of the track and progress arc. */
  strokeWidth?: number;
  /** Whether to display the center percentage label. */
  showLabel?: boolean;
  /** Override color for the active progress arc. */
  color?: string;
  /** Optional style overrides for the center percentage number. */
  labelStyle?: StyleProp<TextStyle>;
}

function clampPercentage(value: number | null): number | null {
  if (value === null || !Number.isFinite(value)) {
    return null;
  }
  return Math.min(100, Math.max(0, value));
}

function formatPercentageValue(value: number): string {
  const rounded = Math.round(value * 10) / 10;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
}

/**
 * Circular progress ring for attendance percentage.
 */
export function ProgressRing({
  percentage,
  size = 120,
  strokeWidth = 8,
  showLabel = true,
  color = colors.primary,
  labelStyle,
}: ProgressRingProps) {
  const normalized = clampPercentage(percentage);
  const targetProgress = normalized !== null ? normalized / 100 : 0;

  const center = size / 2;
  const radius = Math.max(0, (size - strokeWidth) / 2);
  const circumference = 2 * Math.PI * radius;

  const progress = useSharedValue(0);
  const containerOpacity = useSharedValue(0);
  const containerTranslateY = useSharedValue(4);

  useEffect(() => {
    containerOpacity.value = withTiming(1, {
      duration: FADE_DURATION_MS,
      easing: Easing.out(Easing.cubic),
    });
    containerTranslateY.value = withTiming(0, {
      duration: FADE_DURATION_MS,
      easing: Easing.out(Easing.cubic),
    });
  }, [containerOpacity, containerTranslateY]);

  useEffect(() => {
    progress.value = withTiming(targetProgress, {
      duration: ANIMATION_DURATION_MS,
      easing: Easing.out(Easing.cubic),
    });
  }, [progress, targetProgress]);

  const containerAnimatedStyle = useAnimatedStyle(() => ({
    opacity: containerOpacity.value,
    transform: [{ translateY: containerTranslateY.value }],
  }));

  const animatedCircleProps = useAnimatedProps<CircleProps>(() => {
    const current = progress.value;
    return {
      strokeDashoffset: circumference * (1 - current),
      strokeOpacity: current <= 0.001 ? 0 : 1,
    };
  });

  // Scale center typography gently only when rendered below the default 120px ring.
  const scaleFactor = size < 100 ? size / 120 : 1;
  const numberFontSize = Math.round(fontSize.percentageLarge * scaleFactor);
  const symbolFontSize = Math.max(
    fontSize.caption,
    Math.round(fontSize.body * scaleFactor)
  );

  const accessibilityLabel =
    normalized !== null
      ? `Attendance ${formatPercentageValue(normalized)} percent`
      : 'No attendance recorded';

  return (
    <Animated.View
      style={[
        styles.container,
        { width: size, height: size },
        containerAnimatedStyle,
      ]}
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel={accessibilityLabel}
      accessibilityValue={
        normalized !== null
          ? { min: 0, max: 100, now: Math.round(normalized) }
          : undefined
      }
    >
      <Svg
        width={size}
        height={size}
        style={styles.svgRotated}
      >
        <Circle
          cx={center}
          cy={center}
          r={radius}
          stroke={colors.border}
          strokeWidth={strokeWidth}
          fill="none"
        />
        <AnimatedCircle
          cx={center}
          cy={center}
          r={radius}
          stroke={color}
          strokeWidth={strokeWidth}
          strokeDasharray={`${circumference} ${circumference}`}
          strokeLinecap="round"
          fill="none"
          animatedProps={animatedCircleProps}
        />
      </Svg>

      {showLabel ? (
        <View style={styles.labelOverlay} pointerEvents="none">
          {normalized === null ? (
            <Text
              style={[
                styles.emptyValue,
                { fontSize: numberFontSize },
                labelStyle,
              ]}
            >
              —
            </Text>
          ) : (
            <View style={styles.valueRow}>
              <Text
                style={[
                  styles.valueText,
                  { fontSize: numberFontSize },
                  labelStyle,
                ]}
              >
                {formatPercentageValue(normalized)}
              </Text>
              <Text
                style={[
                  styles.percentSign,
                  { fontSize: symbolFontSize },
                ]}
              >
                %
              </Text>
            </View>
          )}
        </View>
      ) : null}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  container: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  svgRotated: {
    transform: [{ rotate: '-90deg' }],
  },
  labelOverlay: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    alignItems: 'center',
    justifyContent: 'center',
  },
  valueRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
  },
  valueText: {
    fontFamily: fontFamily.heading,
    color: colors.text,
    includeFontPadding: false,
  },
  emptyValue: {
    fontFamily: fontFamily.heading,
    color: colors.textMuted,
    includeFontPadding: false,
  },
  percentSign: {
    fontFamily: fontFamily.bodySemiBold,
    color: colors.textMuted,
    marginLeft: 2,
    includeFontPadding: false,
  },
});

export default ProgressRing;
