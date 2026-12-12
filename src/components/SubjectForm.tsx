import React, { useState } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Animated, { Easing, FadeInDown } from 'react-native-reanimated';
import { useRouter } from 'expo-router';
import {
  ArrowLeft,
  BookOpen,
  Calendar,
  Check,
  Clock,
  MapPin,
  Plus,
  Target,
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
  subjectColors,
} from '../theme';
import type { ClassType, SubjectWithStats, Weekday } from '../types';
import { formatTime, getWeekdayShort, toDateString } from '../utils/date';
import { Input } from './ui/Input';
import { PrimaryButton } from './ui/Button';
import { Card } from './ui/Card';

export interface SlotDraft {
  weekday: Weekday;
  startTime: string;
  endTime: string;
}

export interface SubjectFormSubmitData {
  name: string;
  color: string;
  colorTint: string;
  teacher: string;
  room: string;
  target: number;
  type: ClassType;
  initialPresent: number;
  initialAbsent: number;
  startDate: string | null;
  slots: SlotDraft[];
}

interface SubjectFormProps {
  mode: 'add' | 'edit';
  initialSubject?: SubjectWithStats;
  onSubmit: (data: SubjectFormSubmitData) => void;
}

const CLASS_TYPES: ClassType[] = ['lecture', 'lab', 'tutorial'];
const WEEKDAYS: Weekday[] = [1, 2, 3, 4, 5, 6, 0];

function parseNonNegativeInt(raw: string): number {
  const n = parseInt(raw.replace(/[^0-9]/g, ''), 10);
  return Number.isFinite(n) && n >= 0 ? n : 0;
}

function isValidTime(val: string): boolean {
  return /^([01]\d|2[0-3]):([0-5]\d)$/.test(val.trim());
}

function isValidDateString(val: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(val)) return false;
  const [y, m, d] = val.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  return dt.getFullYear() === y && dt.getMonth() === m - 1 && dt.getDate() === d;
}

