import { z } from 'zod';

export type Id = string;
export type EpochMs = number;
export type LocalDate = string;
export type WeekdayMask = number;
export type Priority = 0 | 1 | 2;
export type WeekStart = 'mon' | 'sun' | 'sat';
export type AttachmentKind = 'image' | 'pdf';
export type AttachmentMime = 'image/jpeg' | 'image/png' | 'image/webp' | 'application/pdf';

export const MAX_ATTACHMENT_BYTES = 25 * 1024 * 1024;
export const MAX_ATTACHMENTS_PER_NOTE = 50;
export const MAX_BACKUP_FILE_BYTES = 512 * 1024 * 1024;

function isCalendarDate(s: string): boolean {
  const [y, m, d] = s.split('-').map(Number) as [number, number, number];
  if (m < 1 || m > 12 || d < 1) return false;
  const leap = (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
  const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  return d <= (days[m - 1] ?? 0);
}

export const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
export const IdSchema = z.string().regex(UUID_PATTERN);
export const EpochMsSchema = z.number().int().nonnegative();
export const LocalDateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine(isCalendarDate);
export const WeekdayMaskSchema = z.number().int().min(1).max(127);
export const PrioritySchema = z.union([z.literal(0), z.literal(1), z.literal(2)]);
export const AttachmentKindSchema = z.enum(['image', 'pdf']);
export const AttachmentMimeSchema = z.enum(['image/jpeg', 'image/png', 'image/webp', 'application/pdf']);
export const Sha256HexSchema = z.string().regex(/^[0-9a-f]{64}$/);
export const DateRangeSchema = z
  .object({ from: LocalDateSchema, to: LocalDateSchema })
  .refine((r) => r.from <= r.to);
