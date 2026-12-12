import React from 'react';
import { useRouter } from 'expo-router';
import { useSubjectsStore } from '../../src/store';
import { SubjectForm, type SubjectFormSubmitData } from '../../src/components/SubjectForm';

export default function AddSubjectScreen() {
  const router = useRouter();
  const addSubject = useSubjectsStore((s) => s.addSubject);

  const handleSubmit = (data: SubjectFormSubmitData) => {
    addSubject(data);
    router.back();
  };

  return <SubjectForm mode="add" onSubmit={handleSubmit} />;
}