export function SubjectForm({
  mode,
  initialSubject,
  onSubmit,
}: SubjectFormProps) {
  const router = useRouter();

  const initialHeld = initialSubject
    ? initialSubject.initialPresent + initialSubject.initialAbsent
    : 0;

  const [name, setName] = useState(initialSubject?.name ?? '');
  const [teacher, setTeacher] = useState(initialSubject?.teacher ?? '');
  const [room, setRoom] = useState(initialSubject?.room ?? '');
  const [targetText, setTargetText] = useState(
    String(initialSubject?.target ?? 75)
  );
  const [type, setType] = useState<ClassType>(initialSubject?.type ?? 'lecture');
  const [selectedColor, setSelectedColor] = useState(
    subjectColors.find((c) => c.color === initialSubject?.color) ??
      subjectColors[0]
  );

  // Offset section state
  const [heldText, setHeldText] = useState(String(initialHeld));
  const [presentText, setPresentText] = useState(
    String(initialSubject?.initialPresent ?? 0)
  );
  const [absentText, setAbsentText] = useState(
    String(initialSubject?.initialAbsent ?? 0)
  );
  const [startDateText, setStartDateText] = useState(
    initialSubject?.startDate ?? ''
  );

  // Schedule slots state
  const [slots, setSlots] = useState<SlotDraft[]>(
    initialSubject?.slots.map((s) => ({
      weekday: s.weekday,
      startTime: s.startTime,
      endTime: s.endTime,
    })) ?? []
  );
  const [newWeekday, setNewWeekday] = useState<Weekday>(1);
  const [newStartTime, setNewStartTime] = useState('09:00');
  const [newEndTime, setNewEndTime] = useState('10:00');
  const [slotError, setSlotError] = useState('');

  // Form field errors
  const [errors, setErrors] = useState<{
    name?: string;
    target?: string;
    offset?: string;
    startDate?: string;
  }>({});

  const heldNum = parseNonNegativeInt(heldText);
  const presentNum = parseNonNegativeInt(presentText);
  const absentNum = parseNonNegativeInt(absentText);
  const remainingUnmarked = Math.max(0, heldNum - (presentNum + absentNum));
  const offsetExceeded = presentNum + absentNum > heldNum;

  const handleAddSlot = () => {
    const start = newStartTime.trim();
    const end = newEndTime.trim();

    if (!isValidTime(start) || !isValidTime(end)) {
      setSlotError('use 24h HH:mm format, e.g. 09:00 and 10:00');
      return;
    }
    if (start >= end) {
      setSlotError('end time must be after start time');
      return;
    }

    setSlots((prev) => [
      ...prev,
      { weekday: newWeekday, startTime: start, endTime: end },
    ]);
    setSlotError('');
  };

  const handleRemoveSlot = (index: number) => {
    setSlots((prev) => prev.filter((_, idx) => idx !== index));
  };

  const handleSave = () => {
    const nextErrors: typeof errors = {};

    if (!name.trim()) {
      nextErrors.name = 'please enter a subject name';
    }

    const parsedTarget = Number(targetText);
    if (!Number.isFinite(parsedTarget) || parsedTarget < 0 || parsedTarget > 100) {
      nextErrors.target = 'target must be between 0 and 100';
    }

    if (presentNum + absentNum > heldNum) {
      nextErrors.offset = 'already present + already absent cannot exceed classes held';
    }

    const trimmedDate = startDateText.trim();
    if (trimmedDate.length > 0 && !isValidDateString(trimmedDate)) {
      nextErrors.startDate = 'use YYYY-MM-DD format, e.g. 2026-08-01';
    }

    if (Object.keys(nextErrors).length > 0) {
      setErrors(nextErrors);
      return;
    }

    onSubmit({
      name: name.trim(),
      color: selectedColor.color,
      colorTint: selectedColor.tint,
      teacher: teacher.trim(),
      room: room.trim(),
      target: parsedTarget,
      type,
      initialPresent: presentNum,
      initialAbsent: absentNum,
      startDate: trimmedDate.length > 0 ? trimmedDate : null,
      slots,
    });
  };

  return (
    <SafeAreaView style={styles.safeArea} edges={['top', 'bottom']}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={styles.flex}
      >
        <ScrollView
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          <Animated.View
            entering={FadeInDown.duration(220).easing(Easing.out(Easing.cubic))}
            style={styles.header}
          >
            <Pressable
              onPress={() => router.back()}
              accessibilityRole="button"
              accessibilityLabel="go back"
              style={styles.backButton}
            >
              <ArrowLeft size={20} color={colors.text} strokeWidth={1.5} />
            </Pressable>
            <View style={styles.headerText}>
              <Text style={styles.screenTitle}>
                {mode === 'add' ? 'add a subject' : 'edit subject'}
              </Text>
              <Text style={styles.screenSubtitle}>
                {mode === 'add'
                  ? 'set your target, any past classes, and weekly slots'
                  : 'update details, offset counts, or weekly timings'}
              </Text>
            </View>
          </Animated.View>

          {/* Basic Info */}
          <Card style={styles.sectionCard}>
            <Text style={styles.sectionTitle}>details</Text>

            <Input
              label="subject name"
              value={name}
              onChangeText={(text) => {
                setName(text);
                if (errors.name) setErrors((e) => ({ ...e, name: undefined }));
              }}
              icon={BookOpen}
              error={errors.name}
            />

            <Input
              label="teacher (optional)"
              value={teacher}
              onChangeText={setTeacher}
              icon={User}
            />

            <View style={styles.twoCol}>
              <View style={styles.col}>
                <Input
                  label="room (optional)"
                  value={room}
                  onChangeText={setRoom}
                  icon={MapPin}
                />
              </View>
              <View style={styles.col}>
                <Input
                  label="target %"
                  value={targetText}
                  onChangeText={(text) => {
                    setTargetText(text.replace(/[^0-9.]/g, ''));
                    if (errors.target) {
                      setErrors((e) => ({ ...e, target: undefined }));
                    }
                  }}
                  keyboardType="numeric"
                  icon={Target}
                  error={errors.target}
                />
              </View>
            </View>

            <Text style={styles.fieldLabel}>class type</Text>
            <View style={styles.chipRow}>
              {CLASS_TYPES.map((item) => {
                const selected = type === item;
                return (
                  <Pressable
                    key={item}
                    onPress={() => setType(item)}
                    accessibilityRole="button"
                    accessibilityState={{ selected }}
                    style={[
                      styles.typePill,
                      selected && styles.typePillSelected,
                    ]}
                  >
                    <Text
                      style={[
                        styles.typePillText,
                        selected && styles.typePillTextSelected,
                      ]}
                    >
                      {item}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            <Text style={styles.fieldLabel}>color palette</Text>
            <View style={styles.paletteRow}>
              {subjectColors.map((swatch) => {
                const selected = selectedColor.name === swatch.name;
                return (
                  <Pressable
                    key={swatch.name}
                    onPress={() => setSelectedColor(swatch)}
                    accessibilityRole="button"
                    accessibilityLabel={`color ${swatch.name}`}
                    accessibilityState={{ selected }}
                    style={[
                      styles.swatchOuter,
                      selected && {
                        borderColor: colors.primaryDeep,
                        backgroundColor: swatch.tint,
                      },
                    ]}
                  >
                    <View
                      style={[styles.swatchDot, { backgroundColor: swatch.color }]}
                    >
                      {selected ? (
                        <Check size={14} color={colors.surface} strokeWidth={2} />
                      ) : null}
                    </View>
                  </Pressable>
                );
              })}
            </View>
          </Card>

          {/* Offset Section */}
          <Card style={styles.sectionCard}>
            <View style={styles.offsetHeader}>
              <Text style={styles.sectionTitle}>already attended classes?</Text>
              <Text style={styles.helperCaption}>
                joining mid-semester? enter classes held before today so your percentage stays accurate.
              </Text>
            </View>

            <View style={styles.threeCol}>
              <View style={styles.col}>
                <Text style={styles.miniLabel}>classes held</Text>
                <TextInput
                  value={heldText}
                  onChangeText={(text) => {
                    setHeldText(text.replace(/[^0-9]/g, ''));
                    setErrors((e) => ({ ...e, offset: undefined }));
                  }}
                  keyboardType="number-pad"
                  style={styles.numInput}
                  accessibilityLabel="classes already held"
                />
              </View>
              <View style={styles.col}>
                <Text style={styles.miniLabel}>already present</Text>
                <TextInput
                  value={presentText}
                  onChangeText={(text) => {
                    setPresentText(text.replace(/[^0-9]/g, ''));
                    setErrors((e) => ({ ...e, offset: undefined }));
                  }}
                  keyboardType="number-pad"
                  style={styles.numInput}
                  accessibilityLabel="already present"
                />
              </View>
              <View style={styles.col}>
                <Text style={styles.miniLabel}>already absent</Text>
                <TextInput
                  value={absentText}
                  onChangeText={(text) => {
                    setAbsentText(text.replace(/[^0-9]/g, ''));
                    setErrors((e) => ({ ...e, offset: undefined }));
                  }}
                  keyboardType="number-pad"
                  style={styles.numInput}
                  accessibilityLabel="already absent"
                />
              </View>
            </View>

            {offsetExceeded || errors.offset ? (
              <Text style={styles.errorText}>
                {errors.offset ||
                  'already present + already absent cannot exceed classes held'}
              </Text>
            ) : heldNum > 0 && remainingUnmarked > 0 ? (
              <View style={styles.offsetHelperRow}>
                <Text style={styles.helperCaption}>
                  {remainingUnmarked} of {heldNum} held left as uncounted
                </Text>
                <Pressable
                  onPress={() =>
                    setAbsentText(String(Math.max(0, heldNum - presentNum)))
                  }
                  accessibilityRole="button"
                  style={styles.autoFillPill}
                >
                  <Text style={styles.autoFillText}>fill absent ({Math.max(0, heldNum - presentNum)})</Text>
                </Pressable>
              </View>
            ) : null}

            <View style={styles.startDateRow}>
              <View style={styles.flex}>
                <Input
                  label="start date (optional, YYYY-MM-DD)"
                  value={startDateText}
                  onChangeText={(text) => {
                    setStartDateText(text);
                    if (errors.startDate) {
                      setErrors((e) => ({ ...e, startDate: undefined }));
                    }
                  }}
                  icon={Calendar}
                  error={errors.startDate}
                />
              </View>
              <Pressable
                onPress={() => setStartDateText(toDateString(new Date()))}
                accessibilityRole="button"
                style={styles.todayBtn}
              >
                <Text style={styles.todayBtnText}>today</Text>
              </Pressable>
            </View>
          </Card>

          {/* Routine Slots Section */}
          <Card style={styles.sectionCard}>
            <Text style={styles.sectionTitle}>weekly class slots</Text>
            <Text style={styles.helperCaption}>
              add one or more weekly slots to show on Today and schedule reminders
            </Text>

            <View style={styles.weekdayRow}>
              {WEEKDAYS.map((day) => {
                const selected = newWeekday === day;
                return (
                  <Pressable
                    key={day}
                    onPress={() => setNewWeekday(day)}
                    accessibilityRole="button"
                    accessibilityState={{ selected }}
                    style={[
                      styles.weekdayChip,
                      selected && styles.weekdayChipSelected,
                    ]}
                  >
                    <Text
                      style={[
                        styles.weekdayText,
                        selected && styles.weekdayTextSelected,
                      ]}
                    >
                      {getWeekdayShort(day).toLowerCase()}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            <View style={styles.slotTimeRow}>
              <View style={styles.col}>
                <Text style={styles.miniLabel}>start (24h)</Text>
                <TextInput
                  value={newStartTime}
                  onChangeText={(t) => {
                    setNewStartTime(t);
                    setSlotError('');
                  }}
                  placeholder="09:00"
                  placeholderTextColor={colors.textMuted}
                  keyboardType="numbers-and-punctuation"
                  maxLength={5}
                  style={styles.numInput}
                />
              </View>
              <View style={styles.col}>
                <Text style={styles.miniLabel}>end (24h)</Text>
                <TextInput
                  value={newEndTime}
                  onChangeText={(t) => {
                    setNewEndTime(t);
                    setSlotError('');
                  }}
                  placeholder="10:00"
                  placeholderTextColor={colors.textMuted}
                  keyboardType="numbers-and-punctuation"
                  maxLength={5}
                  style={styles.numInput}
                />
              </View>
              <Pressable
                onPress={handleAddSlot}
                accessibilityRole="button"
                accessibilityLabel="add slot"
                style={styles.addSlotBtn}
              >
                <Plus size={18} color={colors.surface} strokeWidth={1.5} />
                <Text style={styles.addSlotText}>add</Text>
              </Pressable>
            </View>

            {slotError ? <Text style={styles.errorText}>{slotError}</Text> : null}

            {slots.length > 0 ? (
              <View style={styles.slotList}>
                {slots.map((slot, index) => (
                  <View
                    key={`${slot.weekday}-${slot.startTime}-${index}`}
                    style={[
                      styles.slotItem,
                      { backgroundColor: selectedColor.tint },
                    ]}
                  >
                    <View style={styles.slotItemLeft}>
                      <Clock size={14} color={colors.text} strokeWidth={1.5} />
                      <Text style={styles.slotItemText}>
                        {getWeekdayShort(slot.weekday).toLowerCase()} ·{' '}
                        {formatTime(slot.startTime)} – {formatTime(slot.endTime)}
                      </Text>
                    </View>
                    <Pressable
                      onPress={() => handleRemoveSlot(index)}
                      accessibilityRole="button"
                      accessibilityLabel="remove slot"
                      style={styles.removeSlotBtn}
                    >
                      <Trash2 size={15} color={colors.textMuted} strokeWidth={1.5} />
                    </Pressable>
                  </View>
                ))}
              </View>
            ) : (
              <Text style={styles.helperCaption}>no weekly slots added yet</Text>
            )}
          </Card>

          <PrimaryButton
            title={mode === 'add' ? 'save subject' : 'save changes'}
            onPress={handleSave}
            style={styles.saveBtn}
          />
        </ScrollView>
      </KeyboardAvoidingView>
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
  scrollContent: {
    paddingHorizontal: spacing[5],
    paddingTop: spacing[3],
    paddingBottom: spacing[12],
    gap: spacing[4],
  },
  header: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing[3],
    marginBottom: spacing[1],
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
  headerText: {
    flex: 1,
  },
  screenTitle: {
    fontFamily: fontFamily.heading,
    fontSize: fontSize.screenTitle,
    lineHeight: lineHeight.screenTitle,
    color: colors.text,
  },
  screenSubtitle: {
    fontFamily: fontFamily.body,
    fontSize: fontSize.bodySmall,
    color: colors.textMuted,
    marginTop: spacing[0.5],
  },
  sectionCard: {
    padding: spacing[5],
    gap: spacing[3],
  },
  sectionTitle: {
    fontFamily: fontFamily.heading,
    fontSize: fontSize.sectionTitle,
    color: colors.text,
  },
  fieldLabel: {
    fontFamily: fontFamily.bodySemiBold,
    fontSize: fontSize.caption,
    color: colors.textMuted,
    marginTop: spacing[1],
  },
  twoCol: {
    flexDirection: 'row',
    gap: spacing[3],
  },
  threeCol: {
    flexDirection: 'row',
    gap: spacing[2],
  },
  col: {
    flex: 1,
    gap: spacing[1],
  },
  chipRow: {
    flexDirection: 'row',
    gap: spacing[2],
    flexWrap: 'wrap',
  },
  typePill: {
    minHeight: 44,
    paddingHorizontal: spacing[4],
    borderRadius: radii.chip,
    backgroundColor: colors.surfaceTint,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  typePillSelected: {
    backgroundColor: colors.primarySoft,
    borderColor: colors.primaryDeep,
  },
  typePillText: {
    fontFamily: fontFamily.bodySemiBold,
    fontSize: fontSize.bodySmall,
    color: colors.textMuted,
  },
  typePillTextSelected: {
    color: colors.primaryDeep,
  },
  paletteRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing[2],
  },
  swatchOuter: {
    width: 44,
    height: 44,
    borderRadius: radii.chip,
    borderWidth: 2,
    borderColor: 'transparent',
    alignItems: 'center',
    justifyContent: 'center',
  },
  swatchDot: {
    width: 32,
    height: 32,
    borderRadius: radii.chip,
    alignItems: 'center',
    justifyContent: 'center',
  },
  offsetHeader: {
    gap: spacing[1],
  },
  helperCaption: {
    fontFamily: fontFamily.body,
    fontSize: fontSize.caption,
    lineHeight: lineHeight.caption,
    color: colors.textMuted,
  },
  miniLabel: {
    fontFamily: fontFamily.bodySemiBold,
    fontSize: fontSize.caption,
    color: colors.textMuted,
  },
  numInput: {
    minHeight: 48,
    backgroundColor: colors.surfaceTint,
    borderRadius: radii.input,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: spacing[3],
    fontFamily: fontFamily.bodyBold,
    fontSize: fontSize.body,
    color: colors.text,
  },
  offsetHelperRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: spacing[2],
  },
  autoFillPill: {
    minHeight: 36,
    paddingHorizontal: spacing[3],
    borderRadius: radii.chip,
    backgroundColor: colors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  autoFillText: {
    fontFamily: fontFamily.bodySemiBold,
    fontSize: fontSize.caption,
    color: colors.primaryDeep,
  },
  startDateRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing[2],
    marginTop: spacing[1],
  },
  todayBtn: {
    minHeight: 56,
    paddingHorizontal: spacing[4],
    borderRadius: radii.input,
    backgroundColor: colors.surfaceTint,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  todayBtnText: {
    fontFamily: fontFamily.bodySemiBold,
    fontSize: fontSize.caption,
    color: colors.primaryDeep,
  },
  weekdayRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing[1],
  },
  weekdayChip: {
    minWidth: 44,
    minHeight: 44,
    paddingHorizontal: spacing[2],
    borderRadius: radii.chip,
    backgroundColor: colors.surfaceTint,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  weekdayChipSelected: {
    backgroundColor: colors.primarySoft,
    borderColor: colors.primaryDeep,
  },
  weekdayText: {
    fontFamily: fontFamily.bodySemiBold,
    fontSize: fontSize.caption,
    color: colors.textMuted,
  },
  weekdayTextSelected: {
    color: colors.primaryDeep,
  },
  slotTimeRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: spacing[2],
  },
  addSlotBtn: {
    minHeight: 48,
    paddingHorizontal: spacing[4],
    borderRadius: radii.button,
    backgroundColor: colors.primaryDeep,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing[1],
  },
  addSlotText: {
    fontFamily: fontFamily.bodySemiBold,
    fontSize: fontSize.bodySmall,
    color: colors.surface,
  },
  slotList: {
    gap: spacing[2],
    marginTop: spacing[1],
  },
  slotItem: {
    minHeight: 44,
    borderRadius: radii.button,
    paddingHorizontal: spacing[3],
    paddingVertical: spacing[2],
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderWidth: 1,
    borderColor: colors.border,
  },
  slotItemLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing[2],
  },
  slotItemText: {
    fontFamily: fontFamily.bodySemiBold,
    fontSize: fontSize.bodySmall,
    color: colors.text,
  },
  removeSlotBtn: {
    minWidth: 44,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  errorText: {
    fontFamily: fontFamily.body,
    fontSize: fontSize.caption,
    color: colors.absent,
  },
  saveBtn: {
    marginTop: spacing[2],
  },
});
