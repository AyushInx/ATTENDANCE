import React, { useEffect } from 'react';
import { Pressable, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import type { BottomTabBarProps } from 'expo-router/tabs';
import {
  BarChart3,
  BookOpen,
  Calendar,
  Home,
  User,
  type LucideIcon,
} from 'lucide-react-native';
import Animated, {
  Easing,
  FadeIn,
  FadeOut,
  LinearTransition,
  interpolateColor,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { colors, fontFamily, fontSize, radii, shadow, spacing } from '../../theme';

interface TabMeta {
  label: string;
  Icon: LucideIcon;
}

const TAB_CONFIG: Record<string, TabMeta> = {
  index: { label: 'Home', Icon: Home },
  home: { label: 'Home', Icon: Home },
  subjects: { label: 'Subjects', Icon: BookOpen },
  calendar: { label: 'Calendar', Icon: Calendar },
  stats: { label: 'Stats', Icon: BarChart3 },
  profile: { label: 'Profile', Icon: User },
};

const FALLBACK_TABS: TabMeta[] = [
  { label: 'Home', Icon: Home },
  { label: 'Subjects', Icon: BookOpen },
  { label: 'Calendar', Icon: Calendar },
  { label: 'Stats', Icon: BarChart3 },
  { label: 'Profile', Icon: User },
];

const ANIMATION_DURATION = 220;

function resolveTabMeta(routeName: string, index: number, optionLabel?: string): TabMeta {
  const normalized = routeName.replace(/^.*\//, '').replace(/[()]/g, '').toLowerCase();
  const matched = TAB_CONFIG[normalized] ?? FALLBACK_TABS[index % FALLBACK_TABS.length];
  return {
    label: optionLabel ?? matched.label,
    Icon: matched.Icon,
  };
}

interface TabItemProps {
  label: string;
  Icon: LucideIcon;
  focused: boolean;
  accessibilityLabel?: string;
  testID?: string;
  onPress: () => void;
  onLongPress: () => void;
}

function TabItem({
  label,
  Icon,
  focused,
  accessibilityLabel,
  testID,
  onPress,
  onLongPress,
}: TabItemProps) {
  const activeProgress = useSharedValue(focused ? 1 : 0);
  const pressScale = useSharedValue(1);

  useEffect(() => {
    activeProgress.set(
      withTiming(focused ? 1 : 0, {
        duration: ANIMATION_DURATION,
        easing: Easing.out(Easing.cubic),
      }),
    );
  }, [activeProgress, focused]);

  const pillAnimatedStyle = useAnimatedStyle(() => ({
    backgroundColor: interpolateColor(
      activeProgress.get(),
      [0, 1],
      [colors.surface, colors.primarySoft],
    ),
    transform: [{ scale: pressScale.get() }],
  }));

  const handlePressIn = () => {
    pressScale.set(
      withTiming(0.95, {
        duration: 140,
        easing: Easing.out(Easing.quad),
      }),
    );
  };

  const handlePressOut = () => {
    pressScale.set(
      withTiming(1, {
        duration: 200,
        easing: Easing.out(Easing.cubic),
      }),
    );
  };

  return (
    <Pressable
      accessibilityRole="tab"
      accessibilityState={{ selected: focused }}
      accessibilityLabel={accessibilityLabel ?? label}
      testID={testID}
      onPress={onPress}
      onLongPress={onLongPress}
      onPressIn={handlePressIn}
      onPressOut={handlePressOut}
      style={styles.tabPressable}
    >
      <Animated.View
        layout={LinearTransition.duration(ANIMATION_DURATION).easing(Easing.out(Easing.cubic))}
        style={[styles.pill, pillAnimatedStyle]}
      >
        <Icon
          size={20}
          color={focused ? colors.primaryDeep : colors.textMuted}
          strokeWidth={1.5}
        />
        {focused ? (
          <Animated.Text
            entering={FadeIn.duration(ANIMATION_DURATION)}
            exiting={FadeOut.duration(180)}
            numberOfLines={1}
            style={styles.activeLabel}
          >
            {label}
          </Animated.Text>
        ) : null}
      </Animated.View>
    </Pressable>
  );
}

/**
 * Floating rounded bottom tab bar styled like a calm paper-planner pill dock.
 */
export function CustomTabBar({
  state,
  descriptors,
  emitter,
  navigateToTab,
  insets,
}: BottomTabBarProps) {
  const visibleRoutes = state.routes.filter((route) => {
    const options = descriptors[route.key]?.options;
    if (!options) return true;
    if ((options as { hidden?: boolean }).hidden) return false;
    const flattened = StyleSheet.flatten(options.tabBarItemStyle as StyleProp<ViewStyle>);
    return flattened?.display !== 'none';
  });

  return (
    <View
      style={[
        styles.wrapper,
        {
          marginBottom: insets.bottom + spacing[2],
        },
      ]}
    >
      <View role="tablist" style={styles.bar}>
        {visibleRoutes.map((route, visibleIndex) => {
          const routeIndex = state.routes.findIndex((r) => r.key === route.key);
          const focused = routeIndex === state.index;
          const descriptor = descriptors[route.key];
          const options = descriptor?.options ?? {};

          const optionLabel =
            typeof options.tabBarLabel === 'string'
              ? options.tabBarLabel
              : typeof options.title === 'string'
                ? options.title
                : undefined;

          const { label, Icon } = resolveTabMeta(route.name, visibleIndex, optionLabel);

          const onPress = () => {
            const event = emitter.emit({
              type: 'tabPress',
              target: route.key,
              canPreventDefault: true,
            });

            if (!focused && !event.defaultPrevented) {
              navigateToTab(route.key);
            }
          };

          const onLongPress = () => {
            emitter.emit({
              type: 'tabLongPress',
              target: route.key,
            });
          };

          return (
            <TabItem
              key={route.key}
              label={label}
              Icon={Icon}
              focused={focused}
              accessibilityLabel={options.tabBarAccessibilityLabel}
              testID={options.tabBarButtonTestID}
              onPress={onPress}
              onLongPress={onLongPress}
            />
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    marginHorizontal: spacing[4],
  },
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: colors.surface,
    borderRadius: 28,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: spacing[2],
    paddingVertical: spacing[2],
    ...shadow.tab,
  },
  tabPressable: {
    minWidth: 44,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 44,
    minWidth: 44,
    borderRadius: radii.chip,
    paddingHorizontal: spacing[3],
    paddingVertical: spacing[2],
    gap: spacing[1] + spacing[0.5],
  },
  activeLabel: {
    fontFamily: fontFamily.bodySemiBold,
    fontSize: fontSize.caption,
    color: colors.primaryDeep,
  },
});

export default CustomTabBar;
