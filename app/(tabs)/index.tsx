import React, { useCallback, useMemo, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Animated, { Easing, FadeInDown } from 'react-native-reanimated';
import { useRouter } from 'expo-router';
import { Clock, MapPin, User } from 'lucide-react-native';
import { colors, fontFamily, fontSize, radii, spacing, withAlpha } from '../../src/theme';
import { useAuthStore } from '../../src/store/authStore';
import { useSubjectsStore } from '../../src/store/subjectsStore';
import { useCloudRefresh } from '../../src/hooks/useCloudRefresh';
import { refreshCloudIfOnline, useSyncStore } from '../../src/services/cloudSync';
import type {
  AttendanceRecord,
  AttendanceStatus,
  ClassSlot,
  Subject,
  SubjectWithStats,
} from '../../src/types';
import {
  calcPercentage,
  classesCanSkip,
  formatTime,
  getGreeting,
  getMonthName,
  getWeekdayName,
  toDateString,
} from '../../src/utils';
import { ProgressRing } from '../../src/components/charts/ProgressRing';
import { StatusChip } from '../../src/components/ui/Chip';
import { Card } from '../../src/components/ui/Card';
import { Snackbar } from '../../src/components/ui/Snackbar';
import { EmptyState } from '../../src/components/decorative/EmptyState';
import { DecorativeBlob } from '../../src/components/decorative/Blob';

interface TodayClassEntry {
  slot: ClassSlot;
  subject: Subject;
  record: AttendanceRecord | null;
  isExtra?: boolean;
}

const ATTENDANCE_ACTIONS: AttendanceStatus[] = ['present', 'absent', 'no_class'];
const FADE_DURATION_MS = 240;

function getDotColor(subject: Subject, record: AttendanceRecord | null): string {
  if (!record) return colors.surface;
  if (record.status === 'present') return colors.present;
  if (record.status === 'absent') return colors.absent;
  return colors.noClass;
}

function getRingColor(subject: SubjectWithStats): string {
  if (subject.percentage === null) return colors.noClass;
  if (subject.percentage < subject.target - 10) return colors.absent;
  if (subject.percentage < subject.target) return colors.warning;
  return subject.color || colors.primary;
}

function getSkipCaption(subject: SubjectWithStats): string {
  if (subject.percentage === null) return 'no classes yet';
  const skippable = classesCanSkip(
    {
      initialPresent: subject.initialPresent,
      initialAbsent: subject.initialAbsent,
      present: subject.present,
      absent: subject.absent,
    },
    subject.target
  );
  if (skippable > 0) {
    return `can skip ${skippable}`;
  }
  if (skippable === 0) {
    return 'right on target';
  }
  return 'below target';
}

interface TimelineClassRowProps {
  item: TodayClassEntry;
  index: number;
  isLast: boolean;
  onMark: (
    item: TodayClassEntry,
    currentStatus: AttendanceStatus | undefined,
    status: AttendanceStatus
  ) => void;
}

function TimelineClassRow({ item, index, isLast, onMark }: TimelineClassRowProps) {
  const { slot, subject, record } = item;
  const currentStatus = record?.status;
  const accentColor = subject.color || colors.primary;
  const tintColor = subject.colorTint || colors.lilacMist;
  const dotFill = getDotColor(subject, record);
  const dotBorder = record ? dotFill : accentColor;

  const hasTeacher = subject.teacher.trim().length > 0;
  const hasRoom = subject.room.trim().length > 0;

  return (
    <View style={styles.timelineRow}>
      <View style={styles.timelineGutter}>
        <View
          style={[
            styles.timelineLineTop,
            index === 0 && styles.timelineLineHidden,
          ]}
        />
        <View style={[styles.timelineDotHalo, { backgroundColor: tintColor }]}>
          <View
            style={[
              styles.timelineDot,
              {
                backgroundColor: dotFill,
                borderColor: dotBorder,
              },
            ]}
          />
        </View>
        <View
          style={[
            styles.timelineLineBottom,
            isLast && styles.timelineLineHidden,
          ]}
        />
      </View>

      <Animated.View
        entering={FadeInDown.duration(FADE_DURATION_MS)
          .delay(Math.min(index * 45, 180))
          .easing(Easing.out(Easing.cubic))}
        style={styles.timelineCardWrap}
      >
        <Card style={styles.classCard}>
          <View style={styles.classTopRow}>
            <View style={styles.timeRow}>
              <Clock size={13} color={colors.textMuted} strokeWidth={1.5} />
              <Text style={styles.timeText}>
                {formatTime(slot.startTime)} – {formatTime(slot.endTime)}
              </Text>
            </View>
              <View style={[styles.typeBadge, { backgroundColor: tintColor }]}>
                <Text style={styles.typeBadgeText}>
                  {item.isExtra ? 'extra' : subject.type}
                </Text>
              </View>
          </View>

          <View style={styles.subjectTitleRow}>
            <View style={[styles.colorIndicator, { backgroundColor: accentColor }]} />
            <Text style={styles.subjectName} numberOfLines={2}>
              {subject.name}
            </Text>
          </View>

          {(hasTeacher || hasRoom) && (
            <View style={styles.metaRow}>
              {hasTeacher && (
                <View style={styles.metaItem}>
                  <User size={13} color={colors.textMuted} strokeWidth={1.5} />
                  <Text style={styles.metaText} numberOfLines={1}>
                    {subject.teacher}
                  </Text>
                </View>
              )}
              {hasRoom && (
                <View style={styles.metaItem}>
                  <MapPin size={13} color={colors.textMuted} strokeWidth={1.5} />
                  <Text style={styles.metaText} numberOfLines={1}>
                    {subject.room}
                  </Text>
                </View>
              )}
            </View>
          )}

          <View style={styles.actionsRow}>
            {ATTENDANCE_ACTIONS.map((status) => {
              const isSelected = currentStatus === status;
              const isDimmed = currentStatus !== undefined && !isSelected;
              return (
                <StatusChip
                  key={status}
                  status={status}
                  selected={isSelected}
                  onPress={() => onMark(item, currentStatus, status)}
                  style={[styles.statusChip, isDimmed && styles.dimmedChip]}
                  accessibilityLabel={`Mark ${subject.name} as ${status === 'no_class' ? 'no class' : status}`}
                />
              );
            })}
          </View>
        </Card>
      </Animated.View>
    </View>
  );
}

interface QuickStatCardProps {
  subject: SubjectWithStats;
  index: number;
  onPress: () => void;
}

function QuickStatCard({ subject, index, onPress }: QuickStatCardProps) {
  const ringColor = getRingColor(subject);
  const caption = getSkipCaption(subject);
  const isBelowTarget = subject.percentage !== null && subject.percentage < subject.target;

  return (
    <Animated.View
      entering={FadeInDown.duration(FADE_DURATION_MS)
        .delay(Math.min(index * 40, 160))
        .easing(Easing.out(Easing.cubic))}
    >
      <Card
        onPress={onPress}
        style={styles.quickCard}
        accessibilityLabel={`${subject.name}, ${
          subject.percentage === null ? 'no classes recorded' : `${subject.percentage} percent`
        }, ${caption}`}
      >
        <View style={styles.quickCardHeader}>
          <ProgressRing
            percentage={subject.percentage}
            size={52}
            strokeWidth={4.5}
            color={ringColor}
          />
          <View
            style={[
              styles.quickDot,
              { backgroundColor: subject.color || colors.primary },
            ]}
          />
        </View>

        <Text style={styles.quickSubjectName} numberOfLines={2}>
          {subject.name}
        </Text>
        <Text
          style={[styles.quickCaption, isBelowTarget && styles.quickCaptionWarn]}
          numberOfLines={1}
        >
          {caption}
        </Text>
      </Card>
    </Animated.View>
  );
}

export default function HomeScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();

  const user = useAuthStore((state) => state.user);
  const promptReauth = useAuthStore((state) => state.promptReauth);
  const syncStatus = useSyncStore((state) => state.status);
  const isDirty = useSyncStore((state) => state.isDirty);
  const pendingCount = useSyncStore((state) => state.pendingCount);
  const subjects = useSubjectsStore((state) => state.subjects);
  const holidays = useSubjectsStore((state) => state.holidays);
  const lastUndo = useSubjectsStore((state) => state.lastUndo);
  const getTodayClasses = useSubjectsStore((state) => state.getTodayClasses);
  const markAttendance = useSubjectsStore((state) => state.markAttendance);
  const updateRecordStatus = useSubjectsStore((state) => state.updateRecordStatus);
  const undoLastAction = useSubjectsStore((state) => state.undoLastAction);

  const [snackbarVisible, setSnackbarVisible] = useState(false);
  const [snackbarMessage, setSnackbarMessage] = useState('');
  const { refreshing, onRefresh } = useCloudRefresh();

  const today = new Date();
  const todayDateStr = toDateString(today);
  const formattedDate = `${getWeekdayName(today.getDay()).toLowerCase()}, ${getMonthName(
    today.getMonth()
  ).toLowerCase()} ${today.getDate()}`;

  const displayName = user?.name?.trim();
  const greetingLine = displayName
    ? `${getGreeting()}, ${displayName}`
    : getGreeting();

  const activeSubjects = useMemo(
    () => subjects.filter((subject) => !subject.archived),
    [subjects]
  );

  const todayClasses = useMemo(
    () => getTodayClasses(),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [getTodayClasses, subjects, holidays, todayDateStr]
  );

  const todayHoliday = useMemo(
    () => holidays.find((h) => h.date === todayDateStr) ?? null,
    [holidays, todayDateStr]
  );

  const overallPercentage = useMemo(() => {
    const totals = activeSubjects.reduce(
      (acc, subject) => ({
        initialPresent: acc.initialPresent + subject.initialPresent,
        initialAbsent: acc.initialAbsent + subject.initialAbsent,
        present: acc.present + subject.present,
        absent: acc.absent + subject.absent,
      }),
      { initialPresent: 0, initialAbsent: 0, present: 0, absent: 0 }
    );
    return calcPercentage(totals);
  }, [activeSubjects]);

  const markedTodayCount = useMemo(
    () => todayClasses.filter((entry) => entry.record !== null).length,
    [todayClasses]
  );

  const handleMarkAttendance = useCallback(
    (
      item: TodayClassEntry,
      currentStatus: AttendanceStatus | undefined,
      nextStatus: AttendanceStatus
    ) => {
      if (currentStatus === nextStatus) return;
      if (item.isExtra && item.record) {
        updateRecordStatus(item.record.id, nextStatus);
      } else {
        markAttendance(item.subject.id, item.slot.id, todayDateStr, nextStatus);
      }
      const label = nextStatus === 'no_class' ? 'no class' : nextStatus;
      setSnackbarMessage(`marked ${item.subject.name.toLowerCase()} as ${label}`);
      setSnackbarVisible(true);
    },
    [markAttendance, todayDateStr, updateRecordStatus]
  );

  const handleDismissSnackbar = useCallback(() => {
    setSnackbarVisible(false);
  }, []);

  const handleUndo = useCallback(() => {
    undoLastAction();
  }, [undoLastAction]);

  return (
    <View style={styles.screen}>
      <ScrollView
        style={styles.scrollView}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            tintColor={colors.primaryDeep}
          />
        }
        contentContainerStyle={[
          styles.scrollContent,
          {
            paddingTop: Math.max(insets.top, spacing[4]) + spacing[3],
            paddingBottom: spacing[16] + spacing[6],
          },
        ]}
        showsVerticalScrollIndicator={false}
      >
        {/* 1. Hero Header */}
        <Animated.View
          entering={FadeInDown.duration(FADE_DURATION_MS).easing(Easing.out(Easing.cubic))}
          style={styles.heroSection}
        >
          <DecorativeBlob
            variant="flower"
            color={colors.primarySoft}
            opacity={0.75}
            size={188}
            style={styles.heroBlob}
          />

          <View style={styles.heroTextColumn}>
            <Text style={styles.greeting}>{greetingLine}</Text>
            <Text style={styles.dateText}>{formattedDate}</Text>
            <Text style={styles.heroSubtleNote}>
              {todayClasses.length === 0
                ? 'a quiet day on your schedule'
                : `${markedTodayCount} of ${todayClasses.length} marked today`}
            </Text>
            <Pressable
              onPress={() => {
                if (syncStatus === 'authExpired') {
                  promptReauth().catch(() => {});
                } else {
                  refreshCloudIfOnline({ force: true }).catch(() => {});
                }
              }}
              accessibilityRole="button"
              style={[
                styles.syncBadge,
                syncStatus === 'authExpired' && styles.syncBadgeWarn,
                syncStatus === 'offline' && styles.syncBadgeMuted,
              ]}
            >
              <View
                style={[
                  styles.syncDot,
                  {
                    backgroundColor:
                      syncStatus === 'authExpired'
                        ? colors.warning
                        : syncStatus === 'offline'
                          ? colors.noClass
                          : syncStatus === 'syncing'
                            ? colors.primaryDeep
                            : colors.present,
                  },
                ]}
              />
              <Text style={styles.syncBadgeText}>
                {syncStatus === 'authExpired'
                  ? 'sign in'
                  : syncStatus === 'syncing'
                    ? 'syncing'
                    : syncStatus === 'offline'
                      ? pendingCount > 0
                        ? `offline · ${pendingCount} pending`
                        : 'offline'
                      : isDirty && pendingCount > 0
                        ? `${pendingCount} pending`
                        : 'synced'}
              </Text>
            </Pressable>
          </View>

          <View style={styles.heroRingColumn}>
            <ProgressRing
              percentage={overallPercentage}
              size={84}
              strokeWidth={6}
              color={colors.primaryDeep}
            />
            <Text style={styles.overallLabel}>overall</Text>
          </View>
        </Animated.View>

        {/* 2. Today's Summary Timeline */}
        <View style={styles.section}>
          <View style={styles.sectionHeader}>
            <Text style={styles.sectionTitle}>today&apos;s classes</Text>
            {todayClasses.length > 0 && (
              <Text style={styles.sectionMeta}>
                {todayClasses.length} {todayClasses.length === 1 ? 'class' : 'classes'}
              </Text>
            )}
          </View>

          {todayClasses.length === 0 ? (
            <EmptyState
              variant="teacup"
              title={
                todayHoliday
                  ? `holiday — ${(todayHoliday.reason || 'day off').toLowerCase()}`
                  : 'nothing today - enjoy the free time'
              }
              subtitle="take a breath, catch up gently, or enjoy an unhurried afternoon"
              style={styles.emptyState}
            />
          ) : (
            <View style={styles.timelineList}>
              {todayClasses.map((item, index) => (
                <TimelineClassRow
                  key={item.slot.id}
                  item={item}
                  index={index}
                  isLast={index === todayClasses.length - 1}
                  onMark={handleMarkAttendance}
                />
              ))}
            </View>
          )}
        </View>

        {/* 3. Quick Stats Strip */}
        <View style={styles.section}>
          <View style={styles.sectionHeader}>
            <Text style={styles.sectionTitle}>quick overview</Text>
            {activeSubjects.length > 0 && (
              <Text style={styles.sectionMeta}>
                {activeSubjects.length} {activeSubjects.length === 1 ? 'subject' : 'subjects'}
              </Text>
            )}
          </View>

          {activeSubjects.length === 0 ? (
            <Card style={styles.emptySubjectsCard}>
              <Text style={styles.emptySubjectsTitle}>no subjects yet</Text>
              <Text style={styles.emptySubjectsBody}>
                add your classes in the subjects tab to see your progress at a glance
              </Text>
            </Card>
          ) : (
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              style={styles.quickStrip}
              contentContainerStyle={styles.quickStripContent}
            >
              {activeSubjects.map((subject, index) => (
                <QuickStatCard
                  key={subject.id}
                  subject={subject}
                  index={index}
                  onPress={() => router.push(`/subject/${subject.id}` as never)}
                />
              ))}
            </ScrollView>
          )}
        </View>
      </ScrollView>

      {/* 4. Undo Snackbar */}
      <Snackbar
        visible={snackbarVisible && lastUndo !== null}
        message={snackbarMessage}
        actionLabel="undo"
        onAction={handleUndo}
        onDismiss={handleDismissSnackbar}
        bottomOffset={spacing[4]}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: colors.background,
  },
  scrollView: {
    flex: 1,
  },
  scrollContent: {
    paddingHorizontal: spacing[5],
  },
  heroSection: {
    position: 'relative',
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: spacing[4],
    paddingTop: spacing[2],
    paddingBottom: spacing[6],
  },
  heroBlob: {
    top: -36,
    right: -44,
  },
  heroTextColumn: {
    flex: 1,
    alignItems: 'flex-start',
    paddingTop: spacing[1],
  },
  greeting: {
    fontFamily: fontFamily.heading,
    fontSize: fontSize.screenTitle,
    lineHeight: 36,
    color: colors.text,
    textAlign: 'left',
  },
  dateText: {
    fontFamily: fontFamily.body,
    fontSize: fontSize.body,
    color: colors.textMuted,
    marginTop: spacing[1],
    textAlign: 'left',
  },
  heroSubtleNote: {
    fontFamily: fontFamily.bodySemiBold,
    fontSize: fontSize.caption,
    color: colors.primaryDeep,
    marginTop: spacing[2],
    textAlign: 'left',
  },
  syncBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing[2],
    marginTop: spacing[2],
    paddingHorizontal: spacing[3],
    paddingVertical: spacing[1],
    borderRadius: radii.chip,
    backgroundColor: colors.surfaceTint,
    borderWidth: 1,
    borderColor: colors.border,
  },
  syncBadgeWarn: {
    backgroundColor: withAlpha(colors.warning, 0.25),
    borderColor: colors.warning,
  },
  syncBadgeMuted: {
    backgroundColor: withAlpha(colors.noClass, 0.2),
  },
  syncDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
  },
  syncBadgeText: {
    fontFamily: fontFamily.bodySemiBold,
    fontSize: fontSize.caption,
    color: colors.textMuted,
  },
  heroRingColumn: {
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing[1],
  },
  overallLabel: {
    fontFamily: fontFamily.bodySemiBold,
    fontSize: fontSize.caption,
    color: colors.textMuted,
  },
  section: {
    marginTop: spacing[4],
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    marginBottom: spacing[4],
  },
  sectionTitle: {
    fontFamily: fontFamily.heading,
    fontSize: fontSize.sectionTitle,
    color: colors.text,
    textAlign: 'left',
  },
  sectionMeta: {
    fontFamily: fontFamily.bodySemiBold,
    fontSize: fontSize.caption,
    color: colors.textMuted,
  },
  emptyState: {
    backgroundColor: colors.surface,
    borderRadius: radii.card,
    borderWidth: 1,
    borderColor: colors.border,
  },
  timelineList: {
    paddingLeft: spacing[1],
  },
  timelineRow: {
    flexDirection: 'row',
    alignItems: 'stretch',
  },
  timelineGutter: {
    width: 24,
    alignItems: 'center',
    marginRight: spacing[3],
  },
  timelineLineTop: {
    width: 1.5,
    height: spacing[5],
    backgroundColor: colors.border,
  },
  timelineLineBottom: {
    flex: 1,
    width: 1.5,
    backgroundColor: colors.border,
  },
  timelineLineHidden: {
    backgroundColor: 'transparent',
  },
  timelineDotHalo: {
    width: 18,
    height: 18,
    borderRadius: radii.chip,
    alignItems: 'center',
    justifyContent: 'center',
  },
  timelineDot: {
    width: 10,
    height: 10,
    borderRadius: radii.chip,
    borderWidth: 2,
  },
  timelineCardWrap: {
    flex: 1,
    paddingBottom: spacing[4],
  },
  classCard: {
    padding: spacing[4],
    gap: spacing[2],
  },
  classTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing[2],
  },
  timeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing[1],
  },
  timeText: {
    fontFamily: fontFamily.bodySemiBold,
    fontSize: fontSize.caption,
    color: colors.textMuted,
  },
  typeBadge: {
    paddingHorizontal: spacing[2],
    paddingVertical: spacing[0.5],
    borderRadius: radii.chip,
  },
  typeBadgeText: {
    fontFamily: fontFamily.bodySemiBold,
    fontSize: fontSize.caption,
    color: colors.textMuted,
  },
  subjectTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing[2],
    marginTop: spacing[0.5],
  },
  colorIndicator: {
    width: 10,
    height: 10,
    borderRadius: radii.chip,
  },
  subjectName: {
    flex: 1,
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
  },
  metaItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing[1],
  },
  metaText: {
    fontFamily: fontFamily.body,
    fontSize: fontSize.bodySmall,
    color: colors.textMuted,
  },
  actionsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: spacing[2],
    marginTop: spacing[2],
  },
  statusChip: {
    paddingHorizontal: spacing[3],
  },
  dimmedChip: {
    opacity: 0.6,
  },
  quickStrip: {
    marginHorizontal: -spacing[5],
  },
  quickStripContent: {
    paddingHorizontal: spacing[5],
    paddingVertical: spacing[1],
    gap: spacing[3],
  },
  quickCard: {
    width: 156,
    padding: spacing[4],
    gap: spacing[2],
  },
  quickCardHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    marginBottom: spacing[1],
  },
  quickDot: {
    width: 10,
    height: 10,
    borderRadius: radii.chip,
  },
  quickSubjectName: {
    fontFamily: fontFamily.bodyBold,
    fontSize: fontSize.body,
    color: colors.text,
    textAlign: 'left',
  },
  quickCaption: {
    fontFamily: fontFamily.bodySemiBold,
    fontSize: fontSize.caption,
    color: colors.textMuted,
    textAlign: 'left',
  },
  quickCaptionWarn: {
    color: colors.primaryDeep,
  },
  emptySubjectsCard: {
    padding: spacing[5],
    gap: spacing[1],
  },
  emptySubjectsTitle: {
    fontFamily: fontFamily.heading,
    fontSize: fontSize.sectionTitle,
    color: colors.text,
    textAlign: 'left',
  },
  emptySubjectsBody: {
    fontFamily: fontFamily.body,
    fontSize: fontSize.body,
    color: colors.textMuted,
    textAlign: 'left',
  },
});
