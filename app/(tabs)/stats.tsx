import React, { useMemo, useState } from 'react';
import {
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Animated, { Easing, FadeInDown } from 'react-native-reanimated';
import { router } from 'expo-router';
import {
  CalendarCheck,
  CalendarDays,
  ChevronRight,
  TrendingUp,
} from 'lucide-react-native';

import {
  colors,
  fontFamily,
  fontSize,
  lineHeight,
  radii,
  shadow,
  spacing,
} from '../../src/theme';
import { useSubjectsStore } from '../../src/store';
import { useCloudRefresh } from '../../src/hooks/useCloudRefresh';
import type { AttendanceRecord, SubjectWithStats } from '../../src/types';
import {
  attendanceGuidance,
  calcPercentage,
  fromDateString,
  getMonthShort,
  getWeekdayShort,
  toDateString,
} from '../../src/utils';
import { ProgressRing } from '../../src/components/charts/ProgressRing';
import { BarChart, type BarChartDatum } from '../../src/components/charts/BarChart';
import { Card } from '../../src/components/ui/Card';
import { EmptyState } from '../../src/components/decorative/EmptyState';
import { DecorativeBlob } from '../../src/components/decorative/Blob';

type WeeklyChartMode = 'both' | 'present' | 'absent';

const MON_TO_SAT_WEEKDAYS = [1, 2, 3, 4, 5, 6] as const;
const ANIM_DURATION = 240;

function formatPercentText(value: number | null): string {
  if (value === null) return '—';
  const rounded = Math.round(value * 10) / 10;
  return Number.isInteger(rounded) ? `${rounded}%` : `${rounded.toFixed(1)}%`;
}

function computeAllPresentStreak(records: AttendanceRecord[]): number {
  const todayStr = toDateString(new Date());
  const byDate = new Map<string, { present: number; absent: number }>();

  for (const record of records) {
    if (record.date > todayStr) continue;
    if (record.status === 'no_class') continue;

    const current = byDate.get(record.date) ?? { present: 0, absent: 0 };
    if (record.status === 'present') {
      current.present += 1;
    } else if (record.status === 'absent') {
      current.absent += 1;
    }
    byDate.set(record.date, current);
  }

  const activeDates = Array.from(byDate.keys()).sort((a, b) => b.localeCompare(a));
  let streak = 0;

  for (const date of activeDates) {
    const counts = byDate.get(date);
    if (!counts) continue;
    if (counts.absent > 0) break;
    if (counts.present > 0) {
      streak += 1;
    }
  }

  return streak;
}

export default function StatsScreen() {
  const { subjects, getRecordsForSubject } = useSubjectsStore();
  const [weeklyMode, setWeeklyMode] = useState<WeeklyChartMode>('both');
  const { refreshing, onRefresh } = useCloudRefresh();

  const activeSubjects = useMemo<SubjectWithStats[]>(() => {
    const list: SubjectWithStats[] = subjects;
    return list.filter((subject) => !subject.archived);
  }, [subjects]);

  const allRecords = useMemo<AttendanceRecord[]>(() => {
    const collected: AttendanceRecord[] = [];
    for (const subject of activeSubjects) {
      const subjectRecords: AttendanceRecord[] = getRecordsForSubject(subject.id);
      collected.push(...subjectRecords);
    }
    return collected;
  }, [activeSubjects, getRecordsForSubject]);

  const overallStats = useMemo(() => {
    let initialPresent = 0;
    let initialAbsent = 0;
    let present = 0;
    let absent = 0;
    let targetSum = 0;

    for (const subject of activeSubjects) {
      initialPresent += subject.initialPresent;
      initialAbsent += subject.initialAbsent;
      present += subject.present;
      absent += subject.absent;
      targetSum += subject.target;
    }

    const totalAttended = initialPresent + present;
    const totalClasses = initialPresent + initialAbsent + present + absent;
    const percentage = calcPercentage({
      initialPresent,
      initialAbsent,
      present,
      absent,
    });
    const averageTarget =
      activeSubjects.length > 0 ? targetSum / activeSubjects.length : 75;

    return {
      percentage,
      totalAttended,
      totalClasses,
      averageTarget,
    };
  }, [activeSubjects]);

  const streak = useMemo(() => computeAllPresentStreak(allRecords), [allRecords]);

  const weeklyStats = useMemo(() => {
    const presentCounts: Record<number, number> = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0, 6: 0 };
    const absentCounts: Record<number, number> = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0, 6: 0 };
    let totalPresent = 0;
    let totalAbsent = 0;

    for (const record of allRecords) {
      const weekday = fromDateString(record.date).getDay();
      if (weekday < 1 || weekday > 6) continue;

      if (record.status === 'present') {
        presentCounts[weekday] += 1;
        totalPresent += 1;
      } else if (record.status === 'absent') {
        absentCounts[weekday] += 1;
        totalAbsent += 1;
      }
    }

    const maxCount = Math.max(
      1,
      ...MON_TO_SAT_WEEKDAYS.map((day) => Math.max(presentCounts[day], absentCounts[day]))
    );

    const presentData: BarChartDatum[] = MON_TO_SAT_WEEKDAYS.map((day) => ({
      label: getWeekdayShort(day),
      value: presentCounts[day],
      maxValue: maxCount,
    }));

    const absentData: BarChartDatum[] = MON_TO_SAT_WEEKDAYS.map((day) => ({
      label: getWeekdayShort(day),
      value: absentCounts[day],
      maxValue: maxCount,
    }));

    return {
      presentData,
      absentData,
      totalPresent,
      totalAbsent,
    };
  }, [allRecords]);

  const monthlyData = useMemo<BarChartDatum[]>(() => {
    const byMonth = new Map<string, { present: number; absent: number }>();

    for (const record of allRecords) {
      if (record.status !== 'present' && record.status !== 'absent') continue;
      const monthKey = record.date.slice(0, 7);
      const bucket = byMonth.get(monthKey) ?? { present: 0, absent: 0 };
      if (record.status === 'present') {
        bucket.present += 1;
      } else {
        bucket.absent += 1;
      }
      byMonth.set(monthKey, bucket);
    }

    const sortedKeys = Array.from(byMonth.keys())
      .sort((a, b) => a.localeCompare(b))
      .slice(-6);

    return sortedKeys.map((key) => {
      const counts = byMonth.get(key) ?? { present: 0, absent: 0 };
      const monthIndex = Number(key.slice(5, 7)) - 1;
      const pct = calcPercentage({
        initialPresent: 0,
        initialAbsent: 0,
        present: counts.present,
        absent: counts.absent,
      });
      return {
        label: getMonthShort(monthIndex),
        value: pct ?? 0,
        maxValue: 100,
      };
    });
  }, [allRecords]);

  const overallMessage = useMemo(() => {
    if (overallStats.percentage === null) {
      return 'ready when you are';
    }
    return overallStats.percentage >= overallStats.averageTarget
      ? "you're doing great"
      : 'keep going';
  }, [overallStats.averageTarget, overallStats.percentage]);

  const overallRingColor = useMemo(() => {
    if (overallStats.percentage === null) return colors.noClass;
    if (overallStats.percentage >= overallStats.averageTarget) return colors.present;
    if (overallStats.percentage >= overallStats.averageTarget - 10) return colors.warning;
    return colors.absent;
  }, [overallStats.averageTarget, overallStats.percentage]);

  const handleOpenSubject = (subject: SubjectWithStats) => {
    router.push(`/subject/${subject.id}`);
  };

  return (
    <SafeAreaView style={styles.safeArea} edges={['top']}>
      <DecorativeBlob
        variant="petal"
        size={240}
        opacity={0.45}
        color={colors.lilacMist}
        style={styles.topBlob}
      />
      <DecorativeBlob
        variant="circle"
        size={180}
        opacity={0.35}
        color={colors.blush}
        style={styles.sideBlob}
      />

      <ScrollView
        style={styles.scrollView}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            tintColor={colors.primaryDeep}
          />
        }
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        <Animated.View
          entering={FadeInDown.duration(ANIM_DURATION).easing(Easing.out(Easing.cubic))}
          style={styles.header}
        >
          <View style={styles.headerTextWrap}>
            <Text style={styles.screenTitle}>your progress</Text>
            <Text style={styles.screenSubtitle}>
              a calm summary of your classes
            </Text>
          </View>

          <Pressable
            onPress={() => router.push('/routine')}
            accessibilityRole="button"
            accessibilityLabel="Open weekly routine"
            style={styles.routineButton}
          >
            <CalendarDays size={16} color={colors.primaryDeep} strokeWidth={1.5} />
            <Text style={styles.routineButtonText}>routine</Text>
          </Pressable>
        </Animated.View>

        {activeSubjects.length === 0 ? (
          <EmptyState
            variant="notebook"
            title="no progress to chart yet"
            subtitle="add your subjects and start marking classes to see insights here."
            style={styles.emptyState}
          />
        ) : (
          <>
            {/* Overall editorial hero card */}
            <Animated.View
              entering={FadeInDown.delay(40).duration(ANIM_DURATION).easing(Easing.out(Easing.cubic))}
            >
              <Card style={styles.heroCard}>
                <View style={styles.heroRow}>
                  <ProgressRing
                    percentage={overallStats.percentage}
                    size={128}
                    strokeWidth={10}
                    color={overallRingColor}
                  />

                  <View style={styles.heroDetails}>
                    <Text style={styles.encouragingTitle}>{overallMessage}</Text>
                    <Text style={styles.heroSummary}>
                      {overallStats.totalClasses > 0
                        ? `${overallStats.totalAttended} of ${overallStats.totalClasses} classes attended`
                        : 'no classes recorded yet'}
                    </Text>

                    <View style={styles.streakBox}>
                      <View style={styles.streakIconWrap}>
                        <CalendarCheck
                          size={16}
                          color={colors.primaryDeep}
                          strokeWidth={1.5}
                        />
                      </View>
                      <View style={styles.streakCopy}>
                        <Text style={styles.streakValue}>
                          {streak} {streak === 1 ? 'day' : 'days'} streak
                        </Text>
                        <Text style={styles.streakCaption}>
                          all classes marked present
                        </Text>
                      </View>
                    </View>
                  </View>
                </View>
              </Card>
            </Animated.View>

            {/* Per-subject horizontal scroll row */}
            <Animated.View
              entering={FadeInDown.delay(90).duration(ANIM_DURATION).easing(Easing.out(Easing.cubic))}
              style={styles.sectionBlock}
            >
              <View style={styles.sectionHeader}>
                <Text style={styles.sectionTitle}>by subject</Text>
                <Text style={styles.sectionCaption}>
                  swipe across your {activeSubjects.length}{' '}
                  {activeSubjects.length === 1 ? 'subject' : 'subjects'}
                </Text>
              </View>

              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.subjectCarousel}
              >
                {activeSubjects.map((subject) => {
                  const guidance = attendanceGuidance(
                    {
                      initialPresent: subject.initialPresent,
                      initialAbsent: subject.initialAbsent,
                      present: subject.present,
                      absent: subject.absent,
                    },
                    subject.target
                  );
                  const belowTarget =
                    subject.percentage !== null && subject.percentage < subject.target;
                  const subjectAccent = subject.color || colors.primary;
                  const subjectTint = subject.colorTint || colors.lilacMist;

                  return (
                    <Card
                      key={subject.id}
                      onPress={() => handleOpenSubject(subject)}
                      style={styles.subjectMiniCard}
                      accessibilityLabel={`${subject.name}, ${formatPercentText(subject.percentage)}`}
                    >
                      <View style={styles.subjectTopRow}>
                        <ProgressRing
                          percentage={subject.percentage}
                          size={64}
                          strokeWidth={6}
                          color={subjectAccent}
                        />
                        <View style={styles.subjectPercentCol}>
                          <View
                            style={[
                              styles.targetBadge,
                              { backgroundColor: subjectTint },
                            ]}
                          >
                            <Text style={styles.targetBadgeText}>
                              target {subject.target}%
                            </Text>
                          </View>
                          <Text style={styles.subjectPercentValue}>
                            {formatPercentText(subject.percentage)}
                          </Text>
                        </View>
                      </View>

                      <Text style={styles.subjectCardName} numberOfLines={2}>
                        {subject.name}
                      </Text>

                      <Text
                        style={[
                          styles.subjectGuidance,
                          belowTarget && styles.subjectGuidanceWarn,
                        ]}
                        numberOfLines={2}
                      >
                        {guidance}
                      </Text>

                      <View style={styles.subjectFooter}>
                        <Text style={styles.subjectFooterLink}>view details</Text>
                        <ChevronRight
                          size={14}
                          color={colors.textMuted}
                          strokeWidth={1.5}
                        />
                      </View>
                    </Card>
                  );
                })}
              </ScrollView>
            </Animated.View>

            {/* Weekly attendance chart (Mon - Sat, present vs absent) */}
            <Animated.View
              entering={FadeInDown.delay(140).duration(ANIM_DURATION).easing(Easing.out(Easing.cubic))}
              style={styles.sectionBlock}
            >
              <View style={styles.sectionHeader}>
                <Text style={styles.sectionTitle}>weekly rhythm</Text>
                <Text style={styles.sectionCaption}>
                  present vs absent counts (mon – sat)
                </Text>
              </View>

              <Card style={styles.chartCard}>
                <View style={styles.chartTopBar}>
                  <View style={styles.legendRow}>
                    <View style={styles.legendItem}>
                      <View
                        style={[styles.legendDot, { backgroundColor: colors.present }]}
                      />
                      <Text style={styles.legendText}>
                        {weeklyStats.totalPresent} present
                      </Text>
                    </View>
                    <View style={styles.legendItem}>
                      <View
                        style={[styles.legendDot, { backgroundColor: colors.absent }]}
                      />
                      <Text style={styles.legendText}>
                        {weeklyStats.totalAbsent} absent
                      </Text>
                    </View>
                  </View>

                  <View style={styles.modePills}>
                    {(['both', 'present', 'absent'] as const).map((mode) => {
                      const active = weeklyMode === mode;
                      return (
                        <Pressable
                          key={mode}
                          onPress={() => setWeeklyMode(mode)}
                          accessibilityRole="button"
                          accessibilityState={{ selected: active }}
                          style={[
                            styles.modePill,
                            active && styles.modePillActive,
                          ]}
                        >
                          <Text
                            style={[
                              styles.modePillText,
                              active && styles.modePillTextActive,
                            ]}
                          >
                            {mode}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>
                </View>

                {weeklyMode === 'both' || weeklyMode === 'present' ? (
                  <View style={styles.chartGroup}>
                    <Text style={styles.chartSeriesLabel}>present classes</Text>
                    <BarChart
                      data={weeklyStats.presentData}
                      height={136}
                      barColor={colors.present}
                    />
                  </View>
                ) : null}

                {weeklyMode === 'both' || weeklyMode === 'absent' ? (
                  <View
                    style={[
                      styles.chartGroup,
                      weeklyMode === 'both' && styles.chartGroupSpaced,
                    ]}
                  >
                    <Text style={styles.chartSeriesLabel}>absent classes</Text>
                    <BarChart
                      data={weeklyStats.absentData}
                      height={136}
                      barColor={colors.absent}
                    />
                  </View>
                ) : null}
              </Card>
            </Animated.View>

            {/* Monthly overview */}
            <Animated.View
              entering={FadeInDown.delay(190).duration(ANIM_DURATION).easing(Easing.out(Easing.cubic))}
              style={styles.sectionBlock}
            >
              <View style={styles.sectionHeaderRow}>
                <View style={styles.sectionHeader}>
                  <Text style={styles.sectionTitle}>monthly overview</Text>
                  <Text style={styles.sectionCaption}>
                    percentage attended each month
                  </Text>
                </View>
                <TrendingUp
                  size={18}
                  color={colors.primaryDeep}
                  strokeWidth={1.5}
                />
              </View>

              <Card style={styles.chartCard}>
                {monthlyData.length > 0 ? (
                  <BarChart
                    data={monthlyData}
                    height={168}
                    barColor={colors.primary}
                  />
                ) : (
                  <View style={styles.chartEmptyNote}>
                    <Text style={styles.chartEmptyTitle}>no monthly data yet</Text>
                    <Text style={styles.chartEmptySubtitle}>
                      once you log present or absent classes, monthly percentages will appear here.
                    </Text>
                  </View>
                )}
              </Card>
            </Animated.View>
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: colors.background,
  },
  topBlob: {
    top: -40,
    right: -60,
  },
  sideBlob: {
    top: 320,
    left: -70,
  },
  scrollView: {
    flex: 1,
  },
  scrollContent: {
    paddingTop: spacing[4],
    paddingBottom: spacing[16] + spacing[10],
    gap: spacing[6],
  },
  header: {
    paddingHorizontal: spacing[5],
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: spacing[3],
  },
  headerTextWrap: {
    flex: 1,
    alignItems: 'flex-start',
  },
  screenTitle: {
    fontFamily: fontFamily.heading,
    fontSize: fontSize.screenTitle,
    lineHeight: lineHeight.screenTitle,
    color: colors.text,
    textAlign: 'left',
  },
  screenSubtitle: {
    fontFamily: fontFamily.body,
    fontSize: fontSize.body,
    lineHeight: lineHeight.body,
    color: colors.textMuted,
    marginTop: spacing[1],
    textAlign: 'left',
  },
  routineButton: {
    minHeight: 44,
    paddingHorizontal: spacing[4],
    borderRadius: radii.chip,
    backgroundColor: colors.surfaceTint,
    borderWidth: 1,
    borderColor: colors.border,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing[2],
    ...shadow.small,
  },
  routineButtonText: {
    fontFamily: fontFamily.bodySemiBold,
    fontSize: fontSize.caption,
    color: colors.primaryDeep,
  },
  emptyState: {
    marginTop: spacing[6],
  },
  heroCard: {
    marginHorizontal: spacing[5],
    padding: spacing[5],
  },
  heroRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing[5],
  },
  heroDetails: {
    flex: 1,
    alignItems: 'flex-start',
    gap: spacing[2],
  },
  encouragingTitle: {
    fontFamily: fontFamily.heading,
    fontSize: fontSize.sectionTitle,
    lineHeight: lineHeight.sectionTitle,
    color: colors.text,
    textAlign: 'left',
  },
  heroSummary: {
    fontFamily: fontFamily.body,
    fontSize: fontSize.body,
    lineHeight: lineHeight.body,
    color: colors.textMuted,
    textAlign: 'left',
  },
  streakBox: {
    marginTop: spacing[1],
    alignSelf: 'stretch',
    backgroundColor: colors.surfaceTint,
    borderRadius: radii.button,
    paddingHorizontal: spacing[3],
    paddingVertical: spacing[3],
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing[3],
    borderWidth: 1,
    borderColor: colors.border,
  },
  streakIconWrap: {
    width: 34,
    height: 34,
    borderRadius: radii.chip,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  streakCopy: {
    flex: 1,
    alignItems: 'flex-start',
  },
  streakValue: {
    fontFamily: fontFamily.bodyBold,
    fontSize: fontSize.body,
    color: colors.text,
  },
  streakCaption: {
    fontFamily: fontFamily.body,
    fontSize: fontSize.caption,
    lineHeight: lineHeight.caption,
    color: colors.textMuted,
  },
  sectionBlock: {
    gap: spacing[3],
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingRight: spacing[5],
  },
  sectionHeader: {
    paddingHorizontal: spacing[5],
    alignItems: 'flex-start',
    gap: spacing[0.5],
  },
  sectionTitle: {
    fontFamily: fontFamily.heading,
    fontSize: fontSize.sectionTitle,
    lineHeight: lineHeight.sectionTitle,
    color: colors.text,
    textAlign: 'left',
  },
  sectionCaption: {
    fontFamily: fontFamily.body,
    fontSize: fontSize.caption,
    lineHeight: lineHeight.caption,
    color: colors.textMuted,
    textAlign: 'left',
  },
  subjectCarousel: {
    paddingHorizontal: spacing[5],
    paddingVertical: spacing[2],
    gap: spacing[3],
  },
  subjectMiniCard: {
    width: 214,
    padding: spacing[4],
    alignItems: 'flex-start',
    gap: spacing[3],
  },
  subjectTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    alignSelf: 'stretch',
    gap: spacing[3],
  },
  subjectPercentCol: {
    flex: 1,
    alignItems: 'flex-end',
    gap: spacing[1],
  },
  targetBadge: {
    paddingHorizontal: spacing[2],
    paddingVertical: spacing[1],
    borderRadius: radii.chip,
  },
  targetBadgeText: {
    fontFamily: fontFamily.bodySemiBold,
    fontSize: fontSize.caption,
    color: colors.text,
  },
  subjectPercentValue: {
    fontFamily: fontFamily.heading,
    fontSize: fontSize.sectionTitle,
    color: colors.text,
  },
  subjectCardName: {
    fontFamily: fontFamily.heading,
    fontSize: fontSize.body + 2,
    color: colors.text,
    textAlign: 'left',
  },
  subjectGuidance: {
    fontFamily: fontFamily.bodySemiBold,
    fontSize: fontSize.caption,
    lineHeight: lineHeight.caption,
    color: colors.textMuted,
    textAlign: 'left',
  },
  subjectGuidanceWarn: {
    color: colors.primaryDeep,
  },
  subjectFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing[1],
    marginTop: spacing[1],
  },
  subjectFooterLink: {
    fontFamily: fontFamily.bodySemiBold,
    fontSize: fontSize.caption,
    color: colors.textMuted,
  },
  chartCard: {
    marginHorizontal: spacing[5],
    padding: spacing[5],
  },
  chartTopBar: {
    gap: spacing[3],
    marginBottom: spacing[4],
  },
  legendRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing[4],
  },
  legendItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing[2],
  },
  legendDot: {
    width: 10,
    height: 10,
    borderRadius: radii.chip,
  },
  legendText: {
    fontFamily: fontFamily.bodySemiBold,
    fontSize: fontSize.caption,
    color: colors.textMuted,
  },
  modePills: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing[2],
  },
  modePill: {
    minHeight: 44,
    paddingHorizontal: spacing[4],
    borderRadius: radii.chip,
    backgroundColor: colors.surfaceTint,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modePillActive: {
    backgroundColor: colors.primarySoft,
    borderColor: colors.primary,
  },
  modePillText: {
    fontFamily: fontFamily.bodySemiBold,
    fontSize: fontSize.caption,
    color: colors.textMuted,
  },
  modePillTextActive: {
    color: colors.primaryDeep,
  },
  chartGroup: {
    gap: spacing[2],
  },
  chartGroupSpaced: {
    marginTop: spacing[4],
    paddingTop: spacing[4],
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  chartSeriesLabel: {
    fontFamily: fontFamily.bodySemiBold,
    fontSize: fontSize.caption,
    color: colors.textMuted,
    textAlign: 'left',
  },
  chartEmptyNote: {
    paddingVertical: spacing[6],
    alignItems: 'flex-start',
    gap: spacing[1],
  },
  chartEmptyTitle: {
    fontFamily: fontFamily.heading,
    fontSize: fontSize.body + 1,
    color: colors.text,
  },
  chartEmptySubtitle: {
    fontFamily: fontFamily.body,
    fontSize: fontSize.body,
    lineHeight: lineHeight.body,
    color: colors.textMuted,
  },
});
