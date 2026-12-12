export type AttendanceStatus = 'present' | 'absent' | 'no_class';
export type ClassType = 'lecture' | 'lab' | 'tutorial';
export type Weekday = 0 | 1 | 2 | 3 | 4 | 5 | 6;

export interface Subject {
  id: number;
  clientId: string;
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
  archived: boolean;
  createdAt: string;
  updatedAt: number;
  deletedAt: number | null;
}

export interface ClassSlot {
  id: number;
  clientId: string;
  subjectId: number;
  subjectClientId: string;
  weekday: Weekday;
  startTime: string;
  endTime: string;
  updatedAt: number;
  deletedAt: number | null;
}

export interface AttendanceRecord {
  id: number;
  clientId: string;
  slotId: number | null;
  slotClientId: string | null;
  subjectId: number;
  subjectClientId: string;
  date: string;
  status: AttendanceStatus;
  isExtra: boolean;
  note: string;
  updatedAt: number;
  deletedAt: number | null;
}

export interface Holiday {
  id: number;
  clientId: string;
  date: string;
  reason: string;
  updatedAt: number;
  deletedAt: number | null;
}

export interface SubjectWithStats extends Subject {
  present: number;
  absent: number;
  noClass: number;
  percentage: number | null;
  slots: ClassSlot[];
}

export interface DayClass {
  slot: ClassSlot;
  subject: Subject;
  record: AttendanceRecord | null;
  isExtra: boolean;
}

export interface User {
  id: string;
  name: string;
  email: string;
  token: string;
}
