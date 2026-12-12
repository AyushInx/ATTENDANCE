import React, { ComponentRef, useEffect, useRef, useState } from 'react';
import {
  KeyboardTypeOptions,
  Pressable,
  StyleProp,
  StyleSheet,
  Text,
  TextInput,
  View,
  ViewStyle,
} from 'react-native';
import Animated, {
  Easing,
  FadeIn,
  interpolate,
  interpolateColor,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import type { LucideIcon } from 'lucide-react-native';

import { colors, fontFamily, fontSize, radii, spacing } from '../../theme';

export interface InputProps {
  label: string;
  value: string;
  onChangeText: (text: string) => void;
  error?: string;
  secureTextEntry?: boolean;
  keyboardType?: KeyboardTypeOptions;
  autoCapitalize?: 'none' | 'sentences' | 'words' | 'characters';
  multiline?: boolean;
  icon?: LucideIcon;
  style?: StyleProp<ViewStyle>;
}

const LABEL_DURATION_MS = 220;

/** Floating-label text input with soft surface tint and primary focus ring. */
export function Input({
  label,
  value,
  onChangeText,
  error,
  secureTextEntry = false,
  keyboardType,
  autoCapitalize,
  multiline = false,
  icon: Icon,
  style,
}: InputProps) {
  const inputRef = useRef<ComponentRef<typeof TextInput>>(null);
  const [isFocused, setIsFocused] = useState(false);

  const isFloated = isFocused || value.length > 0;
  const activeProgress = useSharedValue(isFloated ? 1 : 0);
  const focusProgress = useSharedValue(0);

  useEffect(() => {
    activeProgress.set(
      withTiming(isFloated ? 1 : 0, {
        duration: LABEL_DURATION_MS,
        easing: Easing.out(Easing.cubic),
      })
    );
  }, [activeProgress, isFloated]);

  useEffect(() => {
    focusProgress.set(
      withTiming(isFocused ? 1 : 0, {
        duration: LABEL_DURATION_MS,
        easing: Easing.out(Easing.cubic),
      })
    );
  }, [focusProgress, isFocused]);

  const labelAnimatedStyle = useAnimatedStyle(() => ({
    transform: [
      { translateY: interpolate(activeProgress.value, [0, 1], [15, 6]) },
    ],
    fontSize: interpolate(
      activeProgress.value,
      [0, 1],
      [fontSize.body, fontSize.caption]
    ),
    color: interpolateColor(
      focusProgress.value,
      [0, 1],
      [colors.textMuted, colors.primaryDeep]
    ),
  }));

  const borderColor = isFocused
    ? colors.primary
    : error
      ? colors.absent
      : colors.surfaceTint;

  const iconColor = isFocused ? colors.primaryDeep : colors.textMuted;

  return (
    <View style={[styles.wrapper, style]}>
      <Pressable
        onPress={() => inputRef.current?.focus()}
        style={[
          styles.fieldContainer,
          multiline && styles.fieldContainerMultiline,
          { borderColor },
        ]}
      >
        {Icon ? (
          <View style={[styles.iconWrap, multiline && styles.iconWrapMultiline]}>
            <Icon size={18} color={iconColor} strokeWidth={1.5} />
          </View>
        ) : null}

        <View style={styles.inputColumn}>
          <Animated.Text
            numberOfLines={1}
            pointerEvents="none"
            style={[styles.floatingLabel, labelAnimatedStyle]}
          >
            {label}
          </Animated.Text>

          <TextInput
            ref={inputRef}
            value={value}
            onChangeText={onChangeText}
            onFocus={() => setIsFocused(true)}
            onBlur={() => setIsFocused(false)}
            secureTextEntry={secureTextEntry}
            keyboardType={keyboardType}
            autoCapitalize={autoCapitalize}
            multiline={multiline}
            textAlignVertical={multiline ? 'top' : 'center'}
            selectionColor={colors.primaryDeep}
            cursorColor={colors.primaryDeep}
            accessibilityLabel={label}
            style={[styles.input, multiline && styles.inputMultiline]}
          />
        </View>
      </Pressable>

      {error ? (
        <Animated.View entering={FadeIn.duration(LABEL_DURATION_MS)}>
          <Text style={styles.errorText} accessibilityLiveRegion="polite">
            {error}
          </Text>
        </Animated.View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    width: '100%',
  },
  fieldContainer: {
    minHeight: 56,
    backgroundColor: colors.surfaceTint,
    borderRadius: radii.input,
    borderWidth: 2,
    paddingHorizontal: spacing[4],
    flexDirection: 'row',
    alignItems: 'center',
  },
  fieldContainerMultiline: {
    minHeight: 108,
    alignItems: 'flex-start',
  },
  iconWrap: {
    marginRight: spacing[3],
    justifyContent: 'center',
    alignItems: 'center',
  },
  iconWrapMultiline: {
    marginTop: spacing[4],
  },
  inputColumn: {
    flex: 1,
    position: 'relative',
    justifyContent: 'center',
  },
  floatingLabel: {
    position: 'absolute',
    left: 0,
    top: 0,
    fontFamily: fontFamily.bodySemiBold,
  },
  input: {
    fontFamily: fontFamily.body,
    fontSize: fontSize.body,
    color: colors.text,
    paddingTop: spacing[5],
    paddingBottom: spacing[2],
    paddingHorizontal: 0,
    margin: 0,
    minHeight: 52,
  },
  inputMultiline: {
    minHeight: 104,
    paddingTop: spacing[6],
    paddingBottom: spacing[3],
  },
  errorText: {
    marginTop: spacing[1],
    marginLeft: spacing[1],
    fontFamily: fontFamily.body,
    fontSize: fontSize.caption,
    color: colors.absent,
  },
});
