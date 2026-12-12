import React, { useEffect } from 'react';
import {
  Pressable,
  StyleSheet,
  Text,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { Check, Minus, X } from 'lucide-react-native';
import { colors, darkenHex, fontFamily, fontSize, radii, spacing, withAlpha } from '../../theme';
import type { AttendanceStatus } from '../../types';

export interface StatusChipProps {
  status: AttendanceStatus;
  label?: string;
  onPress?: () => void;
  selected?: boolean;
  size?: 'sm' | 'md';
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
  accessibilityLabel?: string;
}

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

const DEFAULT_LABELS: Record<AttendanceStatus, string> = {
  present: 'present',
  absent: 'absent',
  no_class: 'no class',
};

const STATUS_BASE_COLOR: Record<AttendanceStatus, string> = {
  present: colors.present,
  absent: colors.absent,
  no_class: colors.noClass,
};

export function StatusChip({
  status,
  label,
  onPress,
  selected = false,
  size = 'md',
  disabled = false,
  style,
  accessibilityLabel,
}: StatusChipProps) {
  const scale = useSharedValue(1);
  const selectionProgress = useSharedValue(selected ? 1 : 0);

  useEffect(() => {
    selectionProgress.set(
      withTiming(selected ? 1 : 0, {
        duration: 120,
        easing: Easing.out(Easing.cubic),
      })
    );
  }, [selected, selectionProgress]);

  const baseColor = STATUS_BASE_COLOR[status];
  const backgroundColor = withAlpha(baseColor, 0.2);
  const textColor = darkenHex(baseColor, 0.56);
  const displayLabel = label ?? DEFAULT_LABELS[status];

  const isSmall = size === 'sm';
  const iconSize = isSmall ? 13 : 15;
  const IconComponent =
    status === 'present' ? Check : status === 'absent' ? X : Minus;

  const animatedStyle = useAnimatedStyle(() => ({
    transform: [{ scale: scale.get() }],
    opacity: disabled ? 0.55 : 0.92 + selectionProgress.get() * 0.08,
  }));

  const handlePressIn = () => {
    if (!onPress || disabled) return;
    scale.set(
      withTiming(0.96, {
        duration: 120,
        easing: Easing.out(Easing.cubic),
      })
    );
  };

  const handlePressOut = () => {
    if (!onPress) return;
    scale.set(
      withTiming(1, {
        duration: 120,
        easing: Easing.out(Easing.cubic),
      })
    );
  };

  const containerStyle = [
    styles.base,
    isSmall ? styles.sizeSm : styles.sizeMd,
    {
      backgroundColor,
      borderColor: selected ? baseColor : withAlpha(baseColor, 0),
    },
    animatedStyle,
    style,
  ];

  const content = (
    <>
      <IconComponent size={iconSize} color={textColor} strokeWidth={1.5} />
      <Text
        style={[
          styles.label,
          isSmall ? styles.labelSm : styles.labelMd,
          { color: textColor },
        ]}
        numberOfLines={1}
      >
        {displayLabel}
      </Text>
    </>
  );

  if (!onPress) {
    return (
      <Animated.View
        style={containerStyle}
        accessibilityLabel={accessibilityLabel ?? displayLabel}
      >
        {content}
      </Animated.View>
    );
  }

  return (
    <AnimatedPressable
      onPress={onPress}
      onPressIn={handlePressIn}
      onPressOut={handlePressOut}
      disabled={disabled}
      hitSlop={{ top: 8, bottom: 8, left: 6, right: 6 }}
      accessibilityRole="button"
      accessibilityState={{ selected, disabled }}
      accessibilityLabel={accessibilityLabel ?? displayLabel}
      style={containerStyle}
    >
      {content}
    </AnimatedPressable>
  );
}

const styles = StyleSheet.create({
  base: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    borderRadius: radii.chip,
    borderWidth: 1.5,
    gap: spacing[1],
  },
  sizeSm: {
    paddingHorizontal: spacing[3],
    paddingVertical: 6,
  },
  sizeMd: {
    paddingHorizontal: spacing[4],
    paddingVertical: spacing[2],
    minHeight: 44,
  },
  label: {
    fontFamily: fontFamily.bodySemiBold,
    includeFontPadding: false,
  },
  labelSm: {
    fontSize: fontSize.caption,
  },
  labelMd: {
    fontSize: fontSize.button,
  },
});

export default StatusChip;
