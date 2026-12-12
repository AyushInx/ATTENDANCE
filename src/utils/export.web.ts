/**
 * Web export (CSV, PDF/print, JSON backup & restore) utilities.
 */

import { z } from 'zod';
import type { SubjectWithStats } from '../types';
import {
  exportAllData,
  getRecordsForSubject,
  restoreAllData,
  type DatabaseBackupPayload,
} from '../db/queries';
import { colors } from '../theme/colors';
import { toDateString } from './date';
import { attendanceGuidance, calcPercentage } from './percentage';

const backupSchema = z.object({
  version: z.number(),
  exportedAt: z.string(),
  subjects: z.array(
    z.object({
      id: z.number(),
      clientId: z.string().nullable().optional(),
      name: z.string(),
      color: z.string(),
      colorTint: z.string(),
      teacher: z.string(),
      room: z.string(),
      target: z.number(),
      type: z.enum(['lecture', 'lab', 'tutorial']),
      initialPresent: z.number(),
      initialAbsent: z.number(),
      startDate: z.string().nullable(),
      archived: z.boolean(),
      createdAt: z.string(),
      updatedAt: z.number().nullable().optional(),
      deletedAt: z.number().nullable().optional(),
    })
  ),
  classSlots: z.array(
    z.object({
      id: z.number(),
      clientId: z.string().nullable().optional(),
      subjectId: z.number(),
      subjectClientId: z.string().nullable().optional(),
      weekday: z.number(),
      startTime: z.string(),
      endTime: z.string(),
      updatedAt: z.number().nullable().optional(),
      deletedAt: z.number().nullable().optional(),
    })
  ),
  attendanceRecords: z.array(
    z.object({
      id: z.number(),
      clientId: z.string().nullable().optional(),
      slotId: z.number().nullable(),
      slotClientId: z.string().nullable().optional(),
      subjectId: z.number(),
      subjectClientId: z.string().nullable().optional(),
      date: z.string(),
      status: z.enum(['present', 'absent', 'no_class']),
      isExtra: z.boolean(),
      note: z.string(),
      updatedAt: z.number().nullable().optional(),
      deletedAt: z.number().nullable().optional(),
    })
  ),
  holidays: z.array(
    z.object({
      id: z.number(),
      clientId: z.string().nullable().optional(),
      date: z.string(),
      reason: z.string(),
      updatedAt: z.number().nullable().optional(),
      deletedAt: z.number().nullable().optional(),
    })
  ),
});

