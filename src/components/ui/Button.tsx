import React from 'react';
import {
  ActivityIndicator,
  Pressable,
  StyleProp,
  StyleSheet,
  Text,
  ViewStyle,
} from 'react-native';
import Animated, {
  Easing,
  interpolate,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import type { LucideIcon } from 'lucide-react-native';

import { colors, fontFamily, fontSize, radii, spacing } from '../../theme';

export interface ButtonProps {
  title: string;
  onPress: () => void;
  loading?: boolean;
  disabled?: boolean;
  icon?: LucideIcon;
  style?: StyleProp<ViewStyle>;
}

type ButtonVariant = 'primary' | 'secondary';

interface BaseButtonProps extends ButtonProps {
  variant: ButtonVariant;
}

const PRESS_DURATION_MS = 200;

function BaseButton({
  title,
  onPress,
  loading = false,
  disabled = false,
  icon: Icon,
  style,
  variant,
}: BaseButtonProps) {
  const pressed = useSharedValue(0);
  const isDisabled = disabled || loading;

  const isPrimary = variant === 'primary';
  const backgroundColor = isPrimary ? colors.primaryDeep : colors.surfaceTint;
  const foregroundColor = isPrimary ? colors.surface : colors.primaryDeep;

  const animatedStyle = useAnimatedStyle(() => ({
    transform: [{ scale: interpolate(pressed.get(), [0, 1], [1, 0.97]) }],
    opacity: interpolate(pressed.get(), [0, 1], [1, 0.85]),
  }));

  const handlePressIn = () => {
    if (isDisabled) return;
    pressed.set(
      withTiming(1, {
        duration: PRESS_DURATION_MS,
        easing: Easing.out(Easing.quad),
      })
    );
  };

  const handlePressOut = () => {
    pressed.set(
      withTiming(0, {
        duration: PRESS_DURATION_MS,
        easing: Easing.out(Easing.quad),
      })
    );
  };

  return (
    <Animated.View
      style={[
        styles.container,
        { backgroundColor },
        isDisabled && styles.disabled,
        animatedStyle,
        style,
      ]}
    >
      <Pressable
        onPress={onPress}
        onPressIn={handlePressIn}
        onPressOut={handlePressOut}
        disabled={isDisabled}
        accessibilityRole="button"
        accessibilityLabel={title}
        accessibilityState={{ disabled: isDisabled, busy: loading }}
        style={styles.pressable}
      >
        {loading ? (
          <ActivityIndicator size="small" color={foregroundColor} />
        ) : (
          <>
            {Icon ? (
              <Icon size={18} color={foregroundColor} strokeWidth={1.5} />
            ) : null}
            <Text
              style={[styles.label, { color: foregroundColor }]}
              numberOfLines={1}
            >
              {title}
            </Text>
          </>
        )}
      </Pressable>
    </Animated.View>
  );
}

/** Filled primary action button with gentle scale-and-fade press feedback. */
export function PrimaryButton(props: ButtonProps) {
  return <BaseButton {...props} variant="primary" />;
}

/** Soft tinted secondary action button matching the planner surface palette. */
export function SecondaryButton(props: ButtonProps) {
  return <BaseButton {...props} variant="secondary" />;
}

const styles = StyleSheet.create({
  container: {
    borderRadius: radii.button,
    overflow: 'hidden',
  },
  pressable: {
    minHeight: 48,
    paddingHorizontal: spacing[5],
    paddingVertical: spacing[3],
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing[2],
  },
  disabled: {
    opacity: 0.5,
  },
  label: {
    fontFamily: fontFamily.bodySemiBold,
    fontSize: fontSize.button,
  },
});
