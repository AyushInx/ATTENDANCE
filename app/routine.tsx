import React, { useMemo, useRef, useState, type ComponentRef } from 'react';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Animated, { Easing, FadeInDown } from 'react-native-reanimated';
import { router } from 'expo-router';
import { ArrowLeft, Clock, MapPin, Sun } from 'lucide-react-native';

import {
  colors,
  fontFamily,
  fontSize,
  lineHeight,
  radii,
  shadow,
  spacing,
} from '../src/theme';
import { useSubjectsStore } from '../src/store';
import type { ClassSlot, SubjectWithStats, Weekday } from '../src/types';
import {
  formatTime,
  getWeekdayName,
  getWeekdayShort,
} from '../src/utils';
import { EmptyState } from '../src/components/decorative/EmptyState';
import { DecorativeBlob } from '../src/components/decorative/Blob';

const ORDERED_WEEKDAYS: Weekday[] = [1, 2, 3, 4, 5, 6, 0];
const COLUMN_WIDTH = 228;
const COLUMN_GAP = spacing[3];
const ANIM_DURATION = 240;

interface RoutineEntry {
  slot: ClassSlot;
  subject: SubjectWithStats;
}

export default function RoutineScreen() {
  const { subjects } = useSubjectsStore();
  const weekScrollRef = useRef<ComponentRef<typeof ScrollView>>(null);

  const todayWeekday = new Date().getDay() as Weekday;
  const [selectedDay, setSelectedDay] = useState<Weekday>(todayWeekday);

  const activeSubjects = useMemo<SubjectWithStats[]>(() => {
    const list: SubjectWithStats[] = subjects;
    return list.filter((subject) => !subject.archived);
  }, [subjects]);

  const columns = useMemo(() => {
    const grouped: Record<Weekday, RoutineEntry[]> = {
      0: [],
      1: [],
      2: [],
      3: [],
      4: [],
      5: [],
      6: [],
    };

    for (const subject of activeSubjects) {
      for (const slot of subject.slots) {
        grouped[slot.weekday].push({ slot, subject });
      }
    }

    return ORDERED_WEEKDAYS.map((weekday) => {
      const entries = grouped[weekday].sort((a, b) =>
        a.slot.startTime.localeCompare(b.slot.startTime)
      );
      return { weekday, entries };
    });
  }, [activeSubjects]);

  const handleBack = () => {
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace('/');
    }
  };

  const handleSelectDay = (weekday: Weekday, index: number) => {
    setSelectedDay(weekday);
    weekScrollRef.current?.scrollTo({
      x: index * (COLUMN_WIDTH + COLUMN_GAP),
      animated: true,
    });
  };

  const handleOpenSubject = (subjectId: number) => {
    router.push(`/subject/${subjectId}`);
  };

  return (
    <SafeAreaView style={styles.safeArea} edges={['top', 'bottom']}>
      <DecorativeBlob
        variant="flower"
        size={220}
        opacity={0.42}
        color={colors.lilacMist}
        style={styles.topBlob}
      />

      {/* Editorial Header */}
      <Animated.View
        entering={FadeInDown.duration(ANIM_DURATION).easing(Easing.out(Easing.cubic))}
        style={styles.header}
      >
        <Pressable
          onPress={handleBack}
          accessibilityRole="button"
          accessibilityLabel="Go back"
          style={styles.backButton}
        >
          <ArrowLeft size={20} color={colors.text} strokeWidth={1.5} />
        </Pressable>

        <View style={styles.headerCopy}>
          <Text style={styles.screenTitle}>weekly routine</Text>
          <Text style={styles.screenSubtitle}>
            tap any class to open its subject page
          </Text>
        </View>
      </Animated.View>

      {activeSubjects.length === 0 ? (
        <View style={styles.emptyWrap}>
          <EmptyState
            variant="teacup"
            title="your week is wide open"
            subtitle="add subjects with class timings to build your weekly routine."
          />
        </View>
      ) : (
        <>
          {/* Day selector strip for quick jumping */}
          <Animated.View
            entering={FadeInDown.delay(40).duration(ANIM_DURATION).easing(Easing.out(Easing.cubic))}
          >
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.dayTabsRow}
            >
              {columns.map(({ weekday, entries }, index) => {
                const isSelected = selectedDay === weekday;
                const isTodayDay = weekday === todayWeekday;

                return (
                  <Pressable
                    key={weekday}
                    onPress={() => handleSelectDay(weekday, index)}
                    accessibilityRole="button"
                    accessibilityState={{ selected: isSelected }}
                    accessibilityLabel={`${getWeekdayName(weekday)}, ${entries.length} classes`}
                    style={[
                      styles.dayTab,
                      isSelected && styles.dayTabSelected,
                    ]}
                  >
                    <Text
                      style={[
                        styles.dayTabText,
                        isSelected && styles.dayTabTextSelected,
                      ]}
                    >
                      {getWeekdayShort(weekday).toLowerCase()}
                    </Text>
                    {isTodayDay ? <View style={styles.todayDot} /> : null}
                  </Pressable>
                );
              })}
            </ScrollView>
          </Animated.View>

          {/* 7-column horizontal planner spread */}
          <ScrollView
            ref={weekScrollRef}
            horizontal
            showsHorizontalScrollIndicator={false}
            decelerationRate="fast"
            snapToInterval={COLUMN_WIDTH + COLUMN_GAP}
            snapToAlignment="start"
            contentContainerStyle={styles.weekScrollContent}
          >
            {columns.map(({ weekday, entries }, colIndex) => {
              const isTodayDay = weekday === todayWeekday;
              const isSelected = selectedDay === weekday;
              const dayName = getWeekdayName(weekday).toLowerCase();

              return (
                <Animated.View
                  key={weekday}
                  entering={FadeInDown.delay(60 + colIndex * 25)
                    .duration(ANIM_DURATION)
                    .easing(Easing.out(Easing.cubic))}
                  style={[
                    styles.dayColumn,
                    isTodayDay && styles.dayColumnToday,
                    isSelected && !isTodayDay && styles.dayColumnSelected,
                  ]}
                >
                  <View style={styles.columnHeader}>
                    <View style={styles.columnTitleRow}>
                      <Text style={styles.columnTitle}>{dayName}</Text>
                      {isTodayDay ? (
                        <View style={styles.todayBadge}>
                          <Text style={styles.todayBadgeText}>today</Text>
                        </View>
                      ) : null}
                    </View>
                    <Text style={styles.columnCount}>
                      {entries.length === 0
                        ? 'free day'
                        : `${entries.length} ${entries.length === 1 ? 'class' : 'classes'}`}
                    </Text>
                  </View>

                  <ScrollView
                    style={styles.slotsScroll}
                    contentContainerStyle={styles.slotsContent}
                    showsVerticalScrollIndicator={false}
                    nestedScrollEnabled
                  >
                    {entries.length === 0 ? (
                      <View style={styles.freeDayCard}>
                        <Sun
                          size={18}
                          color={colors.textMuted}
                          strokeWidth={1.5}
                        />
                        <Text style={styles.freeDayTitle}>free day</Text>
                        <Text style={styles.freeDaySubtitle}>
                          no classes scheduled
                        </Text>
                      </View>
                    ) : (
                      entries.map(({ slot, subject }) => {
                        const subjectColor = subject.color || colors.primary;
                        const subjectTint = subject.colorTint || colors.lilacMist;
                        const hasRoom = subject.room.trim().length > 0;

                        return (
                          <Pressable
                            key={slot.id}
                            onPress={() => handleOpenSubject(subject.id)}
                            accessibilityRole="button"
                            accessibilityLabel={`${subject.name}, ${formatTime(slot.startTime)} to ${formatTime(slot.endTime)}${hasRoom ? `, ${subject.room}` : ''}`}
                            style={({ pressed }) => [
                              styles.slotCard,
                              pressed && styles.slotCardPressed,
                            ]}
                          >
                            <View
                              style={[
                                styles.slotAccentBar,
                                { backgroundColor: subjectColor },
                              ]}
                            />

                            <View style={styles.slotBody}>
                              <View style={styles.slotTopRow}>
                                <Text
                                  style={[
                                    styles.slotSubjectName,
                                    { color: subjectColor },
                                  ]}
                                  numberOfLines={2}
                                >
                                  {subject.name}
                                </Text>
                                <View
                                  style={[
                                    styles.typeBadge,
                                    { backgroundColor: subjectTint },
                                  ]}
                                >
                                  <Text style={styles.typeBadgeText}>
                                    {subject.type}
                                  </Text>
                                </View>
                              </View>

                              <View style={styles.slotMetaRow}>
                                <Clock
                                  size={13}
                                  color={colors.textMuted}
                                  strokeWidth={1.5}
                                />
                                <Text style={styles.slotMetaText}>
                                  {formatTime(slot.startTime)} –{' '}
                                  {formatTime(slot.endTime)}
                                </Text>
                              </View>

                              {hasRoom ? (
                                <View style={styles.slotMetaRow}>
                                  <MapPin
                                    size={13}
                                    color={colors.textMuted}
                                    strokeWidth={1.5}
                                  />
                                  <Text
                                    style={styles.slotMetaText}
                                    numberOfLines={1}
                                  >
                                    {subject.room}
                                  </Text>
                                </View>
                              ) : null}
                            </View>
                          </Pressable>
                        );
                      })
                    )}
                  </ScrollView>
                </Animated.View>
              );
            })}
          </ScrollView>
        </>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: colors.background,
  },
  topBlob: {
    top: -30,
    right: -50,
  },
  header: {
    paddingHorizontal: spacing[5],
    paddingTop: spacing[3],
    paddingBottom: spacing[3],
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing[3],
  },
  backButton: {
    width: 44,
    height: 44,
    borderRadius: radii.chip,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
    ...shadow.small,
  },
  headerCopy: {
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
    marginTop: spacing[0.5],
    textAlign: 'left',
  },
  emptyWrap: {
    flex: 1,
    justifyContent: 'center',
  },
  dayTabsRow: {
    paddingHorizontal: spacing[5],
    paddingVertical: spacing[2],
    gap: spacing[2],
  },
  dayTab: {
    minWidth: 52,
    minHeight: 44,
    paddingHorizontal: spacing[3],
    borderRadius: radii.chip,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing[1],
  },
  dayTabSelected: {
    backgroundColor: colors.primarySoft,
    borderColor: colors.primary,
  },
  dayTabText: {
    fontFamily: fontFamily.bodySemiBold,
    fontSize: fontSize.caption,
    color: colors.textMuted,
  },
  dayTabTextSelected: {
    color: colors.primaryDeep,
  },
  todayDot: {
    width: 6,
    height: 6,
    borderRadius: radii.chip,
    backgroundColor: colors.primaryDeep,
  },
  weekScrollContent: {
    paddingHorizontal: spacing[5],
    paddingTop: spacing[3],
    paddingBottom: spacing[6],
    gap: COLUMN_GAP,
    alignItems: 'stretch',
  },
  dayColumn: {
    width: COLUMN_WIDTH,
    backgroundColor: colors.surface,
    borderRadius: radii.card,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing[4],
    ...shadow.card,
  },
  dayColumnToday: {
    borderColor: colors.primary,
  },
  dayColumnSelected: {
    borderColor: colors.primarySoft,
  },
  columnHeader: {
    alignItems: 'flex-start',
    paddingBottom: spacing[3],
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
    gap: spacing[1],
  },
  columnTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    alignSelf: 'stretch',
    gap: spacing[2],
  },
  columnTitle: {
    fontFamily: fontFamily.heading,
    fontSize: fontSize.sectionTitle,
    lineHeight: lineHeight.sectionTitle,
    color: colors.text,
    textAlign: 'left',
  },
  todayBadge: {
    backgroundColor: colors.primarySoft,
    borderRadius: radii.chip,
    paddingHorizontal: spacing[2],
    paddingVertical: spacing[0.5],
  },
  todayBadgeText: {
    fontFamily: fontFamily.bodySemiBold,
    fontSize: fontSize.caption,
    color: colors.primaryDeep,
  },
  columnCount: {
    fontFamily: fontFamily.body,
    fontSize: fontSize.caption,
    lineHeight: lineHeight.caption,
    color: colors.textMuted,
    textAlign: 'left',
  },
  slotsScroll: {
    flex: 1,
    marginTop: spacing[3],
  },
  slotsContent: {
    gap: spacing[3],
    paddingBottom: spacing[2],
  },
  freeDayCard: {
    backgroundColor: colors.surfaceTint,
    borderRadius: radii.button,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: colors.border,
    padding: spacing[4],
    alignItems: 'flex-start',
    gap: spacing[1],
  },
  freeDayTitle: {
    fontFamily: fontFamily.bodySemiBold,
    fontSize: fontSize.body,
    color: colors.textMuted,
    marginTop: spacing[1],
  },
  freeDaySubtitle: {
    fontFamily: fontFamily.body,
    fontSize: fontSize.caption,
    lineHeight: lineHeight.caption,
    color: colors.textMuted,
  },
  slotCard: {
    minHeight: 44,
    backgroundColor: colors.background,
    borderRadius: radii.button,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing[3],
    flexDirection: 'row',
    alignItems: 'stretch',
    gap: spacing[3],
  },
  slotCardPressed: {
    backgroundColor: colors.surfaceTint,
    opacity: 0.9,
  },
  slotAccentBar: {
    width: 4,
    borderRadius: radii.chip,
  },
  slotBody: {
    flex: 1,
    alignItems: 'flex-start',
    gap: spacing[1],
  },
  slotTopRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    alignSelf: 'stretch',
    gap: spacing[2],
  },
  slotSubjectName: {
    flex: 1,
    fontFamily: fontFamily.bodyBold,
    fontSize: fontSize.body,
    textAlign: 'left',
  },
  typeBadge: {
    borderRadius: radii.chip,
    paddingHorizontal: spacing[2],
    paddingVertical: spacing[0.5],
  },
  typeBadgeText: {
    fontFamily: fontFamily.bodySemiBold,
    fontSize: fontSize.caption - 1,
    color: colors.text,
  },
  slotMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing[1] + spacing[0.5],
  },
  slotMetaText: {
    fontFamily: fontFamily.body,
    fontSize: fontSize.caption,
    lineHeight: lineHeight.caption,
    color: colors.textMuted,
  },
});
