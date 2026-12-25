/**
 * Adds the specified number of working days (Mon–Fri) to a date.
 * Shared by collection deadlines and GABS payment deadlines.
 */
export function addWorkingDays(date: Date, days: number): Date {
  const result = new Date(date);
  let added = 0;
  while (added < days) {
    result.setDate(result.getDate() + 1);
    const day = result.getDay();
    if (day !== 0 && day !== 6) {
      added++;
    }
  }
  return result;
}
