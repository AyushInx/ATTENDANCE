import React, { useMemo, useState } from 'react';
import {
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Animated, { Easing, FadeInDown } from 'react-native-reanimated';
import { useLocalSearchParams, useRouter } from 'expo-router';
import {
  Archive,
  ArrowLeft,
  Clock,
  Edit3,
  MapPin,
  RotateCcw,
  Trash2,
  User,
} from 'lucide-react-native';
import {
  colors,
  fontFamily,
  fontSize,
  lineHeight,
  radii,
  shadow,
  spacing,
  withAlpha,
} from '../../src/theme';
import { useSubjectsStore } from '../../src/store';
import type { AttendanceStatus } from '../../src/types';
import {
  attendanceGuidance,
  formatTime,
  fromDateString,
  getMonthShort,
  getWeekdayShort,
} from '../../src/utils';
import { ProgressRing } from '../../src/components/charts/ProgressRing';
import { Card } from '../../src/components/ui/Card';
import { StatusChip } from '../../src/components/ui/Chip';
import { SecondaryButton } from '../../src/components/ui/Button';
import { EmptyState } from '../../src/components/decorative/EmptyState';

const STATUS_CYCLE: AttendanceStatus[] = ['present', 'absent', 'no_class'];

function formatRecordDate(dateStr: string): string {
  const dt = fromDateString(dateStr);
  return `${getWeekdayShort(dt.getDay()).toLowerCase()}, ${getMonthShort(
    dt.getMonth()
  ).toLowerCase()} ${dt.getDate()}`;
}

export default function SubjectDetailScreen() {
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id?: string }>();
  const subjectId = Number(id);

  const subjects = useSubjectsStore((s) => s.subjects);
  const archivedSubjects = useSubjectsStore((s) => s.archivedSubjects);
  const getRecordsForSubject = useSubjectsStore((s) => s.getRecordsForSubject);
  const updateRecordStatus = useSubjectsStore((s) => s.updateRecordStatus);
  const deleteRecord = useSubjectsStore((s) => s.deleteRecord);
  const archiveSubject = useSubjectsStore((s) => s.archiveSubject);
  const unarchiveSubject = useSubjectsStore((s) => s.unarchiveSubject);
  const deleteSubject = useSubjectsStore((s) => s.deleteSubject);

  const [tick, setTick] = useState(0);

  const subject = useMemo(
    () =>
      subjects.find((s) => s.id === subjectId) ??
      archivedSubjects.find((s) => s.id === subjectId),
    [archivedSubjects, subjectId, subjects]
  );

  const records = useMemo(() => {
    void tick;
    void subjects;
    if (!subject) return [];
    return getRecordsForSubject(subject.id);
  }, [getRecordsForSubject, subject, subjects, tick]);

  if (!subject) {
    return (
      <SafeAreaView style={styles.safeArea}>
        <View style={styles.notFound}>
          <Text style={styles.notFoundTitle}>subject not found</Text>
          <SecondaryButton title="go back" onPress={() => router.back()} />
        </View>
      </SafeAreaView>
    );
  }

  const guidance = attendanceGuidance(
    {
      initialPresent: subject.initialPresent,
      initialAbsent: subject.initialAbsent,
      present: subject.present,
      absent: subject.absent,
    },
    subject.target
  );

  const totalPresent = subject.initialPresent + subject.present;
  const totalAbsent = subject.initialAbsent + subject.absent;
  const totalHeld = totalPresent + totalAbsent;
  const isBelowTarget =
    subject.percentage !== null && subject.percentage < subject.target;

  const handleCycleStatus = (recordId: number, current: AttendanceStatus) => {
    const nextIdx = (STATUS_CYCLE.indexOf(current) + 1) % STATUS_CYCLE.length;
    updateRecordStatus(recordId, STATUS_CYCLE[nextIdx]);
    setTick((t) => t + 1);
  };

  const handleDeleteRecord = (recordId: number) => {
    Alert.alert('remove record?', 'this attendance entry will be deleted.', [
      { text: 'cancel', style: 'cancel' },
      {
        text: 'remove',
        style: 'destructive',
        onPress: () => {
          deleteRecord(recordId);
          setTick((t) => t + 1);
        },
      },
    ]);
  };

  const handleArchiveToggle = () => {
    if (subject.archived) {
      unarchiveSubject(subject.id);
    } else {
      archiveSubject(subject.id);
      router.back();
    }
  };

  const handleDeleteSubject = () => {
    Alert.alert(
      'delete subject?',
      `this permanently deletes ${subject.name} and all its records.`,
      [
        { text: 'cancel', style: 'cancel' },
        {
          text: 'delete',
          style: 'destructive',
          onPress: () => {
            deleteSubject(subject.id);
            router.back();
          },
        },
      ]
    );
  };

  return (
    <SafeAreaView style={styles.safeArea} edges={['top', 'bottom']}>
      <ScrollView
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        <Animated.View
          entering={FadeInDown.duration(220).easing(Easing.out(Easing.cubic))}
          style={styles.topBar}
        >
          <Pressable
            onPress={() => router.back()}
            accessibilityRole="button"
            accessibilityLabel="go back"
            style={styles.iconBtn}
          >
            <ArrowLeft size={20} color={colors.text} strokeWidth={1.5} />
          </Pressable>

          <Pressable
            onPress={() =>
              router.push({
                pathname: '/subject/edit',
                params: { id: String(subject.id) },
              })
            }
            accessibilityRole="button"
            accessibilityLabel="edit subject"
            style={styles.editPill}
          >
            <Edit3 size={15} color={colors.primaryDeep} strokeWidth={1.5} />
            <Text style={styles.editPillText}>edit</Text>
          </Pressable>
        </Animated.View>

        {/* Subject Hero Header */}
        <View style={styles.heroHeader}>
          <View style={styles.badgeRow}>
            <View
              style={[
                styles.typeBadge,
                { backgroundColor: subject.colorTint || colors.lilacMist },
              ]}
            >
              <View
                style={[styles.dot, { backgroundColor: subject.color }]}
              />
              <Text style={styles.typeText}>{subject.type}</Text>
            </View>
            {subject.archived ? (
              <View style={styles.archivedBadge}>
                <Text style={styles.archivedText}>archived</Text>
              </View>
            ) : null}
          </View>

          <Text style={styles.subjectTitle}>{subject.name}</Text>

          {(subject.teacher || subject.room) ? (
            <View style={styles.metaRow}>
              {subject.teacher ? (
                <View style={styles.metaItem}>
                  <User size={14} color={colors.textMuted} strokeWidth={1.5} />
                  <Text style={styles.metaText}>{subject.teacher}</Text>
                </View>
              ) : null}
              {subject.room ? (
                <View style={styles.metaItem}>
                  <MapPin size={14} color={colors.textMuted} strokeWidth={1.5} />
                  <Text style={styles.metaText}>{subject.room}</Text>
                </View>
              ) : null}
            </View>
          ) : null}
        </View>

        {/* Ring + Guidance Card */}
        <Card style={styles.summaryCard}>
          <View style={styles.ringRow}>
            <ProgressRing
              percentage={subject.percentage}
              size={124}
              strokeWidth={9}
              color={subject.color || colors.primary}
            />

            <View style={styles.summaryRight}>
              <Text style={styles.attendedHeadline}>
                {totalPresent} / {totalHeld} attended
              </Text>
              <Text style={styles.targetNote}>target {subject.target}%</Text>
              <View
                style={[
                  styles.guidancePill,
                  {
                    backgroundColor: isBelowTarget
                      ? withAlpha(colors.warning, 0.35)
                      : withAlpha(colors.present, 0.25),
                  },
                ]}
              >
                <Text style={styles.guidanceText}>{guidance}</Text>
              </View>
            </View>
          </View>

          <View style={styles.breakdownRow}>
            <View style={styles.breakdownCell}>
              <Text style={styles.breakdownValue}>{totalPresent}</Text>
              <Text style={styles.breakdownLabel}>present</Text>
            </View>
            <View style={styles.breakdownCell}>
              <Text style={styles.breakdownValue}>{totalAbsent}</Text>
              <Text style={styles.breakdownLabel}>absent</Text>
            </View>
            <View style={styles.breakdownCell}>
              <Text style={styles.breakdownValue}>{subject.noClass}</Text>
              <Text style={styles.breakdownLabel}>no class</Text>
            </View>
          </View>

          {(subject.initialPresent > 0 || subject.initialAbsent > 0) ? (
            <Text style={styles.offsetNote}>
              includes starting offset: {subject.initialPresent} present,{' '}
              {subject.initialAbsent} absent
            </Text>
          ) : null}
        </Card>

        {/* Weekly Schedule */}
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>weekly schedule</Text>
          {subject.slots.length === 0 ? (
            <Card style={styles.emptySlotCard}>
              <Text style={styles.emptySlotText}>
                no weekly slots added yet — tap edit to set class times
              </Text>
            </Card>
          ) : (
            <View style={styles.slotGrid}>
              {subject.slots.map((slot) => (
                <View
                  key={slot.id}
                  style={[
                    styles.slotChip,
                    { backgroundColor: subject.colorTint || colors.surfaceTint },
                  ]}
                >
                  <Clock size={14} color={colors.text} strokeWidth={1.5} />
                  <Text style={styles.slotChipText}>
                    {getWeekdayShort(slot.weekday).toLowerCase()} ·{' '}
                    {formatTime(slot.startTime)} – {formatTime(slot.endTime)}
                  </Text>
                </View>
              ))}
            </View>
          )}
        </View>

        {/* Attendance History */}
        <View style={styles.section}>
          <View style={styles.sectionHeader}>
            <Text style={styles.sectionTitle}>history</Text>
            <Text style={styles.sectionCaption}>
              tap a status chip to switch it
            </Text>
          </View>

          {records.length === 0 ? (
            <EmptyState
              variant="flower"
              title="no markings yet"
              subtitle="mark classes from today or the calendar to build your log"
              style={styles.emptyHistory}
            />
          ) : (
            <View style={styles.historyList}>
              {records.map((rec) => (
                <Card key={rec.id} style={styles.historyItem}>
                  <View style={styles.historyLeft}>
                    <Text style={styles.historyDate}>
                      {formatRecordDate(rec.date)}
                    </Text>
                    {rec.isExtra || rec.note ? (
                      <Text style={styles.historyNote}>
                        {rec.isExtra ? 'extra class' : ''}
                        {rec.isExtra && rec.note ? ' · ' : ''}
                        {rec.note}
                      </Text>
                    ) : null}
                  </View>

                  <View style={styles.historyRight}>
                    <StatusChip
                      status={rec.status}
                      size="sm"
                      onPress={() => handleCycleStatus(rec.id, rec.status)}
                    />
                    <Pressable
                      onPress={() => handleDeleteRecord(rec.id)}
                      accessibilityRole="button"
                      accessibilityLabel="delete record"
                      style={styles.recordDeleteBtn}
                    >
                      <Trash2
                        size={15}
                        color={colors.textMuted}
                        strokeWidth={1.5}
                      />
                    </Pressable>
                  </View>
                </Card>
              ))}
            </View>
          )}
        </View>

        {/* Subject Actions */}
        <View style={styles.footerActions}>
          <SecondaryButton
            title={subject.archived ? 'restore subject' : 'archive subject'}
            icon={subject.archived ? RotateCcw : Archive}
            onPress={handleArchiveToggle}
          />
          <Pressable
            onPress={handleDeleteSubject}
            accessibilityRole="button"
            style={styles.deleteBtn}
          >
            <Trash2 size={16} color={colors.text} strokeWidth={1.5} />
            <Text style={styles.deleteBtnText}>delete subject</Text>
          </Pressable>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: colors.background,
  },
  notFound: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing[4],
    padding: spacing[6],
  },
  notFoundTitle: {
    fontFamily: fontFamily.heading,
    fontSize: fontSize.sectionTitle,
    color: colors.text,
  },
  scrollContent: {
    paddingHorizontal: spacing[5],
    paddingTop: spacing[3],
    paddingBottom: spacing[12],
    gap: spacing[5],
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  iconBtn: {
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
  editPill: {
    minHeight: 44,
    paddingHorizontal: spacing[4],
    borderRadius: radii.chip,
    backgroundColor: colors.surfaceTint,
    borderWidth: 1,
    borderColor: colors.border,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing[2],
  },
  editPillText: {
    fontFamily: fontFamily.bodySemiBold,
    fontSize: fontSize.bodySmall,
    color: colors.primaryDeep,
  },
  heroHeader: {
    alignItems: 'flex-start',
    gap: spacing[2],
  },
  badgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing[2],
  },
  typeBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing[1] + spacing[0.5],
    paddingHorizontal: spacing[3],
    paddingVertical: spacing[1],
    borderRadius: radii.chip,
  },
  dot: {
    width: 8,
    height: 8,
    borderRadius: radii.chip,
  },
  typeText: {
    fontFamily: fontFamily.bodySemiBold,
    fontSize: fontSize.caption,
    color: colors.text,
  },
  archivedBadge: {
    paddingHorizontal: spacing[3],
    paddingVertical: spacing[1],
    borderRadius: radii.chip,
    backgroundColor: colors.surfaceTint,
  },
  archivedText: {
    fontFamily: fontFamily.bodySemiBold,
    fontSize: fontSize.caption,
    color: colors.textMuted,
  },
  subjectTitle: {
    fontFamily: fontFamily.heading,
    fontSize: fontSize.screenTitle,
    lineHeight: lineHeight.screenTitle,
    color: colors.text,
  },
  metaRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing[4],
  },
  metaItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing[1] + spacing[0.5],
  },
  metaText: {
    fontFamily: fontFamily.body,
    fontSize: fontSize.bodySmall,
    color: colors.textMuted,
  },
  summaryCard: {
    padding: spacing[5],
    gap: spacing[4],
  },
  ringRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing[4],
  },
  summaryRight: {
    flex: 1,
    alignItems: 'flex-start',
    gap: spacing[1],
  },
  attendedHeadline: {
    fontFamily: fontFamily.heading,
    fontSize: fontSize.sectionTitle,
    color: colors.text,
  },
  targetNote: {
    fontFamily: fontFamily.body,
    fontSize: fontSize.caption,
    color: colors.textMuted,
  },
  guidancePill: {
    marginTop: spacing[1],
    paddingHorizontal: spacing[3],
    paddingVertical: spacing[2],
    borderRadius: radii.button,
  },
  guidanceText: {
    fontFamily: fontFamily.bodySemiBold,
    fontSize: fontSize.caption,
    color: colors.text,
  },
  breakdownRow: {
    flexDirection: 'row',
    borderTopWidth: 1,
    borderTopColor: colors.border,
    paddingTop: spacing[3],
  },
  breakdownCell: {
    flex: 1,
    alignItems: 'center',
    gap: spacing[0.5],
  },
  breakdownValue: {
    fontFamily: fontFamily.heading,
    fontSize: fontSize.sectionTitle,
    color: colors.text,
  },
  breakdownLabel: {
    fontFamily: fontFamily.body,
    fontSize: fontSize.caption,
    color: colors.textMuted,
  },
  offsetNote: {
    fontFamily: fontFamily.body,
    fontSize: fontSize.caption,
    color: colors.textMuted,
  },
  section: {
    gap: spacing[3],
  },
  sectionHeader: {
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
  emptySlotCard: {
    padding: spacing[4],
  },
  emptySlotText: {
    fontFamily: fontFamily.body,
    fontSize: fontSize.bodySmall,
    color: colors.textMuted,
  },
  slotGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing[2],
  },
  slotChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing[2],
    paddingHorizontal: spacing[3],
    paddingVertical: spacing[2],
    borderRadius: radii.chip,
    borderWidth: 1,
    borderColor: colors.border,
  },
  slotChipText: {
    fontFamily: fontFamily.bodySemiBold,
    fontSize: fontSize.caption,
    color: colors.text,
  },
  emptyHistory: {
    backgroundColor: colors.surface,
    borderRadius: radii.card,
    borderWidth: 1,
    borderColor: colors.border,
  },
  historyList: {
    gap: spacing[2],
  },
  historyItem: {
    padding: spacing[4],
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing[3],
  },
  historyLeft: {
    flex: 1,
    gap: spacing[0.5],
  },
  historyDate: {
    fontFamily: fontFamily.bodyBold,
    fontSize: fontSize.body,
    color: colors.text,
  },
  historyNote: {
    fontFamily: fontFamily.body,
    fontSize: fontSize.caption,
    color: colors.textMuted,
  },
  historyRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing[2],
  },
  recordDeleteBtn: {
    minWidth: 44,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  footerActions: {
    gap: spacing[3],
    marginTop: spacing[2],
  },
  deleteBtn: {
    minHeight: 48,
    borderRadius: radii.button,
    backgroundColor: withAlpha(colors.absent, 0.2),
    borderWidth: 1,
    borderColor: colors.absent,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing[2],
  },
  deleteBtnText: {
    fontFamily: fontFamily.bodySemiBold,
    fontSize: fontSize.button,
    color: colors.text,
  },
});
