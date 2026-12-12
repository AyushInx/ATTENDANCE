/**
 * Attendance percentage calculation – pure, unit-tested.
 *
 * percentage = (initialPresent + present) / (initialPresent + initialAbsent + present + absent) × 100
 *
 * no_class and holiday records are excluded from the denominator.
 */

export interface AttendanceInput {
  initialPresent: number;
  initialAbsent: number;
  present: number;
  absent: number;
}

/**
 * Returns attendance percentage rounded to 1 decimal, or null if no classes.
 */
export function calcPercentage(input: AttendanceInput): number | null {
  const numerator = input.initialPresent + input.present;
  const denominator =
    input.initialPresent + input.initialAbsent + input.present + input.absent;

  if (denominator === 0) return null;
  return Math.round((numerator / denominator) * 1000) / 10;
}

/**
 * How many more classes the student can skip and still meet the target.
 * Returns negative if they need to attend more.
 */
export function classesCanSkip(input: AttendanceInput, target: number): number {
  const attended = input.initialPresent + input.present;
  const total =
    input.initialPresent + input.initialAbsent + input.present + input.absent;

  if (total === 0) return 0;

  const targetFraction = target / 100;

  // attended / (total + x) >= targetFraction
  // attended >= targetFraction * (total + x)
  // attended / targetFraction - total >= x
  // x <= attended / targetFraction - total
  const skippable = Math.floor(attended / targetFraction - total);
  return skippable;
}

/**
 * How many consecutive classes to attend to reach the target.
 * Returns 0 if already at or above target.
 */
export function classesToAttend(input: AttendanceInput, target: number): number {
  const attended = input.initialPresent + input.present;
  const total =
    input.initialPresent + input.initialAbsent + input.present + input.absent;

  const targetFraction = target / 100;

  if (total === 0) return 0;
  if (attended / total >= targetFraction) return 0;

  // (attended + n) / (total + n) >= targetFraction
  // attended + n >= targetFraction * total + targetFraction * n
  // n * (1 - targetFraction) >= targetFraction * total - attended
  // n >= (targetFraction * total - attended) / (1 - targetFraction)
  if (targetFraction >= 1) return Infinity;

  const needed = Math.ceil(
    (targetFraction * total - attended) / (1 - targetFraction)
  );
  return Math.max(0, needed);
}

/**
 * Returns a human-friendly guidance string.
 */
export function attendanceGuidance(
  input: AttendanceInput,
  target: number
): string {
  const pct = calcPercentage(input);
  if (pct === null) return 'no classes recorded yet';

  const canSkip = classesCanSkip(input, target);
  if (canSkip > 0) {
    return `you can skip ${canSkip} more class${canSkip === 1 ? '' : 'es'}`;
  }
  if (canSkip === 0) {
    return "don't skip any more classes";
  }

  const need = classesToAttend(input, target);
  return `attend ${need} more class${need === 1 ? '' : 'es'} to reach ${target}%`;
}
