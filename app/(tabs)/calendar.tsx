import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import Animated, {
  Easing,
  FadeIn,
  FadeInDown,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  BookOpen,
  CalendarOff,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  Minus,
  Plus,
  Sparkles,
  Sun,
  Trash2,
  X,
} from 'lucide-react-native';

import {
  colors,
  fontFamily,
  fontSize,
  radii,
  shadow,
  spacing,
  withAlpha,
} from '../../src/theme';
import { useSubjectsStore } from '../../src/store';
import { useCloudRefresh } from '../../src/hooks/useCloudRefresh';
import type {
  AttendanceRecord,
  AttendanceStatus,
  ClassSlot,
  Holiday,
  Subject,
  SubjectWithStats,
} from '../../src/types';
import {
  formatTime,
  fromDateString,
  getCalendarGrid,
  getDateRange,
  getMonthName,
  getWeekdayShort,
  toDateString,
} from '../../src/utils';
import { PrimaryButton, SecondaryButton } from '../../src/components/ui/Button';
import { Card } from '../../src/components/ui/Card';
import { Input } from '../../src/components/ui/Input';
import { DecorativeBlob } from '../../src/components/decorative/Blob';

const WEEKDAY_LETTERS = ['S', 'M', 'T', 'W', 'T', 'F', 'S'] as const;
const SHEET_SLIDE_OFFSET = 320;
const ANIM_DURATION_MS = 240;

const STATUS_OPTIONS: {
  status: AttendanceStatus;
  label: string;
  accent: string;
}[] = [
  { status: 'present', label: 'present', accent: colors.present },
  { status: 'absent', label: 'absent', accent: colors.absent },
  { status: 'no_class', label: 'no class', accent: colors.noClass },
];

function formatReadableDate(dateStr: string): string {
  const date = fromDateString(dateStr);
  const weekday = getWeekdayShort(date.getDay()).toLowerCase();
  const month = getMonthName(date.getMonth()).toLowerCase();
  return `${weekday}, ${month} ${date.getDate()}, ${date.getFullYear()}`;
}

function formatCompactDate(dateStr: string): string {
  const date = fromDateString(dateStr);
  const month = getMonthName(date.getMonth()).slice(0, 3).toLowerCase();
  return `${month} ${date.getDate()}, ${date.getFullYear()}`;
}

function parseExtraTimeLabel(note: string): string {
  const match = note.match(/(\d{1,2}:\d{2})\s*-\s*(\d{1,2}:\d{2})/);
  if (!match) return 'extra class';
  return `${formatTime(match[1])} – ${formatTime(match[2])} · extra`;
}

function isValidTimeInput(value: string): boolean {
  return /^([01]\d|2[0-3]):([0-5]\d)$/.test(value.trim());
}

interface DayScheduledItem {
  key: string;
  subject: Subject;
  slot: ClassSlot | null;
  record: AttendanceRecord | null;
  timeLabel: string;
  sortTime: string;
  isExtra: boolean;
}

interface BottomSheetModalProps {
  visible: boolean;
  title: string;
  subtitle?: string;
  onClose: () => void;
  children: React.ReactNode;
}

