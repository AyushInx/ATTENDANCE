/**
 * Export (CSV, PDF) and backup/restore utilities using SDK 58 Expo APIs.
 */

import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import * as Print from 'expo-print';
import * as DocumentPicker from 'expo-document-picker';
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
  const escaped = value.replace(/"/g, '""');
  return `"${escaped}"`;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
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
  const summaryCsv = generateSummaryCsv(subjects);
  const detailCsv = generateAttendanceCsv(subjects);
  const fullCsv = `${summaryCsv}\n\n${detailCsv}`;

  const filename = `attendance-${toDateString(new Date())}.csv`;
  const file = new File(Paths.cache, filename);
  if (file.exists) {
    file.delete();
  }
  file.create({ overwrite: true });
  await file.write(fullCsv);

  const canShare = await Sharing.isAvailableAsync();
  if (!canShare) {
    throw new Error('sharing is not available on this device');
  }
  await Sharing.shareAsync(file.uri, {
    mimeType: 'text/csv',
    dialogTitle: 'Export Attendance CSV',
    UTI: 'public.comma-separated-values-text',
  });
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
      return `
        <tr>
          <td>
            <span class="dot" style="background:${escapeHtml(s.color)}"></span>
            <strong>${escapeHtml(s.name)}</strong>
            <div class="muted">${escapeHtml(s.type)}${s.teacher ? ` · ${escapeHtml(s.teacher)}` : ''}</div>
          </td>
          <td>${totalAttended} / ${totalHeld}</td>
          <td>${s.target}%</td>
          <td><strong>${pct}</strong></td>
          <td class="muted">${escapeHtml(guide)}</td>
        </tr>
      `;
    })
    .join('');

  const html = `
    <!DOCTYPE html>
    <html>
      <head>
        <meta charset="utf-8" />
        <style>
          body {
            font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
            background: ${colors.background};
            color: ${colors.text};
            padding: 32px;
          }
          .header {
            border-bottom: 1px solid ${colors.border};
            padding-bottom: 16px;
            margin-bottom: 24px;
          }
          h1 {
            margin: 0 0 6px 0;
            font-size: 26px;
            color: ${colors.text};
          }
          .subtitle {
            color: ${colors.textMuted};
            font-size: 13px;
          }
          .summary-box {
            background: ${colors.surfaceTint};
            border: 1px solid ${colors.border};
            border-radius: 16px;
            padding: 16px 20px;
            margin-bottom: 24px;
          }
          .overall-num {
            font-size: 28px;
            font-weight: 700;
            color: ${colors.primaryDeep};
          }
          table {
            width: 100%;
            border-collapse: collapse;
            background: ${colors.surface};
            border-radius: 14px;
            overflow: hidden;
          }
          th, td {
            padding: 12px 14px;
            text-align: left;
            border-bottom: 1px solid ${colors.border};
            font-size: 13px;
          }
          th {
            background: ${colors.lilacMist};
            color: ${colors.text};
            font-weight: 600;
          }
          .muted {
            color: ${colors.textMuted};
            font-size: 11px;
          }
          .dot {
            display: inline-block;
            width: 8px;
            height: 8px;
            border-radius: 999px;
            margin-right: 6px;
          }
        </style>
      </head>
      <body>
        <div class="header">
          <h1>attendance report</h1>
          <div class="subtitle">
            ${studentName ? `${escapeHtml(studentName)} · ` : ''}generated on ${toDateString(new Date())}
          </div>
        </div>
        <div class="summary-box">
          <div class="subtitle">overall attendance</div>
          <div class="overall-num">${overall !== null ? `${overall.toFixed(1)}%` : '—'}</div>
        </div>
        <table>
          <thead>
            <tr>
              <th>subject</th>
              <th>attended</th>
              <th>target</th>
              <th>percentage</th>
              <th>guidance</th>
            </tr>
          </thead>
          <tbody>
            ${rowsHtml || '<tr><td colspan="5">no subjects recorded</td></tr>'}
          </tbody>
        </table>
      </body>
    </html>
  `;

  const result = await Print.printToFileAsync({ html });
  const canShare = await Sharing.isAvailableAsync();
  if (!canShare) {
    throw new Error('sharing is not available on this device');
  }
  await Sharing.shareAsync(result.uri, {
    mimeType: 'application/pdf',
    dialogTitle: 'Export Attendance PDF',
    UTI: 'com.adobe.pdf',
  });
}

export async function exportBackupJsonFile(): Promise<void> {
  const payload = exportAllData();
  const json = JSON.stringify(payload, null, 2);
  const filename = `attendance-backup-${toDateString(new Date())}.json`;

  const file = new File(Paths.cache, filename);
  if (file.exists) {
    file.delete();
  }
  file.create({ overwrite: true });
  await file.write(json);

  const canShare = await Sharing.isAvailableAsync();
  if (!canShare) {
    throw new Error('sharing is not available on this device');
  }
  await Sharing.shareAsync(file.uri, {
    mimeType: 'application/json',
    dialogTitle: 'Save Attendance Backup',
  });
}

export async function pickAndRestoreBackupFile(): Promise<boolean> {
  const result = await DocumentPicker.getDocumentAsync({
    type: ['application/json', 'text/plain', '*/*'],
    copyToCacheDirectory: true,
    multiple: false,
  });

  if (result.canceled || !result.assets || result.assets.length === 0) {
    return false;
  }

  const asset = result.assets[0];
  const file = new File(asset.uri);
  const raw = await file.text();
  const parsedJson = JSON.parse(raw) as unknown;
  const validated = backupSchema.parse(parsedJson) as DatabaseBackupPayload;
  restoreAllData(validated, { enqueueOutbox: true });
  return true;
}
