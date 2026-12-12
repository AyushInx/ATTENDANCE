import React, { useEffect, useState } from 'react';
import {
  LayoutChangeEvent,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import Animated, {
  Easing,
  useAnimatedProps,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import Svg, { Line, Path, PathProps } from 'react-native-svg';
import { colors, fontFamily, fontSize, spacing } from '../../theme';

const AnimatedPath = Animated.createAnimatedComponent(Path);

const BAR_CORNER_RADIUS = 6;
const BAR_ANIMATION_DURATION_MS = 260;
const FADE_DURATION_MS = 240;
const VALUE_LABEL_TOP_RESERVE = 20;
const CAPTION_ROW_HEIGHT = 20;

export interface BarChartDatum {
  label: string;
  value: number;
  maxValue: number;
}

export interface BarChartProps {
  /** Data points to render as vertical bars. */
  data: BarChartDatum[];
  /** Total height of the chart including labels. */
  height?: number;
  /** Fill color for the vertical bars. */
  barColor?: string;
  /** Whether to show labels below each bar. */
  showLabels?: boolean;
}

function buildRoundedTopBarPath(
  x: number,
  bottomY: number,
  width: number,
  barHeight: number,
  radius: number
): string {
  'worklet';
  if (barHeight <= 0.5 || width <= 0) {
    return '';
  }
  const r = Math.min(radius, width / 2, barHeight);
  const topY = bottomY - barHeight;
  const rightX = x + width;

  return [
    `M ${x} ${bottomY}`,
    `L ${x} ${topY + r}`,
    `Q ${x} ${topY} ${x + r} ${topY}`,
    `L ${rightX - r} ${topY}`,
    `Q ${rightX} ${topY} ${rightX} ${topY + r}`,
    `L ${rightX} ${bottomY}`,
    'Z',
  ].join(' ');
}

function formatBarValue(value: number): string {
  if (!Number.isFinite(value)) {
    return '0';
  }
  const rounded = Math.round(value * 10) / 10;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
}

interface AnimatedBarProps {
  x: number;
  bottomY: number;
  width: number;
  targetHeight: number;
  color: string;
}

function AnimatedBar({
  x,
  bottomY,
  width,
  targetHeight,
  color,
}: AnimatedBarProps) {
  const barHeight = useSharedValue(0);

  useEffect(() => {
    barHeight.value = withTiming(targetHeight, {
      duration: BAR_ANIMATION_DURATION_MS,
      easing: Easing.out(Easing.cubic),
    });
  }, [barHeight, targetHeight]);

  const animatedProps = useAnimatedProps<PathProps>(() => ({
    d: buildRoundedTopBarPath(
      x,
      bottomY,
      width,
      barHeight.value,
      BAR_CORNER_RADIUS
    ),
  }));

  return (
    <AnimatedPath
      fill={color}
      animatedProps={animatedProps}
    />
  );
}

/**
 * Simple vertical bar chart for weekly and monthly attendance.
 */
export function BarChart({
  data,
  height = 160,
  barColor = colors.primary,
  showLabels = true,
}: BarChartProps) {
  const [chartWidth, setChartWidth] = useState(0);

  const containerOpacity = useSharedValue(0);
  const containerTranslateY = useSharedValue(6);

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

  const containerAnimatedStyle = useAnimatedStyle(() => ({
    opacity: containerOpacity.value,
    transform: [{ translateY: containerTranslateY.value }],
  }));

  const handleLayout = (event: LayoutChangeEvent) => {
    const nextWidth = Math.round(event.nativeEvent.layout.width);
    if (nextWidth > 0 && nextWidth !== chartWidth) {
      setChartWidth(nextWidth);
    }
  };

  const labelReserve = showLabels ? CAPTION_ROW_HEIGHT : 0;
  const plotHeight = Math.max(48, height - labelReserve);
  const maxBarHeight = Math.max(16, plotHeight - VALUE_LABEL_TOP_RESERVE);
  const baselineY = plotHeight - 1;

  if (data.length === 0) {
    return (
      <Animated.View
        style={[styles.container, { height }, containerAnimatedStyle]}
        onLayout={handleLayout}
      />
    );
  }

  const count = data.length;
  const colWidth = chartWidth > 0 ? chartWidth / count : 0;
  const barWidth =
    colWidth > 0 ? Math.min(28, Math.max(10, colWidth * 0.52)) : 0;

  const computedBars = data.map((item, index) => {
    const safeMax = Number.isFinite(item.maxValue) && item.maxValue > 0 ? item.maxValue : 0;
    const safeVal = Number.isFinite(item.value) ? Math.max(0, item.value) : 0;
    const ratio = safeMax > 0 ? Math.min(1, safeVal / safeMax) : 0;
    const targetHeight = ratio * maxBarHeight;
    const colStart = index * colWidth;
    const barX = colStart + (colWidth - barWidth) / 2;

    return {
      key: `${item.label}-${index}`,
      label: item.label,
      valueLabel: formatBarValue(safeVal),
      targetHeight,
      barX,
    };
  });

  return (
    <Animated.View
      style={[styles.container, { height }, containerAnimatedStyle]}
      onLayout={handleLayout}
    >
      <View style={[styles.plotArea, { height: plotHeight }]}>
        {chartWidth > 0 ? (
          <>
            <Svg width={chartWidth} height={plotHeight}>
              <Line
                x1={0}
                y1={baselineY}
                x2={chartWidth}
                y2={baselineY}
                stroke={colors.border}
                strokeWidth={1}
              />
              {computedBars.map((bar) => (
                <AnimatedBar
                  key={bar.key}
                  x={bar.barX}
                  bottomY={baselineY}
                  width={barWidth}
                  targetHeight={bar.targetHeight}
                  color={barColor}
                />
              ))}
            </Svg>

            <View style={styles.valueOverlay} pointerEvents="none">
              {computedBars.map((bar) => (
                <View key={bar.key} style={styles.valueColumn}>
                  <Text
                    numberOfLines={1}
                    style={[
                      styles.valueLabel,
                      {
                        bottom: bar.targetHeight + spacing[1] + 1,
                      },
                    ]}
                  >
                    {bar.valueLabel}
                  </Text>
                </View>
              ))}
            </View>
          </>
        ) : null}
      </View>

      {showLabels ? (
        <View style={styles.labelsRow}>
          {computedBars.map((bar) => (
            <View key={bar.key} style={styles.labelColumn}>
              <Text numberOfLines={1} style={styles.captionLabel}>
                {bar.label}
              </Text>
            </View>
          ))}
        </View>
      ) : null}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  container: {
    width: '100%',
  },
  plotArea: {
    width: '100%',
    position: 'relative',
  },
  valueOverlay: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    flexDirection: 'row',
  },
  valueColumn: {
    flex: 1,
    alignItems: 'center',
    position: 'relative',
  },
  valueLabel: {
    position: 'absolute',
    fontFamily: fontFamily.bodySemiBold,
    fontSize: fontSize.caption,
    color: colors.textMuted,
    textAlign: 'center',
    includeFontPadding: false,
  },
  labelsRow: {
    height: CAPTION_ROW_HEIGHT,
    flexDirection: 'row',
    alignItems: 'flex-end',
    paddingTop: spacing[1],
  },
  labelColumn: {
    flex: 1,
    alignItems: 'center',
    paddingHorizontal: spacing[0.5],
  },
  captionLabel: {
    fontFamily: fontFamily.body,
    fontSize: fontSize.caption,
    color: colors.textMuted,
    textAlign: 'center',
    includeFontPadding: false,
  },
});

export default BarChart;
