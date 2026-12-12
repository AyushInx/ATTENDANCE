import React, { useEffect, useRef, useState } from 'react';
import {
  Pressable,
  StyleSheet,
  Text,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import Animated, {
  Easing,
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { Undo2 } from 'lucide-react-native';
import { colors, fontFamily, fontSize, radii, shadow, spacing } from '../../theme';

export interface SnackbarProps {
  visible: boolean;
  message: string;
  actionLabel?: string;
  onAction?: () => void;
  onDismiss: () => void;
  duration?: number;
  bottomOffset?: number;
  style?: StyleProp<ViewStyle>;
}

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);
const SLIDE_DISTANCE = 28;

export function Snackbar({
  visible,
  message,
  actionLabel = 'undo',
  onAction,
  onDismiss,
  duration = 4000,
  bottomOffset = spacing[6],
  style,
}: SnackbarProps) {
  const [mounted, setMounted] = useState(visible);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const progress = useSharedValue(visible ? 1 : 0);
  const actionScale = useSharedValue(1);

  if (visible && !mounted) {
    setMounted(true);
  }

  const clearDismissTimer = () => {
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  };

  useEffect(() => {
    clearDismissTimer();

    if (visible) {
      progress.set(
        withTiming(1, {
          duration: 240,
          easing: Easing.out(Easing.cubic),
        })
      );

      if (duration > 0) {
        timerRef.current = setTimeout(() => {
          onDismiss();
        }, duration);
      }
    } else {
      progress.set(
        withTiming(
          0,
          {
            duration: 220,
            easing: Easing.in(Easing.cubic),
          },
          (finished) => {
            if (finished) {
              runOnJS(setMounted)(false);
            }
          }
        )
      );
    }

    return clearDismissTimer;
  }, [visible, message, duration, onDismiss, progress]);

  const animatedContainerStyle = useAnimatedStyle(() => ({
    opacity: progress.get(),
    transform: [
      {
        translateY: (1 - progress.get()) * SLIDE_DISTANCE,
      },
    ],
  }));

  const animatedActionStyle = useAnimatedStyle(() => ({
    transform: [{ scale: actionScale.get() }],
  }));

  const handleActionPress = () => {
    clearDismissTimer();
    onAction?.();
    onDismiss();
  };

  const handleActionPressIn = () => {
    actionScale.set(
      withTiming(0.95, {
        duration: 200,
        easing: Easing.out(Easing.cubic),
      })
    );
  };

  const handleActionPressOut = () => {
    actionScale.set(
      withTiming(1, {
        duration: 200,
        easing: Easing.out(Easing.cubic),
      })
    );
  };

  if (!mounted) {
    return null;
  }

  return (
    <View
      pointerEvents={visible ? 'box-none' : 'none'}
      style={[styles.wrapper, { bottom: bottomOffset }]}
    >
      <Animated.View
        accessibilityLiveRegion="polite"
        accessibilityRole="alert"
        style={[styles.container, animatedContainerStyle, style]}
      >
        <Text style={styles.message} numberOfLines={2}>
          {message}
        </Text>

        {onAction && (
          <AnimatedPressable
            onPress={handleActionPress}
            onPressIn={handleActionPressIn}
            onPressOut={handleActionPressOut}
            accessibilityRole="button"
            accessibilityLabel={actionLabel}
            style={[styles.actionButton, animatedActionStyle]}
          >
            <Undo2 size={15} color={colors.primaryDeep} strokeWidth={1.5} />
            <Text style={styles.actionText}>{actionLabel}</Text>
          </AnimatedPressable>
        )}
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    position: 'absolute',
    left: spacing[4],
    right: spacing[4],
    zIndex: 50,
  },
  container: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: colors.surface,
    borderRadius: radii.card,
    borderWidth: 1,
    borderColor: colors.border,
    paddingVertical: spacing[3],
    paddingLeft: spacing[4],
    paddingRight: spacing[3],
    gap: spacing[3],
    minHeight: 56,
    ...shadow.card,
  },
  message: {
    flex: 1,
    fontFamily: fontFamily.bodySemiBold,
    fontSize: fontSize.body,
    color: colors.text,
    textAlign: 'left',
  },
  actionButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.primarySoft,
    borderRadius: radii.button,
    paddingHorizontal: spacing[3],
    minHeight: 44,
    minWidth: 44,
    gap: spacing[1],
  },
  actionText: {
    fontFamily: fontFamily.bodyBold,
    fontSize: fontSize.button,
    color: colors.primaryDeep,
  },
});

export default Snackbar;
