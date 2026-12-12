import React, { useEffect } from 'react';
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
  useAnimatedProps,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import Svg, { Circle } from 'react-native-svg';
import { MapPin, User } from 'lucide-react-native';
import { colors, fontFamily, fontSize, radii, shadow, spacing } from '../../theme';
import type { Subject, SubjectWithStats } from '../../types';
import { attendanceGuidance, calcPercentage } from '../../utils/percentage';

export interface CardProps {
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
  onPress?: () => void;
  disabled?: boolean;
  accessibilityLabel?: string;
}

export interface SubjectCardProps {
  subject: Subject | SubjectWithStats;
  present?: number;
  absent?: number;
  onPress?: () => void;
  style?: StyleProp<ViewStyle>;
}

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);
const AnimatedCircle = Animated.createAnimatedComponent(Circle);

export function Card({
  children,
  style,
  onPress,
  disabled = false,
  accessibilityLabel,
}: CardProps) {
  const scale = useSharedValue(1);

  const animatedStyle = useAnimatedStyle(() => ({
    transform: [{ scale: scale.get() }],
  }));

  const handlePressIn = () => {
    if (!onPress || disabled) return;
    scale.set(
      withTiming(0.98, {
        duration: 200,
        easing: Easing.out(Easing.cubic),
      })
    );
  };

  const handlePressOut = () => {
    if (!onPress) return;
    scale.set(
      withTiming(1, {
        duration: 220,
        easing: Easing.out(Easing.cubic),
      })
    );
  };

  if (!onPress) {
    return (
      <View style={[styles.card, style]} accessibilityLabel={accessibilityLabel}>
        {children}
      </View>
    );
  }

  return (
    <AnimatedPressable
      onPress={onPress}
      onPressIn={handlePressIn}
      onPressOut={handlePressOut}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      accessibilityLabel={accessibilityLabel}
      style={[styles.card, styles.pressableCard, animatedStyle, style]}
    >
      {children}
    </AnimatedPressable>
  );
}

interface SmallPercentageRingProps {
  percentage: number | null;
  target: number;
  accentColor: string;
  trackColor: string;
}

function SmallPercentageRing({
  percentage,
  target,
  accentColor,
  trackColor,
}: SmallPercentageRingProps) {
  const size = 52;
  const strokeWidth = 4.5;
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const center = size / 2;

  const clamped = percentage === null ? 0 : Math.max(0, Math.min(100, percentage));
  const progress = useSharedValue(clamped / 100);

  useEffect(() => {
    progress.set(
      withTiming(clamped / 100, {
        duration: 260,
        easing: Easing.out(Easing.cubic),
      })
    );
  }, [clamped, progress]);

  const animatedCircleProps = useAnimatedProps(() => ({
    strokeDashoffset: circumference * (1 - progress.get()),
  }));

  let ringColor = accentColor;
  if (percentage === null) {
    ringColor = colors.noClass;
  } else if (percentage < target - 10) {
    ringColor = colors.absent;
  } else if (percentage < target) {
    ringColor = colors.warning;
  }

  const label = percentage === null ? '—' : `${Math.round(percentage)}%`;

  return (
    <View style={[styles.ringContainer, { width: size, height: size }]}>
      <Svg width={size} height={size}>
        <Circle
          cx={center}
          cy={center}
          r={radius}
          stroke={trackColor}
          strokeWidth={strokeWidth}
          fill="none"
        />
        {percentage !== null && (
          <AnimatedCircle
            cx={center}
            cy={center}
            r={radius}
            stroke={ringColor}
            strokeWidth={strokeWidth}
            strokeLinecap="round"
            strokeDasharray={circumference}
            animatedProps={animatedCircleProps}
            fill="none"
            rotation={-90}
            origin={`${center}, ${center}`}
          />
        )}
      </Svg>
      <View style={styles.ringLabelWrap}>
        <Text style={styles.ringLabel} numberOfLines={1}>
          {label}
        </Text>
      </View>
    </View>
  );
}