function escapeCsvCell(value: string): string {
  return `"${value.replace(/"/g, '""')}"`;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function triggerBrowserDownload(
  content: string,
  filename: string,
  mimeType: string
): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function generateAttendanceCsv(subjects: SubjectWithStats[]): string {
  const lines: string[] = [];
  lines.push('Subject,Type,Date,Status,Extra Class,Note');

  for (const subject of subjects) {
    const records = getRecordsForSubject(subject.id);
    if (records.length === 0) {
      lines.push(
        `${escapeCsvCell(subject.name)},${escapeCsvCell(subject.type)},"—","No records","",""`
      );
      continue;
    }
    for (const record of records) {
      lines.push(
        [
          escapeCsvCell(subject.name),
          escapeCsvCell(subject.type),
          escapeCsvCell(record.date),
          escapeCsvCell(record.status),
          escapeCsvCell(record.isExtra ? 'Yes' : 'No'),
          escapeCsvCell(record.note),
        ].join(',')
      );
    }
  }
  return lines.join('\n');
}

export function generateSummaryCsv(subjects: SubjectWithStats[]): string {
  const lines: string[] = [];
  lines.push(
    'Subject,Type,Target %,Present,Absent,No Class,Initial Present,Initial Absent,Attendance %'
  );
  for (const subject of subjects) {
    const pct = subject.percentage !== null ? subject.percentage.toFixed(1) : 'N/A';
    lines.push(
      [
        escapeCsvCell(subject.name),
        escapeCsvCell(subject.type),
        subject.target,
        subject.present,
        subject.absent,
        subject.noClass,
        subject.initialPresent,
        subject.initialAbsent,
        pct,
      ].join(',')
    );
  }
  return lines.join('\n');
}

export async function exportAttendanceCsvFile(
  subjects: SubjectWithStats[]
): Promise<void> {
  const fullCsv = `${generateSummaryCsv(subjects)}\n\n${generateAttendanceCsv(subjects)}`;
  triggerBrowserDownload(
    fullCsv,
    `attendance-${toDateString(new Date())}.csv`,
    'text/csv;charset=utf-8;'
  );
}

export async function exportAttendancePdfFile(
  subjects: SubjectWithStats[],
  studentName?: string
): Promise<void> {
  const totals = subjects.reduce(
    (acc, s) => ({
      initialPresent: acc.initialPresent + s.initialPresent,
      initialAbsent: acc.initialAbsent + s.initialAbsent,
      present: acc.present + s.present,
      absent: acc.absent + s.absent,
    }),
    { initialPresent: 0, initialAbsent: 0, present: 0, absent: 0 }
  );
  const overall = calcPercentage(totals);

  const rowsHtml = subjects
    .map((s) => {
      const pct = s.percentage !== null ? `${s.percentage.toFixed(1)}%` : '—';
      const totalAttended = s.initialPresent + s.present;
      const totalHeld =
        s.initialPresent + s.initialAbsent + s.present + s.absent;
      const guide = attendanceGuidance(
        {
          initialPresent: s.initialPresent,
          initialAbsent: s.initialAbsent,
          present: s.present,
          absent: s.absent,
        },
        s.target
      );
      return `<tr>
        <td><strong>${escapeHtml(s.name)}</strong> (${escapeHtml(s.type)})</td>
        <td>${totalAttended} / ${totalHeld}</td>
        <td>${s.target}%</td>
        <td><strong>${pct}</strong></td>
        <td>${escapeHtml(guide)}</td>
      </tr>`;
    })
    .join('');

  const html = `<!DOCTYPE html><html><head><meta charset="utf-8" /><title>Attendance Report</title>
    <style>
      body { font-family: sans-serif; background: ${colors.background}; color: ${colors.text}; padding: 32px; }
      table { width: 100%; border-collapse: collapse; margin-top: 20px; background: ${colors.surface}; }
      th, td { padding: 10px 12px; border-bottom: 1px solid ${colors.border}; text-align: left; }
      th { background: ${colors.lilacMist}; }
    </style></head>
    <body>
      <h1>attendance report</h1>
      <p>${studentName ? `${escapeHtml(studentName)} · ` : ''}${toDateString(new Date())} · overall: ${
        overall !== null ? `${overall.toFixed(1)}%` : '—'
      }</p>
      <table><thead><tr><th>subject</th><th>attended</th><th>target</th><th>%</th><th>guidance</th></tr></thead>
      <tbody>${rowsHtml}</tbody></table>
    </body></html>`;

  const win = window.open('', '_blank');
  if (win) {
    win.document.write(html);
    win.document.close();
    win.print();
  }
}

export async function exportBackupJsonFile(): Promise<void> {
  const payload = exportAllData();
  triggerBrowserDownload(
    JSON.stringify(payload, null, 2),
    `attendance-backup-${toDateString(new Date())}.json`,
    'application/json'
  );
}

export async function pickAndRestoreBackupFile(): Promise<boolean> {
  return new Promise((resolve, reject) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.json,application/json';
    input.onchange = async () => {
      const file = input.files?.[0];
      if (!file) {
        resolve(false);
        return;
      }
      try {
        const text = await file.text();
        const validated = backupSchema.parse(
          JSON.parse(text)
        ) as DatabaseBackupPayload;
        restoreAllData(validated, { enqueueOutbox: true });
        resolve(true);
      } catch (err) {
        reject(err);
      }
    };
    input.click();
  });
}
