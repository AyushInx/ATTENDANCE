import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useSubjectsStore } from '../../src/store';
import { colors, fontFamily, fontSize, spacing } from '../../src/theme';
import { SubjectForm, type SubjectFormSubmitData } from '../../src/components/SubjectForm';
import { SecondaryButton } from '../../src/components/ui/Button';

export default function EditSubjectScreen() {
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id?: string }>();
  const subjectId = Number(id);

  const subject = useSubjectsStore((s) => s.getSubjectById(subjectId));
  const updateSubject = useSubjectsStore((s) => s.updateSubject);
  const updateSlots = useSubjectsStore((s) => s.updateSlots);

  if (!subject) {
    return (
      <SafeAreaView style={styles.missing}>
        <View style={styles.missingInner}>
          <Text style={styles.missingTitle}>subject not found</Text>
          <SecondaryButton title="go back" onPress={() => router.back()} />
        </View>
      </SafeAreaView>
    );
  }

  const handleSubmit = (data: SubjectFormSubmitData) => {
    updateSubject(subject.id, {
      name: data.name,
      color: data.color,
      colorTint: data.colorTint,
      teacher: data.teacher,
      room: data.room,
      target: data.target,
      type: data.type,
      initialPresent: data.initialPresent,
      initialAbsent: data.initialAbsent,
      startDate: data.startDate,
    });
    updateSlots(subject.id, data.slots);
    router.back();
  };

  return (
    <SubjectForm mode="edit" initialSubject={subject} onSubmit={handleSubmit} />
  );
}

const styles = StyleSheet.create({
  missing: {
    flex: 1,
    backgroundColor: colors.background,
    justifyContent: 'center',
    padding: spacing[6],
  },
  missingInner: {
    alignItems: 'center',
    gap: spacing[4],
  },
  missingTitle: {
    fontFamily: fontFamily.heading,
    fontSize: fontSize.sectionTitle,
    color: colors.text,
  },
});