export function SubjectCard({
  subject,
  present,
  absent,
  onPress,
  style,
}: SubjectCardProps) {
  const presentCount =
    present ?? ('present' in subject && typeof subject.present === 'number' ? subject.present : 0);
  const absentCount =
    absent ?? ('absent' in subject && typeof subject.absent === 'number' ? subject.absent : 0);

  const attendanceInput = {
    initialPresent: subject.initialPresent,
    initialAbsent: subject.initialAbsent,
    present: presentCount,
    absent: absentCount,
  };

  const computedPercentage = calcPercentage(attendanceInput);
  const percentage =
    present === undefined &&
    absent === undefined &&
    'percentage' in subject &&
    subject.percentage !== undefined
      ? subject.percentage
      : computedPercentage;

  const guidance = attendanceGuidance(attendanceInput, subject.target);
  const isBelowTarget = percentage !== null && percentage < subject.target;
  const stripColor = subject.color || colors.primary;
  const tintColor = subject.colorTint || colors.lilacMist;

  const hasTeacher = subject.teacher.trim().length > 0;
  const hasRoom = subject.room.trim().length > 0;

  return (
    <Card
      onPress={onPress}
      style={[styles.subjectCard, style]}
      accessibilityLabel={`${subject.name}, ${
        percentage === null ? 'no classes recorded' : `${Math.round(percentage)} percent`
      }`}
    >
      <View style={styles.subjectRow}>
        <View style={[styles.colorStrip, { backgroundColor: stripColor }]} />

        <View style={styles.subjectInfo}>
          <Text style={styles.subjectName} numberOfLines={2}>
            {subject.name}
          </Text>

          {(hasTeacher || hasRoom) && (
            <View style={styles.metaRow}>
              {hasTeacher && (
                <View style={styles.metaItem}>
                  <User size={12} color={colors.textMuted} strokeWidth={1.5} />
                  <Text style={styles.metaText} numberOfLines={1}>
                    {subject.teacher}
                  </Text>
                </View>
              )}
              {hasRoom && (
                <View style={styles.metaItem}>
                  <MapPin size={12} color={colors.textMuted} strokeWidth={1.5} />
                  <Text style={styles.metaText} numberOfLines={1}>
                    {subject.room}
                  </Text>
                </View>
              )}
            </View>
          )}

          <Text
            style={[
              styles.guidanceText,
              isBelowTarget && styles.guidanceWarning,
            ]}
            numberOfLines={2}
          >
            {guidance}
          </Text>
        </View>

        <SmallPercentageRing
          percentage={percentage}
          target={subject.target}
          accentColor={stripColor}
          trackColor={tintColor}
        />
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.surface,
    borderRadius: radii.card,
    padding: spacing[5],
    borderWidth: 1,
    borderColor: colors.border,
    ...shadow.card,
  },
  pressableCard: {
    minHeight: 44,
  },
  subjectCard: {
    padding: spacing[4],
  },
  subjectRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing[3],
  },
  colorStrip: {
    width: 4,
    alignSelf: 'stretch',
    borderRadius: radii.chip,
    minHeight: 48,
  },
  subjectInfo: {
    flex: 1,
    alignItems: 'flex-start',
    gap: spacing[1],
  },
  subjectName: {
    fontFamily: fontFamily.heading,
    fontSize: fontSize.sectionTitle,
    color: colors.text,
    textAlign: 'left',
  },
  metaRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: spacing[3],
    marginTop: spacing[0.5],
  },
  metaItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing[1],
  },
  metaText: {
    fontFamily: fontFamily.body,
    fontSize: fontSize.caption,
    color: colors.textMuted,
  },
  guidanceText: {
    fontFamily: fontFamily.bodySemiBold,
    fontSize: fontSize.caption,
    color: colors.textMuted,
    marginTop: spacing[1],
    textAlign: 'left',
  },
  guidanceWarning: {
    color: colors.primaryDeep,
  },
  ringContainer: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  ringLabelWrap: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    alignItems: 'center',
    justifyContent: 'center',
  },
  ringLabel: {
    fontFamily: fontFamily.bodyBold,
    fontSize: fontSize.caption,
    color: colors.text,
    includeFontPadding: false,
  },
});

export default Card;
