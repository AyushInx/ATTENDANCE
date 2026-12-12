import React, { useState } from 'react';
import {
  Alert,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import Animated, { Easing, FadeInDown } from 'react-native-reanimated';
import { useRouter } from 'expo-router';
import {
  Archive,
  CalendarDays,
  ChevronDown,
  ChevronUp,
  Edit3,
  Plus,
  RotateCcw,
  Trash2,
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
import { useCloudRefresh } from '../../src/hooks/useCloudRefresh';
import { SubjectCard, Card } from '../../src/components/ui/Card';
import { PrimaryButton } from '../../src/components/ui/Button';
import { EmptyState } from '../../src/components/decorative/EmptyState';
import { DecorativeBlob } from '../../src/components/decorative/Blob';

export default function SubjectsScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();

  const subjects = useSubjectsStore((s) => s.subjects);
  const archivedSubjects = useSubjectsStore((s) => s.archivedSubjects);
  const archiveSubject = useSubjectsStore((s) => s.archiveSubject);
  const unarchiveSubject = useSubjectsStore((s) => s.unarchiveSubject);
  const deleteSubject = useSubjectsStore((s) => s.deleteSubject);

  const [showArchived, setShowArchived] = useState(false);
  const { refreshing, onRefresh } = useCloudRefresh();

  const onTargetCount = subjects.filter(
    (s) => s.percentage !== null && s.percentage >= s.target
  ).length;

  const confirmDelete = (id: number, name: string) => {
    Alert.alert(
      'delete subject?',
      `this permanently removes ${name} and all attendance logs.`,
      [
        { text: 'cancel', style: 'cancel' },
        {
          text: 'delete',
          style: 'destructive',
          onPress: () => deleteSubject(id),
        },
      ]
    );
  };

  return (
    <SafeAreaView style={styles.safeArea} edges={['top']}>
      <DecorativeBlob
        variant="petal"
        size={210}
        opacity={0.45}
        color={colors.lilacMist}
        style={styles.topBlob}
      />

      <ScrollView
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
        showsVerticalScrollIndicator={false}
      >
        {/* Editorial Header */}
        <Animated.View
          entering={FadeInDown.duration(240).easing(Easing.out(Easing.cubic))}
          style={styles.header}
        >
          <View style={styles.headerCopy}>
            <Text style={styles.screenTitle}>your subjects</Text>
            <Text style={styles.screenSubtitle}>
              {subjects.length === 0
                ? 'start by adding the classes on your schedule'
                : `${onTargetCount} of ${subjects.length} meeting target`}
            </Text>
          </View>

          <Pressable
            onPress={() => router.push('/subject/add')}
            accessibilityRole="button"
            accessibilityLabel="add subject"
            style={styles.addBtn}
          >
            <Plus size={18} color={colors.surface} strokeWidth={1.5} />
            <Text style={styles.addBtnText}>add</Text>
          </Pressable>
        </Animated.View>

        {/* Routine Banner Link */}
        <Pressable
          onPress={() => router.push('/routine')}
          accessibilityRole="button"
          style={styles.routineBanner}
        >
          <View style={styles.routineLeft}>
            <View style={styles.routineIconBox}>
              <CalendarDays
                size={18}
                color={colors.primaryDeep}
                strokeWidth={1.5}
              />
            </View>
            <View>
              <Text style={styles.routineTitle}>weekly timetable</Text>
              <Text style={styles.routineSubtitle}>
                view your full week at a glance
              </Text>
            </View>
          </View>
          <Text style={styles.routineAction}>open</Text>
        </Pressable>

        {/* Subject List */}
        {subjects.length === 0 ? (
          <Card style={styles.emptyCard}>
            <EmptyState
              variant="notebook"
              title="no subjects added yet"
              subtitle="add your lectures, labs, or tutorials with optional prior attendance"
            />
            <PrimaryButton
              title="add your first subject"
              icon={Plus}
              onPress={() => router.push('/subject/add')}
            />
          </Card>
        ) : (
          <View style={styles.list}>
            {subjects.map((subject, idx) => (
              <Animated.View
                key={subject.id}
                entering={FadeInDown.delay(Math.min(idx * 40, 160))
                  .duration(240)
                  .easing(Easing.out(Easing.cubic))}
                style={styles.itemWrap}
              >
                <SubjectCard
                  subject={subject}
                  onPress={() =>
                    router.push(`/subject/${subject.id}` as never)
                  }
                />
                <View style={styles.quickActionRow}>
                  <Text style={styles.slotCountText}>
                    {subject.slots.length}{' '}
                    {subject.slots.length === 1 ? 'weekly slot' : 'weekly slots'}
                  </Text>
                  <View style={styles.quickActions}>
                    <Pressable
                      onPress={() =>
                        router.push({
                          pathname: '/subject/edit',
                          params: { id: String(subject.id) },
                        })
                      }
                      accessibilityRole="button"
                      accessibilityLabel={`edit ${subject.name}`}
                      style={styles.miniActionBtn}
                    >
                      <Edit3
                        size={14}
                        color={colors.primaryDeep}
                        strokeWidth={1.5}
                      />
                      <Text style={[styles.miniActionText, { color: colors.primaryDeep }]}>
                        edit
                      </Text>
                    </Pressable>
                    <Pressable
                      onPress={() => archiveSubject(subject.id)}
                      accessibilityRole="button"
                      accessibilityLabel={`archive ${subject.name}`}
                      style={styles.miniActionBtn}
                    >
                      <Archive
                        size={14}
                        color={colors.textMuted}
                        strokeWidth={1.5}
                      />
                      <Text style={styles.miniActionText}>archive</Text>
                    </Pressable>
                    <Pressable
                      onPress={() => confirmDelete(subject.id, subject.name)}
                      accessibilityRole="button"
                      accessibilityLabel={`delete ${subject.name}`}
                      style={styles.miniActionBtn}
                    >
                      <Trash2
                        size={14}
                        color={colors.textMuted}
                        strokeWidth={1.5}
                      />
                      <Text style={styles.miniActionText}>delete</Text>
                    </Pressable>
                  </View>
                </View>
              </Animated.View>
            ))}
          </View>
        )}

        {/* Archived Section */}
        {archivedSubjects.length > 0 ? (
          <View style={styles.archivedSection}>
            <Pressable
              onPress={() => setShowArchived((prev) => !prev)}
              accessibilityRole="button"
              style={styles.archivedToggle}
            >
              <Text style={styles.archivedHeading}>
                archived ({archivedSubjects.length})
              </Text>
              {showArchived ? (
                <ChevronUp size={18} color={colors.textMuted} strokeWidth={1.5} />
              ) : (
                <ChevronDown
                  size={18}
                  color={colors.textMuted}
                  strokeWidth={1.5}
                />
              )}
            </Pressable>

            {showArchived ? (
              <View style={styles.archivedList}>
                {archivedSubjects.map((sub) => (
                  <Card key={sub.id} style={styles.archivedCard}>
                    <View style={styles.archivedInfo}>
                      <Text style={styles.archivedName}>{sub.name}</Text>
                      <Text style={styles.archivedMeta}>
                        {sub.percentage !== null
                          ? `${sub.percentage.toFixed(1)}%`
                          : 'no records'}
                      </Text>
                    </View>
                    <View style={styles.archivedBtns}>
                      <Pressable
                        onPress={() => unarchiveSubject(sub.id)}
                        accessibilityRole="button"
                        style={styles.restoreBtn}
                      >
                        <RotateCcw
                          size={14}
                          color={colors.primaryDeep}
                          strokeWidth={1.5}
                        />
                        <Text style={styles.restoreText}>restore</Text>
                      </Pressable>
                      <Pressable
                        onPress={() => confirmDelete(sub.id, sub.name)}
                        accessibilityRole="button"
                        style={styles.deleteIconBtn}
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
            ) : null}
          </View>
        ) : null}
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
  scrollContent: {
    paddingHorizontal: spacing[5],
    paddingTop: spacing[4],
    gap: spacing[5],
  },
  header: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: spacing[3],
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
  },
  screenSubtitle: {
    fontFamily: fontFamily.body,
    fontSize: fontSize.body,
    lineHeight: lineHeight.body,
    color: colors.textMuted,
    marginTop: spacing[1],
  },
  addBtn: {
    minHeight: 44,
    paddingHorizontal: spacing[4],
    borderRadius: radii.chip,
    backgroundColor: colors.primaryDeep,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing[1],
    ...shadow.small,
  },
  addBtnText: {
    fontFamily: fontFamily.bodySemiBold,
    fontSize: fontSize.bodySmall,
    color: colors.surface,
  },
  routineBanner: {
    backgroundColor: colors.surface,
    borderRadius: radii.card,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing[4],
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    ...shadow.small,
  },
  routineLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing[3],
  },
  routineIconBox: {
    width: 40,
    height: 40,
    borderRadius: radii.button,
    backgroundColor: colors.surfaceTint,
    alignItems: 'center',
    justifyContent: 'center',
  },
  routineTitle: {
    fontFamily: fontFamily.bodyBold,
    fontSize: fontSize.body,
    color: colors.text,
  },
  routineSubtitle: {
    fontFamily: fontFamily.body,
    fontSize: fontSize.caption,
    color: colors.textMuted,
  },
  routineAction: {
    fontFamily: fontFamily.bodySemiBold,
    fontSize: fontSize.bodySmall,
    color: colors.primaryDeep,
  },
  emptyCard: {
    padding: spacing[5],
    gap: spacing[4],
  },
  list: {
    gap: spacing[4],
  },
  itemWrap: {
    gap: spacing[1],
  },
  quickActionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing[2],
  },
  slotCountText: {
    fontFamily: fontFamily.body,
    fontSize: fontSize.caption,
    color: colors.textMuted,
  },
  quickActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing[2],
  },
  miniActionBtn: {
    minHeight: 44,
    paddingHorizontal: spacing[2],
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing[1],
  },
  miniActionText: {
    fontFamily: fontFamily.bodySemiBold,
    fontSize: fontSize.caption,
    color: colors.textMuted,
  },
  archivedSection: {
    marginTop: spacing[2],
    gap: spacing[3],
  },
  archivedToggle: {
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: spacing[2],
  },
  archivedHeading: {
    fontFamily: fontFamily.heading,
    fontSize: fontSize.sectionTitle,
    color: colors.textMuted,
  },
  archivedList: {
    gap: spacing[2],
  },
  archivedCard: {
    padding: spacing[4],
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing[3],
  },
  archivedInfo: {
    flex: 1,
    gap: spacing[0.5],
  },
  archivedName: {
    fontFamily: fontFamily.bodyBold,
    fontSize: fontSize.body,
    color: colors.text,
  },
  archivedMeta: {
    fontFamily: fontFamily.body,
    fontSize: fontSize.caption,
    color: colors.textMuted,
  },
  archivedBtns: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing[2],
  },
  restoreBtn: {
    minHeight: 44,
    paddingHorizontal: spacing[3],
    borderRadius: radii.chip,
    backgroundColor: colors.primarySoft,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing[1],
  },
  restoreText: {
    fontFamily: fontFamily.bodySemiBold,
    fontSize: fontSize.caption,
    color: colors.primaryDeep,
  },
  deleteIconBtn: {
    minWidth: 44,
    minHeight: 44,
    borderRadius: radii.button,
    backgroundColor: withAlpha(colors.absent, 0.16),
    alignItems: 'center',
    justifyContent: 'center',
  },
});
