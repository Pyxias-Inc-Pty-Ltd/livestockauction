import { addWorkingDays } from '../../../src/shared/working-days';

describe('addWorkingDays', () => {
  it('returns the same date when adding 0 days', () => {
    const friday = new Date('2026-01-02T10:00:00.000Z');
    expect(addWorkingDays(friday, 0).toISOString()).toBe(friday.toISOString());
  });

  it('skips the weekend (Friday + 1 = Monday)', () => {
    // 2026-01-02 is a Friday.
    const friday = new Date('2026-01-02T10:00:00.000Z');
    const result = addWorkingDays(friday, 1);
    expect(result.getDay()).toBe(1); // Monday
    expect(result.toISOString().slice(0, 10)).toBe('2026-01-05');
  });

  it('skips the weekend when adding across a full week (Monday + 5 = next Monday)', () => {
    // 2026-01-05 is a Monday.
    const monday = new Date('2026-01-05T10:00:00.000Z');
    const result = addWorkingDays(monday, 5);
    expect(result.getDay()).toBe(1);
    expect(result.toISOString().slice(0, 10)).toBe('2026-01-12');
  });

  it('counts only weekdays across a weekend boundary (Friday + 2 = Tuesday)', () => {
    const friday = new Date('2026-01-02T10:00:00.000Z');
    const result = addWorkingDays(friday, 2);
    expect(result.getDay()).toBe(2); // Tuesday
    expect(result.toISOString().slice(0, 10)).toBe('2026-01-06');
  });

  it('does not mutate the input date', () => {
    const input = new Date('2026-01-02T10:00:00.000Z');
    const originalTime = input.getTime();
    addWorkingDays(input, 3);
    expect(input.getTime()).toBe(originalTime);
  });
});