function BottomSheetModal({
  visible,
  title,
  subtitle,
  onClose,
  children,
}: BottomSheetModalProps) {
  const insets = useSafeAreaInsets();
  const translateY = useSharedValue(SHEET_SLIDE_OFFSET);
  const backdropOpacity = useSharedValue(0);
  const closeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (visible) {
      translateY.set(SHEET_SLIDE_OFFSET);
      backdropOpacity.set(0);
      translateY.set(
        withTiming(0, {
          duration: 260,
          easing: Easing.out(Easing.cubic),
        })
      );
      backdropOpacity.set(
        withTiming(1, {
          duration: 220,
          easing: Easing.out(Easing.cubic),
        })
      );
    }
  }, [backdropOpacity, translateY, visible]);

  useEffect(() => {
    return () => {
      if (closeTimerRef.current !== null) {
        clearTimeout(closeTimerRef.current);
      }
    };
  }, []);

  const handleClose = useCallback(() => {
    if (closeTimerRef.current !== null) {
      clearTimeout(closeTimerRef.current);
    }
    translateY.set(
      withTiming(SHEET_SLIDE_OFFSET, {
        duration: 200,
        easing: Easing.in(Easing.cubic),
      })
    );
    backdropOpacity.set(
      withTiming(0, {
        duration: 200,
        easing: Easing.in(Easing.cubic),
      })
    );
    closeTimerRef.current = setTimeout(() => {
      onClose();
    }, 200);
  }, [backdropOpacity, onClose, translateY]);

  const sheetAnimatedStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: translateY.get() }],
  }));

  const backdropAnimatedStyle = useAnimatedStyle(() => ({
    opacity: backdropOpacity.get(),
  }));

  if (!visible) return null;

  return (
    <Modal
      visible={visible}
      transparent
      animationType="none"
      statusBarTranslucent
      onRequestClose={handleClose}
    >
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={styles.modalRoot}
      >
        <Animated.View style={[styles.modalBackdrop, backdropAnimatedStyle]}>
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={handleClose}
            accessibilityRole="button"
            accessibilityLabel="close sheet"
          />
        </Animated.View>

        <Animated.View
          style={[
            styles.sheetContainer,
            { paddingBottom: Math.max(insets.bottom, spacing[4]) + spacing[2] },
            sheetAnimatedStyle,
          ]}
        >
          <View style={styles.sheetHandle} />

          <View style={styles.sheetHeader}>
            <View style={styles.sheetHeaderText}>
              <Text style={styles.sheetTitle}>{title}</Text>
              {subtitle ? (
                <Text style={styles.sheetSubtitle}>{subtitle}</Text>
              ) : null}
            </View>

            <Pressable
              onPress={handleClose}
              accessibilityRole="button"
              accessibilityLabel="close"
              style={styles.closeButton}
            >
              <X size={20} color={colors.textMuted} strokeWidth={1.5} />
            </Pressable>
          </View>

          <ScrollView
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={styles.sheetScrollContent}
          >
            {children}
          </ScrollView>
        </Animated.View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

export default function CalendarScreen() {
  const insets = useSafeAreaInsets();
  const {
    subjects,
    holidays,
    loadSubjects,
    loadHolidays,
    getRecordsForDate,
    markAttendance,
    updateRecordStatus,
    deleteRecord,
    addExtraClass,
    markHolidayRange,
    deleteHoliday,
  } = useSubjectsStore();

  const todayStr = useMemo(() => toDateString(new Date()), []);
  const initialToday = useMemo(() => fromDateString(todayStr), [todayStr]);

  const [viewYear, setViewYear] = useState(initialToday.getFullYear());
  const [viewMonth, setViewMonth] = useState(initialToday.getMonth());
  const [selectedDate, setSelectedDate] = useState<string | null>(null);
  const [isDaySheetOpen, setIsDaySheetOpen] = useState(false);
  const [isHolidaySheetOpen, setIsHolidaySheetOpen] = useState(false);
  const [mutationTick, setMutationTick] = useState(0);
  const { refreshing, onRefresh } = useCloudRefresh();

  // Extra class inline form state inside day sheet
  const [showExtraForm, setShowExtraForm] = useState(false);
  const [extraSubjectId, setExtraSubjectId] = useState<number | null>(null);
  const [extraStartTime, setExtraStartTime] = useState('10:00');
  const [extraEndTime, setExtraEndTime] = useState('11:00');
  const [extraError, setExtraError] = useState('');

  // Holiday range modal state
  const [holidayViewYear, setHolidayViewYear] = useState(initialToday.getFullYear());
  const [holidayViewMonth, setHolidayViewMonth] = useState(initialToday.getMonth());
  const [rangeStart, setRangeStart] = useState(todayStr);
  const [rangeEnd, setRangeEnd] = useState(todayStr);
  const [pickingEnd, setPickingEnd] = useState(false);
  const [holidayReason, setHolidayReason] = useState('');

  useEffect(() => {
    loadSubjects();
    loadHolidays();
  }, [loadHolidays, loadSubjects]);

  const bumpMutation = useCallback(() => {
    setMutationTick((prev) => prev + 1);
  }, []);

  const grid = useMemo(
    () => getCalendarGrid(viewYear, viewMonth),
    [viewYear, viewMonth]
  );

  const holidayGrid = useMemo(
    () => getCalendarGrid(holidayViewYear, holidayViewMonth),
    [holidayViewYear, holidayViewMonth]
  );

  const activeSubjects = useMemo(
    () => subjects.filter((s) => !s.archived),
    [subjects]
  );

  const subjectById = useMemo(() => {
    const map = new Map<number, SubjectWithStats>();
    for (const s of subjects) {
      map.set(s.id, s);
    }
    return map;
  }, [subjects]);

  const holidayByDate = useMemo(() => {
    const map = new Map<string, Holiday>();
    for (const h of holidays) {
      map.set(h.date, h);
    }
    return map;
  }, [holidays]);

  const slotsByWeekday = useMemo(() => {
    const map = new Map<number, { slot: ClassSlot; subject: SubjectWithStats }[]>();
    for (const subject of activeSubjects) {
      for (const slot of subject.slots) {
        const list = map.get(slot.weekday) ?? [];
        list.push({ slot, subject });
        map.set(slot.weekday, list);
      }
    }
    for (const list of map.values()) {
      list.sort((a, b) => a.slot.startTime.localeCompare(b.slot.startTime));
    }
    return map;
  }, [activeSubjects]);

  const recordsByDate = useMemo(() => {
    const map = new Map<string, AttendanceRecord[]>();
    // mutationTick and subjects ensure cache refreshes after attendance edits
    void mutationTick;
    void subjects;
    for (const week of grid) {
      for (const cell of week) {
        if (!cell) continue;
        const dateStr = toDateString(cell);
        map.set(dateStr, getRecordsForDate(dateStr));
      }
    }
    if (selectedDate && !map.has(selectedDate)) {
      map.set(selectedDate, getRecordsForDate(selectedDate));
    }
    return map;
  }, [getRecordsForDate, grid, mutationTick, selectedDate, subjects]);

  const handlePrevMonth = () => {
    if (viewMonth === 0) {
      setViewYear((y) => y - 1);
      setViewMonth(11);
    } else {
      setViewMonth((m) => m - 1);
    }
  };

  const handleNextMonth = () => {
    if (viewMonth === 11) {
      setViewYear((y) => y + 1);
      setViewMonth(0);
    } else {
      setViewMonth((m) => m + 1);
    }
  };

  const handleJumpToday = () => {
    setViewYear(initialToday.getFullYear());
    setViewMonth(initialToday.getMonth());
  };

  const handleOpenDay = (date: Date) => {
    const dateStr = toDateString(date);
    setSelectedDate(dateStr);
    setShowExtraForm(false);
    setExtraError('');
    setExtraSubjectId(activeSubjects[0]?.id ?? null);
    setIsDaySheetOpen(true);
  };

  const handleCloseDaySheet = () => {
    setIsDaySheetOpen(false);
    setShowExtraForm(false);
    setExtraError('');
  };

  const handleOpenHolidaySheet = () => {
    const anchor = selectedDate ?? todayStr;
    const anchorDate = fromDateString(anchor);
    setHolidayViewYear(anchorDate.getFullYear());
    setHolidayViewMonth(anchorDate.getMonth());
    setRangeStart(anchor);
    setRangeEnd(anchor);
    setPickingEnd(false);
    setHolidayReason('');
    setIsHolidaySheetOpen(true);
  };

  const handleHolidayDateTap = (dateStr: string) => {
    if (!pickingEnd) {
      setRangeStart(dateStr);
      setRangeEnd(dateStr);
      setPickingEnd(true);
    } else {
      if (dateStr < rangeStart) {
        setRangeEnd(rangeStart);
        setRangeStart(dateStr);
      } else {
        setRangeEnd(dateStr);
      }
      setPickingEnd(false);
    }
  };

  const handleHolidayPrevMonth = () => {
    if (holidayViewMonth === 0) {
      setHolidayViewYear((y) => y - 1);
      setHolidayViewMonth(11);
    } else {
      setHolidayViewMonth((m) => m - 1);
    }
  };

  const handleHolidayNextMonth = () => {
    if (holidayViewMonth === 11) {
      setHolidayViewYear((y) => y + 1);
      setHolidayViewMonth(0);
    } else {
      setHolidayViewMonth((m) => m + 1);
    }
  };

  const handleSaveHolidayRange = () => {
    const start = rangeStart <= rangeEnd ? rangeStart : rangeEnd;
    const end = rangeStart <= rangeEnd ? rangeEnd : rangeStart;
    markHolidayRange(start, end, holidayReason.trim() || 'holiday');
    setIsHolidaySheetOpen(false);
    bumpMutation();
  };

  const handleRemoveHoliday = (holidayId: number) => {
    deleteHoliday(holidayId);
    bumpMutation();
  };

  const handleMarkStatus = (
    subjectId: number,
    slotId: number | null,
    status: AttendanceStatus,
    isExtra = false,
    existingRecordId?: number
  ) => {
    if (!selectedDate) return;
    if (isExtra && existingRecordId) {
      updateRecordStatus(existingRecordId, status);
    } else {
      markAttendance(subjectId, slotId, selectedDate, status, isExtra);
    }
    bumpMutation();
  };

  const handleMarkWholeDayNoClass = () => {
    if (!selectedDate) return;
    for (const item of selectedDayItems) {
      if (item.slot) {
        markAttendance(item.subject.id, item.slot.id, selectedDate, 'no_class', false);
      } else if (item.record) {
        updateRecordStatus(item.record.id, 'no_class');
      }
    }
    bumpMutation();
  };

  const handleMarkSelectedDayAsHoliday = () => {
    if (!selectedDate) return;
    markHolidayRange(selectedDate, selectedDate, 'holiday');
    bumpMutation();
  };

  const handleSaveExtraClass = () => {
    if (!selectedDate) return;
    if (!extraSubjectId) {
      setExtraError('please choose a subject');
      return;
    }
    if (!isValidTimeInput(extraStartTime) || !isValidTimeInput(extraEndTime)) {
      setExtraError('use HH:mm format, e.g. 14:30');
      return;
    }
    addExtraClass(
      extraSubjectId,
      selectedDate,
      extraStartTime.trim(),
      extraEndTime.trim()
    );
    setShowExtraForm(false);
    setExtraError('');
    bumpMutation();
  };

  const selectedHoliday = selectedDate ? holidayByDate.get(selectedDate) : undefined;

  const selectedDayItems: DayScheduledItem[] = (() => {
    if (!selectedDate) return [];
    const dateObj = fromDateString(selectedDate);
    const weekday = dateObj.getDay();
    const dayRecords = recordsByDate.get(selectedDate) ?? [];
    const scheduled = slotsByWeekday.get(weekday) ?? [];

    const items: DayScheduledItem[] = [];
    const matchedRecordIds = new Set<number>();

    for (const { slot, subject } of scheduled) {
      const record = dayRecords.find((r) => r.slotId === slot.id) ?? null;
      if (subject.startDate && selectedDate < subject.startDate && !record) {
        continue;
      }
      if (record) {
        matchedRecordIds.add(record.id);
      }
      items.push({
        key: `slot-${slot.id}`,
        subject,
        slot,
        record,
        timeLabel: `${formatTime(slot.startTime)} – ${formatTime(slot.endTime)}`,
        sortTime: slot.startTime,
        isExtra: false,
      });
    }

    for (const record of dayRecords) {
      if (matchedRecordIds.has(record.id)) continue;
      const subject = subjectById.get(record.subjectId);
      if (!subject) continue;
      items.push({
        key: `record-${record.id}`,
        subject,
        slot: null,
        record,
        timeLabel: parseExtraTimeLabel(record.note),
        sortTime: '99:99',
        isExtra: record.isExtra || record.slotId === null,
      });
    }

    items.sort((a, b) => a.sortTime.localeCompare(b.sortTime));
    return items;
  })();

  const holidayRangeDates = useMemo(
    () => getDateRange(rangeStart <= rangeEnd ? rangeStart : rangeEnd, rangeStart <= rangeEnd ? rangeEnd : rangeStart),
    [rangeEnd, rangeStart]
  );

  const isViewingCurrentMonth =
    viewYear === initialToday.getFullYear() && viewMonth === initialToday.getMonth();

  const selectedDateSubtitle = useMemo(() => {
    if (!selectedDate) return undefined;
    if (selectedDate === todayStr) return 'today · tap a status to mark';
    if (selectedDate < todayStr) return 'past date · tap to update or log missed markings';
    return 'upcoming date';
  }, [selectedDate, todayStr]);

  const monthHolidayCount = useMemo(() => {
    const prefix = `${viewYear}-${String(viewMonth + 1).padStart(2, '0')}-`;
    return holidays.filter((h) => h.date.startsWith(prefix)).length;
  }, [holidays, viewMonth, viewYear]);

  return (
    <SafeAreaView edges={['top']} style={styles.safeArea}>
      <View style={styles.root}>
        <DecorativeBlob
          variant="flower"
          size={240}
          opacity={0.45}
          color={colors.lilacMist}
          style={styles.topBlob}
        />
        <DecorativeBlob
          variant="petal"
          size={190}
          opacity={0.35}
          color={colors.blush}
          style={styles.bottomBlob}
        />

        <ScrollView
          showsVerticalScrollIndicator={false}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={onRefresh}
              tintColor={colors.primaryDeep}
            />
          }
          contentContainerStyle={[
            styles.scrollContent,
            { paddingBottom: insets.bottom + spacing[16] + spacing[6] },
          ]}
        >
          {/* Editorial Header */}
          <Animated.View
            entering={FadeInDown.duration(ANIM_DURATION_MS).easing(Easing.out(Easing.cubic))}
            style={styles.headerSection}
          >
            <View style={styles.headerTopRow}>
              <View style={styles.headerTitleBlock}>
                <Text style={styles.screenTitle}>calendar</Text>
                <Text style={styles.screenSubtitle}>
                  tap any day to view classes or edit past markings
                </Text>
              </View>
            </View>

            <View style={styles.headerActionRow}>
              <SecondaryButton
                title="mark holiday"
                icon={CalendarOff}
                onPress={handleOpenHolidaySheet}
                style={styles.markHolidayButton}
              />
              {!isViewingCurrentMonth ? (
                <Pressable
                  onPress={handleJumpToday}
                  accessibilityRole="button"
                  accessibilityLabel="jump to current month"
                  style={styles.todayJumpButton}
                >
                  <Text style={styles.todayJumpText}>today</Text>
                </Pressable>
              ) : null}
            </View>
          </Animated.View>

          {/* Main Planner Calendar Card */}
          <Card style={styles.calendarCard}>
            {/* Month Navigation Header */}
            <View style={styles.monthHeader}>
              <Pressable
                onPress={handlePrevMonth}
                accessibilityRole="button"
                accessibilityLabel="previous month"
                style={styles.monthArrowButton}
              >
                <ChevronLeft size={20} color={colors.primaryDeep} strokeWidth={1.5} />
              </Pressable>

              <View style={styles.monthTitleWrap}>
                <Text style={styles.monthTitle}>
                  {getMonthName(viewMonth)} {viewYear}
                </Text>
                {monthHolidayCount > 0 ? (
                  <Text style={styles.monthMeta}>
                    {monthHolidayCount} holiday{monthHolidayCount === 1 ? '' : 's'}
                  </Text>
                ) : null}
              </View>

              <Pressable
                onPress={handleNextMonth}
                accessibilityRole="button"
                accessibilityLabel="next month"
                style={styles.monthArrowButton}
              >
                <ChevronRight size={20} color={colors.primaryDeep} strokeWidth={1.5} />
              </Pressable>
            </View>

            {/* Weekday Labels Row */}
            <View style={styles.weekdayRow}>
              {WEEKDAY_LETTERS.map((letter, idx) => (
                <View key={`${letter}-${idx}`} style={styles.weekdayCell}>
                  <Text style={styles.weekdayLabel}>{letter}</Text>
                </View>
              ))}
            </View>

            {/* Calendar Grid */}
            <Animated.View
              key={`${viewYear}-${viewMonth}`}
              entering={FadeIn.duration(220)}
              style={styles.gridContainer}
            >
              {grid.map((week, weekIdx) => (
                <View key={`week-${weekIdx}`} style={styles.weekRow}>
                  {week.map((date, dayIdx) => {
                    if (!date) {
                      return <View key={`empty-${weekIdx}-${dayIdx}`} style={styles.dayCellSpacer} />;
                    }

                    const dateStr = toDateString(date);
                    const weekday = date.getDay();
                    const isTodayCell = dateStr === todayStr;
                    const isPastCell = dateStr < todayStr;
                    const isSelected = isDaySheetOpen && selectedDate === dateStr;
                    const holiday = holidayByDate.get(dateStr);
                    const dayRecords = recordsByDate.get(dateStr) ?? [];
                    const scheduled = slotsByWeekday.get(weekday) ?? [];

                    // Collect unique subject dot colors for classes on this day
                    const dotColors: string[] = [];
                    const seenSubjectIds = new Set<number>();

                    for (const { subject } of scheduled) {
                      if (subject.startDate && dateStr < subject.startDate) {
                        const hasRecord = dayRecords.some((r) => r.subjectId === subject.id);
                        if (!hasRecord) continue;
                      }
                      if (!seenSubjectIds.has(subject.id)) {
                        seenSubjectIds.add(subject.id);
                        dotColors.push(subject.color || colors.primary);
                      }
                    }

                    for (const record of dayRecords) {
                      if (seenSubjectIds.has(record.subjectId)) continue;
                      const subject = subjectById.get(record.subjectId);
                      if (subject) {
                        seenSubjectIds.add(subject.id);
                        dotColors.push(subject.color || colors.primary);
                      }
                    }

                    const hasPresent = dayRecords.some((r) => r.status === 'present');
                    const hasAbsent = dayRecords.some((r) => r.status === 'absent');
                    const hasNoClass = dayRecords.some((r) => r.status === 'no_class');
                    const showAttendanceStatusDot = isPastCell && dayRecords.length > 0;

                    return (
                      <Pressable
                        key={dateStr}
                        onPress={() => handleOpenDay(date)}
                        accessibilityRole="button"
                        accessibilityLabel={`${formatReadableDate(dateStr)}${
                          holiday ? `, holiday ${holiday.reason}` : ''
                        }`}
                        style={[
                          styles.dayCell,
                          holiday ? styles.dayCellHoliday : null,
                          isTodayCell ? styles.dayCellToday : null,
                          isSelected ? styles.dayCellSelected : null,
                        ]}
                      >
                        {/* Past attendance indicator dot in top-right */}
                        {showAttendanceStatusDot ? (
                          <View style={styles.attendanceCornerWrap}>
                            {hasPresent ? (
                              <View
                                style={[
                                  styles.attendanceStatusDot,
                                  { backgroundColor: colors.present },
                                ]}
                              />
                            ) : null}
                            {hasAbsent ? (
                              <View
                                style={[
                                  styles.attendanceStatusDot,
                                  { backgroundColor: colors.absent },
                                ]}
                              />
                            ) : null}
                            {!hasPresent && !hasAbsent && hasNoClass ? (
                              <View
                                style={[
                                  styles.attendanceStatusDot,
                                  { backgroundColor: colors.noClass },
                                ]}
                              />
                            ) : null}
                          </View>
                        ) : null}

                        <Text
                          style={[
                            styles.dayNumber,
                            isTodayCell && styles.dayNumberToday,
                            holiday ? styles.dayNumberHoliday : null,
                          ]}
                        >
                          {date.getDate()}
                        </Text>

                        <View style={styles.subjectDotsRow}>
                          {dotColors.slice(0, 4).map((dotColor, i) => (
                            <View
                              key={`${dateStr}-dot-${i}`}
                              style={[
                                styles.subjectDot,
                                { backgroundColor: dotColor },
                              ]}
                            />
                          ))}
                        </View>
                      </Pressable>
                    );
                  })}
                </View>
              ))}
            </Animated.View>

            {/* Gentle Legend */}
            <View style={styles.legendRow}>
              <View style={styles.legendItem}>
                <View style={[styles.legendDot, { backgroundColor: colors.present }]} />
                <Text style={styles.legendText}>present</Text>
              </View>
              <View style={styles.legendItem}>
                <View style={[styles.legendDot, { backgroundColor: colors.absent }]} />
                <Text style={styles.legendText}>absent</Text>
              </View>
              <View style={styles.legendItem}>
                <View
                  style={[
                    styles.legendDot,
                    { backgroundColor: colors.warning },
                  ]}
                />
                <Text style={styles.legendText}>holiday</Text>
              </View>
              <View style={styles.legendItem}>
                <View
                  style={[
                    styles.legendDot,
                    {
                      backgroundColor: colors.primarySoft,
                      borderWidth: 1,
                      borderColor: colors.primary,
                    },
                  ]}
                />
                <Text style={styles.legendText}>today</Text>
              </View>
            </View>
          </Card>

          {/* Upcoming / Marked Holidays Summary */}
          <Animated.View
            entering={FadeInDown.delay(60).duration(ANIM_DURATION_MS).easing(Easing.out(Easing.cubic))}
            style={styles.holidaysSection}
          >
            <View style={styles.sectionHeaderRow}>
              <Text style={styles.sectionTitle}>holidays</Text>
              <Text style={styles.sectionCaption}>
                {holidays.length === 0
                  ? 'none marked yet'
                  : `${holidays.length} saved`}
              </Text>
            </View>

            {holidays.length === 0 ? (
              <Card style={styles.emptyHolidayCard}>
                <View style={styles.emptyHolidayRow}>
                  <View style={styles.emptyHolidayIcon}>
                    <Sun size={18} color={colors.primaryDeep} strokeWidth={1.5} />
                  </View>
                  <View style={styles.emptyHolidayText}>
                    <Text style={styles.emptyHolidayTitle}>
                      no holidays on your planner yet
                    </Text>
                    <Text style={styles.emptyHolidaySubtitle}>
                      use mark holiday above to block off breaks or campus off-days
                    </Text>
                  </View>
                </View>
              </Card>
            ) : (
              <View style={styles.holidayList}>
                {holidays.slice(0, 5).map((item) => (
                  <Card key={item.id} style={styles.holidayListItem}>
                    <View style={styles.holidayItemLeft}>
                      <View style={styles.holidayBadge}>
                        <Sun size={14} color={colors.text} strokeWidth={1.5} />
                      </View>
                      <View style={styles.holidayItemText}>
                        <Text style={styles.holidayItemDate}>
                          {formatReadableDate(item.date)}
                        </Text>
                        <Text style={styles.holidayItemReason} numberOfLines={1}>
                          {item.reason || 'holiday'}
                        </Text>
                      </View>
                    </View>

                    <Pressable
                      onPress={() => handleRemoveHoliday(item.id)}
                      accessibilityRole="button"
                      accessibilityLabel={`remove holiday on ${item.date}`}
                      style={styles.removeHolidayIconBtn}
                    >
                      <Trash2 size={16} color={colors.textMuted} strokeWidth={1.5} />
                    </Pressable>
                  </Card>
                ))}
              </View>
            )}
          </Animated.View>
        </ScrollView>

        {/* Day Detail Bottom Sheet Modal */}
        <BottomSheetModal
          visible={isDaySheetOpen && selectedDate !== null}
          title={selectedDate ? formatReadableDate(selectedDate) : ''}
          subtitle={selectedDateSubtitle}
          onClose={handleCloseDaySheet}
        >
          {/* Holiday Banner */}
          {selectedHoliday ? (
            <Animated.View
              entering={FadeInDown.duration(220)}
              style={styles.holidayBanner}
            >
              <View style={styles.holidayBannerInfo}>
                <View style={styles.holidayBannerHeader}>
                  <Sun size={16} color={colors.text} strokeWidth={1.5} />
                  <Text style={styles.holidayBannerTitle}>holiday</Text>
                </View>
                <Text style={styles.holidayBannerReason}>
                  {selectedHoliday.reason || 'marked as a holiday'}
                </Text>
              </View>

              <Pressable
                onPress={() => handleRemoveHoliday(selectedHoliday.id)}
                accessibilityRole="button"
                accessibilityLabel="remove holiday"
                style={styles.removeHolidayPill}
              >
                <Trash2 size={14} color={colors.text} strokeWidth={1.5} />
                <Text style={styles.removeHolidayText}>remove</Text>
              </Pressable>
            </Animated.View>
          ) : null}

          {/* Classes For This Day */}
          <View style={styles.dayClassesHeader}>
            <Text style={styles.daySectionHeading}>classes</Text>
            <Text style={styles.daySectionCount}>
              {selectedDayItems.length === 0
                ? 'none scheduled'
                : `${selectedDayItems.length} ${
                    selectedDayItems.length === 1 ? 'class' : 'classes'
                  }`}
            </Text>
          </View>

          {selectedDayItems.length === 0 ? (
            <View style={styles.noClassesBox}>
              <BookOpen size={20} color={colors.textMuted} strokeWidth={1.5} />
              <Text style={styles.noClassesText}>
                no routine classes scheduled for this day
              </Text>
            </View>
          ) : (
            <View style={styles.dayClassesList}>
              {selectedDayItems.map((item) => {
                const currentStatus = item.record?.status ?? null;
                const statusLabel =
                  currentStatus === 'present'
                    ? 'present'
                    : currentStatus === 'absent'
                      ? 'absent'
                      : currentStatus === 'no_class'
                        ? 'no class'
                        : 'unmarked';

                const statusTint =
                  currentStatus === 'present'
                    ? withAlpha(colors.present, 0.25)
                    : currentStatus === 'absent'
                      ? withAlpha(colors.absent, 0.22)
                      : currentStatus === 'no_class'
                        ? withAlpha(colors.noClass, 0.25)
                        : colors.surfaceTint;

                return (
                  <View key={item.key} style={styles.dayClassCard}>
                    <View style={styles.dayClassTop}>
                      <View
                        style={[
                          styles.dayClassColorStrip,
                          { backgroundColor: item.subject.color || colors.primary },
                        ]}
                      />
                      <View style={styles.dayClassInfo}>
                        <Text style={styles.dayClassSubject} numberOfLines={2}>
                          {item.subject.name}
                        </Text>
                        <View style={styles.dayClassTimeRow}>
                          <Clock size={12} color={colors.textMuted} strokeWidth={1.5} />
                          <Text style={styles.dayClassTime}>{item.timeLabel}</Text>
                        </View>
                      </View>

                      <View
                        style={[
                          styles.currentStatusBadge,
                          { backgroundColor: statusTint },
                        ]}
                      >
                        <Text style={styles.currentStatusText}>{statusLabel}</Text>
                      </View>
                    </View>

                    {/* Status Controls */}
                    <View style={styles.statusButtonRow}>
                      {STATUS_OPTIONS.map((opt) => {
                        const isSelected = currentStatus === opt.status;
                        const IconComp =
                          opt.status === 'present'
                            ? Check
                            : opt.status === 'absent'
                              ? X
                              : Minus;
                        return (
                          <Pressable
                            key={opt.status}
                            onPress={() =>
                              handleMarkStatus(
                                item.subject.id,
                                item.slot ? item.slot.id : null,
                                opt.status,
                                item.isExtra,
                                item.record?.id
                              )
                            }
                            accessibilityRole="button"
                            accessibilityState={{ selected: isSelected }}
                            accessibilityLabel={`mark ${item.subject.name} as ${opt.label}`}
                            style={[
                              styles.statusActionBtn,
                              isSelected && {
                                backgroundColor: withAlpha(opt.accent, 0.28),
                                borderColor: opt.accent,
                              },
                            ]}
                          >
                            <IconComp
                              size={14}
                              color={colors.text}
                              strokeWidth={1.5}
                            />
                            <Text
                              style={[
                                styles.statusActionLabel,
                                isSelected && styles.statusActionLabelActive,
                              ]}
                            >
                              {opt.label}
                            </Text>
                          </Pressable>
                        );
                      })}
                    </View>
                    {item.isExtra && item.record ? (
                      <View style={styles.extraFooterRow}>
                        <Text style={styles.extraClassMetaNote}>
                          extra class for this date
                        </Text>
                        <Pressable
                          onPress={() => {
                            deleteRecord(item.record!.id);
                            bumpMutation();
                          }}
                          accessibilityRole="button"
                          style={styles.extraDeleteLink}
                        >
                          <Trash2 size={13} color={colors.textMuted} strokeWidth={1.5} />
                          <Text style={styles.extraClassMetaNote}>remove</Text>
                        </Pressable>
                      </View>
                    ) : null}
                  </View>
                );
              })}
            </View>
          )}

          {/* Quick Day Actions (Mark whole day as no class or holiday) */}
          {!selectedHoliday ? (
            <View style={styles.dayQuickRow}>
              {selectedDayItems.length > 0 ? (
                <View style={styles.dayQuickCol}>
                  <SecondaryButton
                    title="day: no class"
                    icon={Minus}
                    onPress={handleMarkWholeDayNoClass}
                  />
                </View>
              ) : null}
              <View style={styles.dayQuickCol}>
                <SecondaryButton
                  title="day: holiday"
                  icon={CalendarOff}
                  onPress={handleMarkSelectedDayAsHoliday}
                />
              </View>
            </View>
          ) : null}

          {/* Extra Class Section */}
          <View style={styles.extraClassSection}>
            {!showExtraForm ? (
              <SecondaryButton
                title="add extra class"
                icon={Plus}
                onPress={() => {
                  setExtraSubjectId(activeSubjects[0]?.id ?? null);
                  setShowExtraForm(true);
                }}
              />
            ) : (
              <Animated.View
                entering={FadeInDown.duration(220)}
                style={styles.extraFormCard}
              >
                <View style={styles.extraFormHeader}>
                  <View style={styles.extraFormTitleRow}>
                    <Sparkles size={16} color={colors.primaryDeep} strokeWidth={1.5} />
                    <Text style={styles.extraFormTitle}>add extra class</Text>
                  </View>
                  <Pressable
                    onPress={() => {
                      setShowExtraForm(false);
                      setExtraError('');
                    }}
                    accessibilityRole="button"
                    accessibilityLabel="cancel extra class"
                    style={styles.extraCancelLink}
                  >
                    <Text style={styles.extraCancelText}>cancel</Text>
                  </Pressable>
                </View>

                {activeSubjects.length === 0 ? (
                  <Text style={styles.extraEmptySubjects}>
                    add a subject first before logging an extra class
                  </Text>
                ) : (
                  <>
                    <Text style={styles.extraFieldLabel}>choose subject</Text>
                    <ScrollView
                      horizontal
                      showsHorizontalScrollIndicator={false}
                      contentContainerStyle={styles.subjectChipList}
                    >
                      {activeSubjects.map((sub) => {
                        const selected = extraSubjectId === sub.id;
                        return (
                          <Pressable
                            key={sub.id}
                            onPress={() => {
                              setExtraSubjectId(sub.id);
                              setExtraError('');
                            }}
                            accessibilityRole="button"
                            accessibilityState={{ selected }}
                            style={[
                              styles.subjectChip,
                              selected && {
                                backgroundColor: sub.colorTint || colors.primarySoft,
                                borderColor: sub.color || colors.primaryDeep,
                              },
                            ]}
                          >
                            <View
                              style={[
                                styles.subjectChipDot,
                                { backgroundColor: sub.color || colors.primary },
                              ]}
                            />
                            <Text
                              style={[
                                styles.subjectChipText,
                                selected && styles.subjectChipTextSelected,
                              ]}
                            >
                              {sub.name}
                            </Text>
                          </Pressable>
                        );
                      })}
                    </ScrollView>

                    <View style={styles.timeInputRow}>
                      <View style={styles.timeInputCol}>
                        <Text style={styles.extraFieldLabel}>start (24h)</Text>
                        <TextInput
                          value={extraStartTime}
                          onChangeText={(text) => {
                            setExtraStartTime(text);
                            setExtraError('');
                          }}
                          placeholder="10:00"
                          placeholderTextColor={colors.textMuted}
                          keyboardType="numbers-and-punctuation"
                          maxLength={5}
                          style={styles.timeInput}
                          accessibilityLabel="extra class start time"
                        />
                      </View>

                      <View style={styles.timeInputCol}>
                        <Text style={styles.extraFieldLabel}>end (24h)</Text>
                        <TextInput
                          value={extraEndTime}
                          onChangeText={(text) => {
                            setExtraEndTime(text);
                            setExtraError('');
                          }}
                          placeholder="11:00"
                          placeholderTextColor={colors.textMuted}
                          keyboardType="numbers-and-punctuation"
                          maxLength={5}
                          style={styles.timeInput}
                          accessibilityLabel="extra class end time"
                        />
                      </View>
                    </View>

                    {extraError ? (
                      <Text style={styles.errorLabel}>{extraError}</Text>
                    ) : null}

                    <PrimaryButton
                      title="save extra class"
                      icon={Check}
                      onPress={handleSaveExtraClass}
                    />
                  </>
                )}
              </Animated.View>
            )}
          </View>
        </BottomSheetModal>

        {/* Mark Holiday Range Bottom Sheet Modal */}
        <BottomSheetModal
          visible={isHolidaySheetOpen}
          title="mark holiday"
          subtitle="select a start and end date on the mini planner"
          onClose={() => setIsHolidaySheetOpen(false)}
        >
          {/* Selected Range Summary */}
          <View style={styles.rangeSummaryRow}>
            <Pressable
              onPress={() => setPickingEnd(false)}
              accessibilityRole="button"
              accessibilityLabel="pick start date"
              style={[
                styles.rangePill,
                !pickingEnd && styles.rangePillActive,
              ]}
            >
              <Text style={styles.rangePillLabel}>start date</Text>
              <Text style={styles.rangePillValue}>
                {formatCompactDate(rangeStart)}
              </Text>
            </Pressable>

            <Pressable
              onPress={() => setPickingEnd(true)}
              accessibilityRole="button"
              accessibilityLabel="pick end date"
              style={[
                styles.rangePill,
                pickingEnd && styles.rangePillActive,
              ]}
            >
              <Text style={styles.rangePillLabel}>end date</Text>
              <Text style={styles.rangePillValue}>
                {formatCompactDate(rangeEnd)}
              </Text>
            </Pressable>
          </View>

          <Text style={styles.rangeCountHint}>
            {holidayRangeDates.length} day
            {holidayRangeDates.length === 1 ? '' : 's'} selected ·{' '}
            {pickingEnd ? 'tap end date below' : 'tap start date below'}
          </Text>

          {/* Compact Range Picker Calendar */}
          <View style={styles.miniCalendarBox}>
            <View style={styles.miniMonthHeader}>
              <Pressable
                onPress={handleHolidayPrevMonth}
                accessibilityRole="button"
                accessibilityLabel="previous month in holiday picker"
                style={styles.monthArrowButton}
              >
                <ChevronLeft size={18} color={colors.primaryDeep} strokeWidth={1.5} />
              </Pressable>
              <Text style={styles.miniMonthTitle}>
                {getMonthName(holidayViewMonth)} {holidayViewYear}
              </Text>
              <Pressable
                onPress={handleHolidayNextMonth}
                accessibilityRole="button"
                accessibilityLabel="next month in holiday picker"
                style={styles.monthArrowButton}
              >
                <ChevronRight size={18} color={colors.primaryDeep} strokeWidth={1.5} />
              </Pressable>
            </View>

            <View style={styles.weekdayRow}>
              {WEEKDAY_LETTERS.map((letter, idx) => (
                <View key={`mini-${letter}-${idx}`} style={styles.weekdayCell}>
                  <Text style={styles.weekdayLabel}>{letter}</Text>
                </View>
              ))}
            </View>

            {holidayGrid.map((week, wIdx) => (
              <View key={`mini-week-${wIdx}`} style={styles.miniWeekRow}>
                {week.map((date, dIdx) => {
                  if (!date) {
                    return (
                      <View
                        key={`mini-empty-${wIdx}-${dIdx}`}
                        style={styles.miniDaySpacer}
                      />
                    );
                  }
                  const dateStr = toDateString(date);
                  const minRange = rangeStart <= rangeEnd ? rangeStart : rangeEnd;
                  const maxRange = rangeStart <= rangeEnd ? rangeEnd : rangeStart;
                  const isEdge = dateStr === minRange || dateStr === maxRange;
                  const inRange = dateStr >= minRange && dateStr <= maxRange;

                  return (
                    <Pressable
                      key={`mini-${dateStr}`}
                      onPress={() => handleHolidayDateTap(dateStr)}
                      accessibilityRole="button"
                      accessibilityLabel={`select ${formatReadableDate(dateStr)}`}
                      style={[
                        styles.miniDayCell,
                        inRange && styles.miniDayInRange,
                        isEdge && styles.miniDayEdge,
                      ]}
                    >
                      <Text
                        style={[
                          styles.miniDayText,
                          isEdge && styles.miniDayTextEdge,
                        ]}
                      >
                        {date.getDate()}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            ))}
          </View>

          <Input
            label="reason (optional, e.g. winter break)"
            value={holidayReason}
            onChangeText={setHolidayReason}
            icon={Sun}
            style={styles.holidayReasonInput}
          />

          <PrimaryButton
            title={`mark ${holidayRangeDates.length} day${
              holidayRangeDates.length === 1 ? '' : 's'
            } as holiday`}
            icon={CalendarOff}
            onPress={handleSaveHolidayRange}
          />
        </BottomSheetModal>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: colors.background,
  },
  root: {
    flex: 1,
    backgroundColor: colors.background,
  },
  topBlob: {
    top: -40,
    right: -60,
  },
  bottomBlob: {
    bottom: 80,
    left: -70,
  },
  scrollContent: {
    paddingHorizontal: spacing[5],
    paddingTop: spacing[4],
    gap: spacing[5],
  },
  headerSection: {
    gap: spacing[3],
  },
  headerTopRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
  },
  headerTitleBlock: {
    flex: 1,
    gap: spacing[1],
  },
  screenTitle: {
    fontFamily: fontFamily.heading,
    fontSize: fontSize.screenTitle,
    color: colors.text,
    textAlign: 'left',
  },
  screenSubtitle: {
    fontFamily: fontFamily.body,
    fontSize: fontSize.body,
    color: colors.textMuted,
    textAlign: 'left',
  },
  headerActionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing[3],
  },
  markHolidayButton: {
    alignSelf: 'flex-start',
  },
  todayJumpButton: {
    minHeight: 44,
    minWidth: 44,
    paddingHorizontal: spacing[4],
    borderRadius: radii.chip,
    backgroundColor: colors.primarySoft,
    borderWidth: 1,
    borderColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  todayJumpText: {
    fontFamily: fontFamily.bodySemiBold,
    fontSize: fontSize.caption,
    color: colors.primaryDeep,
  },
  calendarCard: {
    padding: spacing[4],
    gap: spacing[3],
  },
  monthHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  monthArrowButton: {
    minWidth: 44,
    minHeight: 44,
    borderRadius: radii.button,
    backgroundColor: colors.surfaceTint,
    alignItems: 'center',
    justifyContent: 'center',
  },
  monthTitleWrap: {
    alignItems: 'center',
    gap: spacing[0.5],
  },
  monthTitle: {
    fontFamily: fontFamily.heading,
    fontSize: fontSize.sectionTitle,
    color: colors.text,
  },
  monthMeta: {
    fontFamily: fontFamily.body,
    fontSize: fontSize.caption,
    color: colors.textMuted,
  },
  weekdayRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: spacing[1],
  },
  weekdayCell: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  weekdayLabel: {
    fontFamily: fontFamily.bodySemiBold,
    fontSize: fontSize.caption,
    color: colors.textMuted,
  },
  gridContainer: {
    gap: spacing[1] + spacing[0.5],
  },
  weekRow: {
    flexDirection: 'row',
    alignItems: 'stretch',
    gap: spacing[1],
  },
  dayCellSpacer: {
    flex: 1,
    minHeight: 52,
  },
  dayCell: {
    flex: 1,
    minHeight: 52,
    borderRadius: radii.button,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: spacing[1],
    paddingHorizontal: spacing[0.5],
    borderWidth: 1,
    borderColor: 'transparent',
    position: 'relative',
  },
  dayCellHoliday: {
    backgroundColor: withAlpha(colors.warning, 0.28),
    borderColor: colors.warning,
  },
  dayCellToday: {
    backgroundColor: colors.primarySoft,
    borderWidth: 1.5,
    borderColor: colors.primary,
  },
  dayCellSelected: {
    borderWidth: 1.5,
    borderColor: colors.primaryDeep,
  },
  attendanceCornerWrap: {
    position: 'absolute',
    top: 5,
    right: 5,
    flexDirection: 'row',
    gap: 2,
  },
  attendanceStatusDot: {
    width: 5,
    height: 5,
    borderRadius: radii.chip,
  },
  dayNumber: {
    fontFamily: fontFamily.bodySemiBold,
    fontSize: fontSize.body,
    color: colors.text,
    includeFontPadding: false,
  },
  dayNumberToday: {
    fontFamily: fontFamily.bodyBold,
    color: colors.primaryDeep,
  },
  dayNumberHoliday: {
    color: colors.text,
  },
  subjectDotsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
    minHeight: 8,
    marginTop: spacing[1],
  },
  subjectDot: {
    width: 5,
    height: 5,
    borderRadius: radii.chip,
  },
  legendRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: spacing[4],
    paddingTop: spacing[2],
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  legendItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing[1] + spacing[0.5],
  },
  legendDot: {
    width: 8,
    height: 8,
    borderRadius: radii.chip,
  },
  legendText: {
    fontFamily: fontFamily.body,
    fontSize: fontSize.caption,
    color: colors.textMuted,
  },
  holidaysSection: {
    gap: spacing[3],
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
  },
  sectionTitle: {
    fontFamily: fontFamily.heading,
    fontSize: fontSize.sectionTitle,
    color: colors.text,
  },
  sectionCaption: {
    fontFamily: fontFamily.body,
    fontSize: fontSize.caption,
    color: colors.textMuted,
  },
  emptyHolidayCard: {
    padding: spacing[4],
  },
  emptyHolidayRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing[3],
  },
  emptyHolidayIcon: {
    width: 40,
    height: 40,
    borderRadius: radii.button,
    backgroundColor: colors.surfaceTint,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyHolidayText: {
    flex: 1,
    gap: spacing[0.5],
  },
  emptyHolidayTitle: {
    fontFamily: fontFamily.bodySemiBold,
    fontSize: fontSize.body,
    color: colors.text,
  },
  emptyHolidaySubtitle: {
    fontFamily: fontFamily.body,
    fontSize: fontSize.caption,
    color: colors.textMuted,
  },
  holidayList: {
    gap: spacing[2],
  },
  holidayListItem: {
    padding: spacing[4],
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing[3],
  },
  holidayItemLeft: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing[3],
  },
  holidayBadge: {
    width: 36,
    height: 36,
    borderRadius: radii.button,
    backgroundColor: withAlpha(colors.warning, 0.35),
    alignItems: 'center',
    justifyContent: 'center',
  },
  holidayItemText: {
    flex: 1,
    gap: spacing[0.5],
  },
  holidayItemDate: {
    fontFamily: fontFamily.bodySemiBold,
    fontSize: fontSize.body,
    color: colors.text,
  },
  holidayItemReason: {
    fontFamily: fontFamily.body,
    fontSize: fontSize.caption,
    color: colors.textMuted,
  },
  removeHolidayIconBtn: {
    minWidth: 44,
    minHeight: 44,
    borderRadius: radii.button,
    backgroundColor: colors.surfaceTint,
    alignItems: 'center',
    justifyContent: 'center',
  },

  // Modal & Bottom Sheet
  modalRoot: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  modalBackdrop: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: withAlpha(colors.text, 0.32),
  },
  sheetContainer: {
    backgroundColor: colors.surface,
    borderTopLeftRadius: radii.card,
    borderTopRightRadius: radii.card,
    borderWidth: 1,
    borderBottomWidth: 0,
    borderColor: colors.border,
    paddingHorizontal: spacing[5],
    paddingTop: spacing[3],
    maxHeight: '88%',
    ...shadow.card,
  },
  sheetHandle: {
    width: 38,
    height: 4,
    borderRadius: radii.chip,
    backgroundColor: colors.border,
    alignSelf: 'center',
    marginBottom: spacing[3],
  },
  sheetHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: spacing[3],
    marginBottom: spacing[4],
  },
  sheetHeaderText: {
    flex: 1,
    gap: spacing[1],
  },
  sheetTitle: {
    fontFamily: fontFamily.heading,
    fontSize: fontSize.sectionTitle,
    color: colors.text,
    textAlign: 'left',
  },
  sheetSubtitle: {
    fontFamily: fontFamily.body,
    fontSize: fontSize.caption,
    color: colors.textMuted,
    textAlign: 'left',
  },
  closeButton: {
    minWidth: 44,
    minHeight: 44,
    borderRadius: radii.button,
    backgroundColor: colors.surfaceTint,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sheetScrollContent: {
    gap: spacing[4],
    paddingBottom: spacing[3],
  },

  // Day Sheet Contents
  holidayBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing[3],
    padding: spacing[4],
    borderRadius: radii.button,
    backgroundColor: withAlpha(colors.warning, 0.26),
    borderWidth: 1,
    borderColor: colors.warning,
  },
  holidayBannerInfo: {
    flex: 1,
    gap: spacing[1],
  },
  holidayBannerHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing[1] + spacing[0.5],
  },
  holidayBannerTitle: {
    fontFamily: fontFamily.bodyBold,
    fontSize: fontSize.body,
    color: colors.text,
  },
  holidayBannerReason: {
    fontFamily: fontFamily.body,
    fontSize: fontSize.caption,
    color: colors.text,
  },
  removeHolidayPill: {
    minHeight: 44,
    paddingHorizontal: spacing[3],
    borderRadius: radii.chip,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.warning,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing[1],
  },
  removeHolidayText: {
    fontFamily: fontFamily.bodySemiBold,
    fontSize: fontSize.caption,
    color: colors.text,
  },
  dayClassesHeader: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
  },
  daySectionHeading: {
    fontFamily: fontFamily.heading,
    fontSize: fontSize.sectionTitle,
    color: colors.text,
  },
  daySectionCount: {
    fontFamily: fontFamily.body,
    fontSize: fontSize.caption,
    color: colors.textMuted,
  },
  noClassesBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing[3],
    padding: spacing[4],
    borderRadius: radii.button,
    backgroundColor: colors.surfaceTint,
    borderWidth: 1,
    borderColor: colors.border,
  },
  noClassesText: {
    flex: 1,
    fontFamily: fontFamily.body,
    fontSize: fontSize.body,
    color: colors.textMuted,
  },
  dayClassesList: {
    gap: spacing[3],
  },
  dayClassCard: {
    padding: spacing[4],
    borderRadius: radii.card,
    backgroundColor: colors.background,
    borderWidth: 1,
    borderColor: colors.border,
    gap: spacing[3],
  },
  dayClassTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing[3],
  },
  dayClassColorStrip: {
    width: 4,
    minHeight: 38,
    alignSelf: 'stretch',
    borderRadius: radii.chip,
  },
  dayClassInfo: {
    flex: 1,
    gap: spacing[1],
  },
  dayClassSubject: {
    fontFamily: fontFamily.bodyBold,
    fontSize: fontSize.body,
    color: colors.text,
  },
  dayClassTimeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing[1],
  },
  dayClassTime: {
    fontFamily: fontFamily.body,
    fontSize: fontSize.caption,
    color: colors.textMuted,
  },
  currentStatusBadge: {
    paddingHorizontal: spacing[3],
    paddingVertical: spacing[1],
    borderRadius: radii.chip,
  },
  currentStatusText: {
    fontFamily: fontFamily.bodySemiBold,
    fontSize: fontSize.caption,
    color: colors.text,
  },
  statusButtonRow: {
    flexDirection: 'row',
    gap: spacing[2],
  },
  statusActionBtn: {
    flex: 1,
    minHeight: 44,
    borderRadius: radii.button,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing[1],
    paddingHorizontal: spacing[2],
  },
  statusActionLabel: {
    fontFamily: fontFamily.bodySemiBold,
    fontSize: fontSize.caption,
    color: colors.textMuted,
  },
  statusActionLabelActive: {
    fontFamily: fontFamily.bodyBold,
    color: colors.text,
  },
  extraClassMetaNote: {
    fontFamily: fontFamily.body,
    fontSize: fontSize.caption,
    color: colors.textMuted,
  },
  extraFooterRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  extraDeleteLink: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing[1],
    minHeight: 36,
    paddingHorizontal: spacing[2],
  },
  dayQuickRow: {
    flexDirection: 'row',
    gap: spacing[2],
  },
  dayQuickCol: {
    flex: 1,
  },
  extraClassSection: {
    marginTop: spacing[1],
  },
  extraFormCard: {
    padding: spacing[4],
    borderRadius: radii.card,
    backgroundColor: colors.surfaceTint,
    borderWidth: 1,
    borderColor: colors.border,
    gap: spacing[3],
  },
  extraFormHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  extraFormTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing[2],
  },
  extraFormTitle: {
    fontFamily: fontFamily.bodyBold,
    fontSize: fontSize.body,
    color: colors.text,
  },
  extraCancelLink: {
    minHeight: 44,
    minWidth: 44,
    justifyContent: 'center',
    alignItems: 'flex-end',
  },
  extraCancelText: {
    fontFamily: fontFamily.bodySemiBold,
    fontSize: fontSize.caption,
    color: colors.primaryDeep,
  },
  extraEmptySubjects: {
    fontFamily: fontFamily.body,
    fontSize: fontSize.body,
    color: colors.textMuted,
  },
  extraFieldLabel: {
    fontFamily: fontFamily.bodySemiBold,
    fontSize: fontSize.caption,
    color: colors.textMuted,
  },
  subjectChipList: {
    gap: spacing[2],
    paddingVertical: spacing[1],
  },
  subjectChip: {
    minHeight: 44,
    paddingHorizontal: spacing[3],
    borderRadius: radii.chip,
    backgroundColor: colors.surface,
    borderWidth: 1.5,
    borderColor: colors.border,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing[2],
  },
  subjectChipDot: {
    width: 8,
    height: 8,
    borderRadius: radii.chip,
  },
  subjectChipText: {
    fontFamily: fontFamily.bodySemiBold,
    fontSize: fontSize.caption,
    color: colors.textMuted,
  },
  subjectChipTextSelected: {
    color: colors.text,
  },
  timeInputRow: {
    flexDirection: 'row',
    gap: spacing[3],
  },
  timeInputCol: {
    flex: 1,
    gap: spacing[1],
  },
  timeInput: {
    minHeight: 48,
    backgroundColor: colors.surface,
    borderRadius: radii.input,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: spacing[4],
    fontFamily: fontFamily.body,
    fontSize: fontSize.body,
    color: colors.text,
  },
  errorLabel: {
    fontFamily: fontFamily.body,
    fontSize: fontSize.caption,
    color: colors.absent,
  },

  // Holiday Range Picker Sheet
  rangeSummaryRow: {
    flexDirection: 'row',
    gap: spacing[3],
  },
  rangePill: {
    flex: 1,
    minHeight: 56,
    paddingHorizontal: spacing[4],
    paddingVertical: spacing[2],
    borderRadius: radii.button,
    backgroundColor: colors.surfaceTint,
    borderWidth: 1.5,
    borderColor: colors.border,
    justifyContent: 'center',
    gap: spacing[0.5],
  },
  rangePillActive: {
    borderColor: colors.primaryDeep,
    backgroundColor: colors.primarySoft,
  },
  rangePillLabel: {
    fontFamily: fontFamily.body,
    fontSize: fontSize.caption,
    color: colors.textMuted,
  },
  rangePillValue: {
    fontFamily: fontFamily.bodyBold,
    fontSize: fontSize.body,
    color: colors.text,
  },
  rangeCountHint: {
    fontFamily: fontFamily.body,
    fontSize: fontSize.caption,
    color: colors.textMuted,
  },
  miniCalendarBox: {
    padding: spacing[3],
    borderRadius: radii.card,
    backgroundColor: colors.background,
    borderWidth: 1,
    borderColor: colors.border,
    gap: spacing[2],
  },
  miniMonthHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  miniMonthTitle: {
    fontFamily: fontFamily.heading,
    fontSize: fontSize.body + 2,
    color: colors.text,
  },
  miniWeekRow: {
    flexDirection: 'row',
    gap: spacing[1],
  },
  miniDaySpacer: {
    flex: 1,
    minHeight: 44,
  },
  miniDayCell: {
    flex: 1,
    minHeight: 44,
    borderRadius: radii.button,
    alignItems: 'center',
    justifyContent: 'center',
  },
  miniDayInRange: {
    backgroundColor: withAlpha(colors.warning, 0.25),
  },
  miniDayEdge: {
    backgroundColor: colors.warning,
  },
  miniDayText: {
    fontFamily: fontFamily.bodySemiBold,
    fontSize: fontSize.body,
    color: colors.text,
  },
  miniDayTextEdge: {
    fontFamily: fontFamily.bodyBold,
    color: colors.text,
  },
  holidayReasonInput: {
    marginTop: spacing[1],
  },
});
