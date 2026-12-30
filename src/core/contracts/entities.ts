import type {
  AttachmentKind,
  AttachmentMime,
  EpochMs,
  Id,
  LocalDate,
  Priority,
  WeekdayMask,
} from './primitives';

export interface Folder {
  id: Id;
  name: string;
  createdAt: EpochMs;
  updatedAt: EpochMs;
}
export interface Note {
  id: Id;
  folderId: Id | null;
  title: string;
  body: string;
  isPinned: boolean;
  archivedAt: EpochMs | null;
  createdAt: EpochMs;
  updatedAt: EpochMs;
  tagIds: Id[];
}
export interface NoteAttachment {
  id: Id;
  noteId: Id;
  kind: AttachmentKind;
  mimeType: AttachmentMime;
  fileName: string;
  byteSize: number;
  sha256: string;
  width: number | null;
  height: number | null;
  createdAt: EpochMs;
}
export interface Tag {
  id: Id;
  name: string;
  createdAt: EpochMs;
}
export interface Task {
  id: Id;
  title: string;
  details: string | null;
  priority: Priority;
  dueDate: LocalDate | null;
  completedAt: EpochMs | null;
  completedDate: LocalDate | null;
  createdAt: EpochMs;
  updatedAt: EpochMs;
}
export interface Habit {
  id: Id;
  name: string;
  description: string | null;
  startDate: LocalDate;
  archivedOn: LocalDate | null;
  createdAt: EpochMs;
  updatedAt: EpochMs;
}
export interface HabitScheduleVersion {
  habitId: Id;
  effectiveFrom: LocalDate;
  weekdays: WeekdayMask;
}
export interface HabitCheckin {
  habitId: Id;
  localDate: LocalDate;
  checkedAt: EpochMs;
}
export type PlannerKind = 'activity' | 'task';
export type PlannerRecurrence =
  | { type: 'none'; oneOffDate: LocalDate }
  | {
      type: 'weekly';
      weekdays: WeekdayMask;
      intervalWeeks: 1 | 2 | 3 | 4;
      anchorDate: LocalDate;
      endDate: LocalDate | null;
    };
export interface PlannerItem {
  id: Id;
  kind: PlannerKind;
  title: string;
  details: string | null;
  startMinute: number | null;
  durationMinutes: number | null;
  recurrence: PlannerRecurrence;
  createdAt: EpochMs;
  updatedAt: EpochMs;
}
export interface PlannerCompletion {
  itemId: Id;
  localDate: LocalDate;
  completedAt: EpochMs;
}
export interface PlannerException {
  itemId: Id;
  localDate: LocalDate;
}
