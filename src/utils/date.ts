/**
 * Date and time utility helpers.
 */

const WEEKDAY_NAMES = [
  'Sunday', 'Monday', 'Tuesday', 'Wednesday',
  'Thursday', 'Friday', 'Saturday',
] as const;

const WEEKDAY_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;

const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
] as const;

const MONTH_SHORT = [
  'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
] as const;

export function toDateString(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function fromDateString(str: string): Date {
  const [y, m, d] = str.split('-').map(Number);
  return new Date(y, m - 1, d);
}

export function getWeekdayName(weekday: number): string {
  return WEEKDAY_NAMES[weekday] ?? '';
}

export function getWeekdayShort(weekday: number): string {
  return WEEKDAY_SHORT[weekday] ?? '';
}

export function getMonthName(month: number): string {
  return MONTH_NAMES[month] ?? '';
}

export function getMonthShort(month: number): string {
  return MONTH_SHORT[month] ?? '';
}

export function formatTime(time: string): string {
  const [h, m] = time.split(':').map(Number);
  const ampm = h >= 12 ? 'pm' : 'am';
  const hour = h % 12 || 12;
  return `${hour}:${String(m).padStart(2, '0')} ${ampm}`;
}

export function isToday(dateStr: string): boolean {
  return dateStr === toDateString(new Date());
}

export function isPast(dateStr: string): boolean {
  return dateStr < toDateString(new Date());
}

export function isFuture(dateStr: string): boolean {
  return dateStr > toDateString(new Date());
}

export function getGreeting(): string {
  const hour = new Date().getHours();
  if (hour < 12) return 'good morning';
  if (hour < 17) return 'good afternoon';
  return 'good evening';
}

/**
 * Returns dates for a given month as a 2D grid (weeks × 7 days).
 * Null for days outside the month.
 */
export function getCalendarGrid(year: number, month: number): (Date | null)[][] {
  const firstDay = new Date(year, month, 1);
  const lastDay = new Date(year, month + 1, 0);
  const startWeekday = firstDay.getDay();
  const totalDays = lastDay.getDate();

  const grid: (Date | null)[][] = [];
  let week: (Date | null)[] = [];

  // Fill leading nulls
  for (let i = 0; i < startWeekday; i++) {
    week.push(null);
  }

  for (let d = 1; d <= totalDays; d++) {
    week.push(new Date(year, month, d));
    if (week.length === 7) {
      grid.push(week);
      week = [];
    }
  }

  // Fill trailing nulls
  if (week.length > 0) {
    while (week.length < 7) {
      week.push(null);
    }
    grid.push(week);
  }

  return grid;
}

/**
 * Get all dates between start and end (inclusive).
 */
export function getDateRange(start: string, end: string): string[] {
  const dates: string[] = [];
  const current = fromDateString(start);
  const endDate = fromDateString(end);

  while (current <= endDate) {
    dates.push(toDateString(current));
    current.setDate(current.getDate() + 1);
  }

  return dates;
}
