/**
 * Calendar arithmetic used by the rules engine. Dates are handled as UTC
 * calendar days (no time of day), so results do not depend on the server's
 * time zone.
 */

export type DayUnit = 'CALENDAIRES' | 'OUVRABLES' | 'NON_PRECISE';

const DAY = 24 * 60 * 60 * 1000;

export function toDay(date: Date | string): Date {
  const d = typeof date === 'string' ? new Date(date) : date;
  return new Date(
    Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()),
  );
}

export function isoDay(date: Date | null | undefined): string | null {
  return date ? toDay(date).toISOString().slice(0, 10) : null;
}

export function addCalendarDays(date: Date, days: number): Date {
  return new Date(toDay(date).getTime() + days * DAY);
}

/** Whole calendar days from a to b (b - a). */
export function diffCalendarDays(a: Date, b: Date): number {
  return Math.round((toDay(b).getTime() - toDay(a).getTime()) / DAY);
}

/**
 * Working days: Monday to Friday (Tunisian administrative week), minus the
 * official holidays entered by the administrator.
 */
export function isWorkingDay(date: Date, holidays: Set<string>): boolean {
  const dow = toDay(date).getUTCDay();
  if (dow === 0 || dow === 6) return false;
  return !holidays.has(isoDay(date)!);
}

/** Move n working days forward (n > 0) or backward (n < 0). */
export function addWorkingDays(
  date: Date,
  days: number,
  holidays: Set<string>,
): Date {
  let current = toDay(date);
  let remaining = Math.abs(days);
  const step = days >= 0 ? 1 : -1;
  while (remaining > 0) {
    current = addCalendarDays(current, step);
    if (isWorkingDay(current, holidays)) remaining--;
  }
  return current;
}

export function addDays(
  date: Date,
  days: number,
  unit: DayUnit,
  holidays: Set<string>,
): Date {
  return unit === 'OUVRABLES'
    ? addWorkingDays(date, days, holidays)
    : addCalendarDays(date, days);
}

export function formatFr(date: Date | null | undefined): string {
  if (!date) return '—';
  const d = toDay(date);
  return `${String(d.getUTCDate()).padStart(2, '0')}/${String(
    d.getUTCMonth() + 1,
  ).padStart(2, '0')}/${d.getUTCFullYear()}`;
}

export function formatAmount(n: number): string {
  return `${n.toLocaleString('fr-FR', { maximumFractionDigits: 3 })} DT`;
}
