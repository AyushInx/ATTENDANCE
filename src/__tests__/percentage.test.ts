/// <reference types="jest" />
/**
 * Jest tests for percentage calculation utilities.
 */

import {
  calcPercentage,
  classesCanSkip,
  classesToAttend,
  attendanceGuidance,
} from '../utils/percentage';
import type { AttendanceRecord } from '../types';

function countAttendanceFromRecords(
  records: Pick<AttendanceRecord, 'status'>[],
  holidayDates: Set<string>,
  recordDates?: string[]
): { present: number; absent: number } {
  let present = 0;
  let absent = 0;
  records.forEach((r, idx) => {
    const date = recordDates?.[idx];
    if (date && holidayDates.has(date)) return;
    if (r.status === 'present') present += 1;
    else if (r.status === 'absent') absent += 1;
    // no_class is intentionally excluded
  });
  return { present, absent };
}

describe('calcPercentage', () => {
  it('returns null when no classes exist', () => {
    expect(
      calcPercentage({ initialPresent: 0, initialAbsent: 0, present: 0, absent: 0 })
    ).toBeNull();
  });

  it('returns 100 when all present', () => {
    expect(
      calcPercentage({ initialPresent: 5, initialAbsent: 0, present: 5, absent: 0 })
    ).toBe(100);
  });

  it('returns 0 when all absent', () => {
    expect(
      calcPercentage({ initialPresent: 0, initialAbsent: 5, present: 0, absent: 5 })
    ).toBe(0);
  });

  it('calculates correctly with offset only and zero tracked classes', () => {
    expect(
      calcPercentage({ initialPresent: 8, initialAbsent: 2, present: 0, absent: 0 })
    ).toBe(80);
  });

  it('calculates mixed offset and tracked classes correctly', () => {
    // (3 + 7) / (3 + 2 + 7 + 3) = 10 / 15 = 66.7%
    expect(
      calcPercentage({ initialPresent: 3, initialAbsent: 2, present: 7, absent: 3 })
    ).toBe(66.7);
  });

  it('excludes no_class and holiday dates from calculation', () => {
    const counts = countAttendanceFromRecords(
      [
        { status: 'present' },
        { status: 'no_class' },
        { status: 'absent' },
        { status: 'present' },
      ],
      new Set(['2026-11-12']),
      ['2026-11-10', '2026-11-11', '2026-11-12', '2026-11-13']
    );
    // 2026-11-12 holiday excluded -> 2 present, 0 absent -> 100%
    expect(
      calcPercentage({
        initialPresent: 0,
        initialAbsent: 0,
        present: counts.present,
        absent: counts.absent,
      })
    ).toBe(100);
  });

  it('returns null if only no_class records exist', () => {
    const counts = countAttendanceFromRecords(
      [{ status: 'no_class' }, { status: 'no_class' }],
      new Set()
    );
    expect(
      calcPercentage({
        initialPresent: 0,
        initialAbsent: 0,
        present: counts.present,
        absent: counts.absent,
      })
    ).toBeNull();
  });
});

describe('classesCanSkip', () => {
  it('returns 0 for empty', () => {
    expect(
      classesCanSkip(
        { initialPresent: 0, initialAbsent: 0, present: 0, absent: 0 },
        75
      )
    ).toBe(0);
  });

  it('returns positive when above target', () => {
    // 10 present, 0 absent, target 75% -> floor(10/0.75 - 10) = 3
    expect(
      classesCanSkip(
        { initialPresent: 10, initialAbsent: 0, present: 0, absent: 0 },
        75
      )
    ).toBe(3);
  });

  it('returns 0 when exactly at target threshold', () => {
    expect(
      classesCanSkip(
        { initialPresent: 3, initialAbsent: 1, present: 0, absent: 0 },
        75
      )
    ).toBe(0);
  });

  it('returns negative when below target', () => {
    const result = classesCanSkip(
      { initialPresent: 5, initialAbsent: 5, present: 0, absent: 0 },
      75
    );
    expect(result).toBeLessThan(0);
  });
});

describe('classesToAttend', () => {
  it('returns 0 when at target', () => {
    expect(
      classesToAttend(
        { initialPresent: 75, initialAbsent: 25, present: 0, absent: 0 },
        75
      )
    ).toBe(0);
  });

  it('returns 0 when above target', () => {
    expect(
      classesToAttend(
        { initialPresent: 10, initialAbsent: 0, present: 0, absent: 0 },
        75
      )
    ).toBe(0);
  });

  it('returns correct number when below target', () => {
    // (5 + n) / (10 + n) >= 0.75 -> n >= 10
    expect(
      classesToAttend(
        { initialPresent: 5, initialAbsent: 5, present: 0, absent: 0 },
        75
      )
    ).toBe(10);
  });

  it('returns Infinity if below 100% with target 100%', () => {
    expect(
      classesToAttend(
        { initialPresent: 4, initialAbsent: 1, present: 0, absent: 0 },
        100
      )
    ).toBe(Infinity);
  });
});

describe('attendanceGuidance', () => {
  it('returns no-classes message for empty', () => {
    expect(
      attendanceGuidance(
        { initialPresent: 0, initialAbsent: 0, present: 0, absent: 0 },
        75
      )
    ).toBe('no classes recorded yet');
  });

  it('returns can-skip message when above target', () => {
    const msg = attendanceGuidance(
      { initialPresent: 10, initialAbsent: 0, present: 0, absent: 0 },
      75
    );
    expect(msg).toBe('you can skip 3 more classes');
  });

  it('returns singular class when can skip 1', () => {
    // 6 present, 1 absent -> 6/0.75 - 7 = 8 - 7 = 1
    const msg = attendanceGuidance(
      { initialPresent: 6, initialAbsent: 1, present: 0, absent: 0 },
      75
    );
    expect(msg).toBe('you can skip 1 more class');
  });

  it('returns attend-more message when below target', () => {
    const msg = attendanceGuidance(
      { initialPresent: 5, initialAbsent: 5, present: 0, absent: 0 },
      75
    );
    expect(msg).toBe('attend 10 more classes to reach 75%');
  });
});
