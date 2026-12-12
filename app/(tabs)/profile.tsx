import React, { useState } from 'react';
import {
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  View,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import Animated, { Easing, FadeInDown } from 'react-native-reanimated';
import { useRouter } from 'expo-router';
import {
  Archive,
  Bell,
  Download,
  Edit3,
  FileSpreadsheet,
  FileText,
  LogOut,
  Upload,
  User,
} from 'lucide-react-native';
import {
  colors,
  fontFamily,
  fontSize,
  lineHeight,
  radii,
  spacing,
  withAlpha,
} from '../../src/theme';
import {
  useAuthStore,
  useSettingsStore,
  useSubjectsStore,
} from '../../src/store';
import { markLocalDirty, syncNow } from '../../src/services/cloudSync';
import {
  exportAttendanceCsvFile,
  exportAttendancePdfFile,
  exportBackupJsonFile,
  pickAndRestoreBackupFile,
} from '../../src/utils/export';
import { Card } from '../../src/components/ui/Card';
import { Input } from '../../src/components/ui/Input';
import { PrimaryButton, SecondaryButton } from '../../src/components/ui/Button';
import { Snackbar } from '../../src/components/ui/Snackbar';
import { DecorativeBlob } from '../../src/components/decorative/Blob';

const LEAD_OPTIONS = [5, 10, 15, 30] as const;

export default function ProfileScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();

  const user = useAuthStore((s) => s.user);
  const updateName = useAuthStore((s) => s.updateName);
  const logout = useAuthStore((s) => s.logout);

  const reminderLeadMinutes = useSettingsStore((s) => s.reminderLeadMinutes);
  const notificationsEnabled = useSettingsStore((s) => s.notificationsEnabled);
  const setReminderLead = useSettingsStore((s) => s.setReminderLead);
  const setNotificationsEnabled = useSettingsStore(
    (s) => s.setNotificationsEnabled
  );

  const subjects = useSubjectsStore((s) => s.subjects);
  const archiveAllSubjects = useSubjectsStore((s) => s.archiveAllSubjects);
  const loadSubjects = useSubjectsStore((s) => s.loadSubjects);
  const loadHolidays = useSubjectsStore((s) => s.loadHolidays);
  const resyncNotifications = useSubjectsStore((s) => s.resyncNotifications);

  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [isEditingName, setIsEditingName] = useState(false);
  const [nameDraft, setNameDraft] = useState(user?.name ?? '');
  const [nameError, setNameError] = useState<string | undefined>(undefined);
  const [snackMsg, setSnackMsg] = useState('');
  const [snackVisible, setSnackVisible] = useState(false);

  const showFeedback = (msg: string) => {
    setSnackMsg(msg);
    setSnackVisible(true);
  };

  const initials = (user?.name ?? 'S')
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? '')
    .join('');

  const handleExportCsv = async () => {
    setBusyAction('csv');
    try {
      await exportAttendanceCsvFile(subjects);
      showFeedback('csv report ready');
    } catch (e: unknown) {
      showFeedback(
        e instanceof Error ? e.message.toLowerCase() : 'could not export csv'
      );
    } finally {
      setBusyAction(null);
    }
  };

  const handleExportPdf = async () => {
    setBusyAction('pdf');
    try {
      await exportAttendancePdfFile(subjects, user?.name);
      showFeedback('pdf report ready');
    } catch (e: unknown) {
      showFeedback(
        e instanceof Error ? e.message.toLowerCase() : 'could not export pdf'
      );
    } finally {
      setBusyAction(null);
    }
  };

  const handleBackup = async () => {
    setBusyAction('backup');
    try {
      await exportBackupJsonFile();
      showFeedback('backup file created');
    } catch (e: unknown) {
      showFeedback(
        e instanceof Error ? e.message.toLowerCase() : 'backup failed'
      );
    } finally {
      setBusyAction(null);
    }
  };

  const handleRestore = async () => {
    setBusyAction('restore');
    try {
      const restored = await pickAndRestoreBackupFile();
      if (restored) {
        loadSubjects();
        loadHolidays();
        await resyncNotifications();
        await markLocalDirty();
        syncNow().catch(() => {});
        showFeedback('backup restored successfully');
      }
    } catch {
      showFeedback('invalid backup file — nothing was changed');
    } finally {
      setBusyAction(null);
    }
  };

  const handleSemesterReset = () => {
    Alert.alert(
      'reset semester?',
      'all current subjects will be archived so you can start fresh. you can still restore them anytime from the subjects tab.',
      [
        { text: 'cancel', style: 'cancel' },
        {
          text: 'archive all',
          style: 'destructive',
          onPress: () => {
            archiveAllSubjects();
            showFeedback('semester archived');
          },
        },
      ]
    );
  };

  const handleSaveName = async () => {
    const trimmed = nameDraft.trim();
    if (!trimmed) {
      setNameError('name cannot be empty');
      return;
    }
    if (trimmed.length > 100) {
      setNameError('name is too long');
      return;
    }
    setNameError(undefined);
    setBusyAction('name');
    try {
      const ok = await updateName(trimmed);
      if (ok) {
        setIsEditingName(false);
        showFeedback('name updated');
      } else {
        const err = useAuthStore.getState().error;
        showFeedback(err || 'could not update name');
      }
    } finally {
      setBusyAction(null);
    }
  };

  const handleLogout = async () => {
    await logout();
    router.replace('/(auth)/login');
  };

  return (
    <SafeAreaView style={styles.safeArea} edges={['top']}>
      <DecorativeBlob
        variant="flower"
        size={210}
        opacity={0.45}
        color={colors.primarySoft}
        style={styles.topBlob}
      />

      <ScrollView
        contentContainerStyle={[
          styles.scrollContent,
          { paddingBottom: insets.bottom + spacing[16] + spacing[6] },
        ]}
        showsVerticalScrollIndicator={false}
      >
        {/* Profile Header */}
        <Animated.View
          entering={FadeInDown.duration(240).easing(Easing.out(Easing.cubic))}
          style={styles.profileHeader}
        >
          <View style={styles.avatarCircle}>
            <Text style={styles.avatarText}>{initials || 'S'}</Text>
          </View>
          <View style={styles.profileInfo}>
            <View style={styles.nameRow}>
              <Text style={styles.userName} numberOfLines={1}>
                {user?.name ?? 'student'}
              </Text>
              <Pressable
                onPress={() => {
                  setNameDraft(user?.name ?? '');
                  setNameError(undefined);
                  setIsEditingName((prev) => !prev);
                }}
                accessibilityRole="button"
                accessibilityLabel="change name"
                style={styles.editNameBtn}
              >
                <Edit3 size={15} color={colors.primaryDeep} strokeWidth={1.5} />
              </Pressable>
            </View>
            <Text style={styles.userEmail}>
              {user?.email ?? 'offline planner'}
            </Text>
          </View>
        </Animated.View>

        {isEditingName ? (
          <Card style={styles.card}>
            <Input
              label="your name"
              value={nameDraft}
              onChangeText={(text) => {
                setNameDraft(text);
                if (nameError) setNameError(undefined);
              }}
              autoCapitalize="none"
              icon={User}
              error={nameError}
            />
            <View style={styles.twoCol}>
              <SecondaryButton
                title="cancel"
                onPress={() => {
                  setIsEditingName(false);
                  setNameDraft(user?.name ?? '');
                  setNameError(undefined);
                }}
                disabled={busyAction === 'name'}
                style={styles.flexBtn}
              />
              <PrimaryButton
                title="save"
                loading={busyAction === 'name'}
                onPress={handleSaveName}
                style={styles.flexBtn}
              />
            </View>
          </Card>
        ) : null}

        {/* Notifications */}
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>notifications</Text>
          <Card style={styles.card}>
            <View style={styles.switchRow}>
              <View style={styles.switchLabelWrap}>
                <View style={styles.iconBadge}>
                  <Bell size={16} color={colors.primaryDeep} strokeWidth={1.5} />
                </View>
                <View style={styles.switchCopy}>
                  <Text style={styles.rowTitle}>class reminders</Text>
                  <Text style={styles.rowSub}>
                    weekly alerts with present/absent actions
                  </Text>
                </View>
              </View>
              <Switch
                value={notificationsEnabled}
                onValueChange={setNotificationsEnabled}
                trackColor={{
                  false: colors.border,
                  true: colors.primary,
                }}
                thumbColor={colors.surface}
              />
            </View>

            <View style={styles.divider} />

            <Text style={styles.rowSub}>
              remind me {reminderLeadMinutes} minutes before class
            </Text>
            <View style={styles.leadRow}>
              {LEAD_OPTIONS.map((mins) => {
                const selected = reminderLeadMinutes === mins;
                return (
                  <Pressable
                    key={mins}
                    onPress={() => setReminderLead(mins)}
                    accessibilityRole="button"
                    accessibilityState={{ selected }}
                    style={[
                      styles.leadPill,
                      selected && styles.leadPillSelected,
                    ]}
                  >
                    <Text
                      style={[
                        styles.leadText,
                        selected && styles.leadTextSelected,
                      ]}
                    >
                      {mins} min
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </Card>
        </View>

        {/* Data & Exports */}
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>data & exports</Text>
          <Card style={styles.card}>
            <SecondaryButton
              title={busyAction === 'csv' ? 'preparing csv...' : 'export attendance as CSV'}
              icon={FileSpreadsheet}
              loading={busyAction === 'csv'}
              onPress={handleExportCsv}
            />
            <SecondaryButton
              title={busyAction === 'pdf' ? 'generating pdf...' : 'export report as PDF'}
              icon={FileText}
              loading={busyAction === 'pdf'}
              onPress={handleExportPdf}
            />
            <View style={styles.twoCol}>
              <View style={styles.flex}>
                <SecondaryButton
                  title="backup"
                  icon={Download}
                  loading={busyAction === 'backup'}
                  onPress={handleBackup}
                />
              </View>
              <View style={styles.flex}>
                <SecondaryButton
                  title="restore"
                  icon={Upload}
                  loading={busyAction === 'restore'}
                  onPress={handleRestore}
                />
              </View>
            </View>
          </Card>
        </View>

        {/* Semester */}
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>semester</Text>
          <Card style={styles.card}>
            <Text style={styles.rowSub}>
              end of term? archive all active subjects while keeping their records safe.
            </Text>
            <SecondaryButton
              title="reset semester (archive all)"
              icon={Archive}
              onPress={handleSemesterReset}
            />
          </Card>
        </View>

        {/* Account */}
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>account</Text>
          <Pressable
            onPress={handleLogout}
            accessibilityRole="button"
            style={styles.logoutBtn}
          >
            <LogOut size={18} color={colors.text} strokeWidth={1.5} />
            <Text style={styles.logoutText}>log out</Text>
          </Pressable>
        </View>

        <Text style={styles.version}>attendance planner · v1.0.0</Text>
      </ScrollView>

      <Snackbar
        visible={snackVisible}
        message={snackMsg}
        onDismiss={() => setSnackVisible(false)}
        bottomOffset={spacing[4]}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: colors.background,
  },
  flex: {
    flex: 1,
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
  profileHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing[4],
    paddingTop: spacing[2],
  },
  avatarCircle: {
    width: 64,
    height: 64,
    borderRadius: radii.chip,
    backgroundColor: colors.primarySoft,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: {
    fontFamily: fontFamily.heading,
    fontSize: fontSize.sectionTitle,
    color: colors.primaryDeep,
  },
  profileInfo: {
    flex: 1,
    alignItems: 'flex-start',
  },
  nameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing[2],
    maxWidth: '100%',
  },
  editNameBtn: {
    width: 32,
    height: 32,
    borderRadius: radii.chip,
    backgroundColor: colors.surfaceTint,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  userName: {
    flexShrink: 1,
    fontFamily: fontFamily.heading,
    fontSize: fontSize.screenTitle,
    lineHeight: lineHeight.screenTitle,
    color: colors.text,
  },
  flexBtn: {
    flex: 1,
  },
  userEmail: {
    fontFamily: fontFamily.body,
    fontSize: fontSize.body,
    color: colors.textMuted,
  },
  section: {
    gap: spacing[3],
  },
  sectionTitle: {
    fontFamily: fontFamily.heading,
    fontSize: fontSize.sectionTitle,
    color: colors.text,
  },
  card: {
    padding: spacing[4],
    gap: spacing[3],
  },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing[3],
  },
  switchLabelWrap: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing[3],
  },
  iconBadge: {
    width: 36,
    height: 36,
    borderRadius: radii.button,
    backgroundColor: colors.surfaceTint,
    alignItems: 'center',
    justifyContent: 'center',
  },
  switchCopy: {
    flex: 1,
    gap: spacing[0.5],
  },
  rowTitle: {
    fontFamily: fontFamily.bodyBold,
    fontSize: fontSize.body,
    color: colors.text,
  },
  rowSub: {
    fontFamily: fontFamily.body,
    fontSize: fontSize.caption,
    lineHeight: lineHeight.caption,
    color: colors.textMuted,
  },
  divider: {
    height: 1,
    backgroundColor: colors.border,
  },
  leadRow: {
    flexDirection: 'row',
    gap: spacing[2],
  },
  leadPill: {
    flex: 1,
    minHeight: 44,
    borderRadius: radii.chip,
    backgroundColor: colors.surfaceTint,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  leadPillSelected: {
    backgroundColor: colors.primarySoft,
    borderColor: colors.primaryDeep,
  },
  leadText: {
    fontFamily: fontFamily.bodySemiBold,
    fontSize: fontSize.caption,
    color: colors.textMuted,
  },
  leadTextSelected: {
    color: colors.primaryDeep,
  },
  twoCol: {
    flexDirection: 'row',
    gap: spacing[3],
  },
  logoutBtn: {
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
  logoutText: {
    fontFamily: fontFamily.bodySemiBold,
    fontSize: fontSize.button,
    color: colors.text,
  },
  version: {
    fontFamily: fontFamily.body,
    fontSize: fontSize.caption,
    color: colors.textMuted,
    textAlign: 'left',
    marginTop: spacing[1],
  },
});
