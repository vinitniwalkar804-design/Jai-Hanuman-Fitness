import { describe, expect, it } from 'vitest';
import {
  addIstDays,
  endOfIstDay,
  istDateKey,
  isValidDateKey,
  startOfIstDay,
} from '../../src/utils/date.util.js';

describe('IST business-day helpers', () => {
  it('assigns instants around UTC midnight to the correct IST day', () => {
    expect(istDateKey(new Date('2026-11-21T18:29:59.999Z'))).toBe('2026-11-21');
    expect(istDateKey(new Date('2026-11-21T18:30:00.000Z'))).toBe('2026-11-22');
    expect(istDateKey(new Date('2026-11-22T18:29:59.999Z'))).toBe('2026-11-22');
  });

  it('returns IST day boundaries as UTC instants', () => {
    expect(startOfIstDay('2026-11-22').toISOString()).toBe('2026-11-21T18:30:00.000Z');
    expect(endOfIstDay('2026-11-22').toISOString()).toBe('2026-11-22T18:29:59.999Z');
  });

  it('rejects impossible date keys', () => {
    expect(isValidDateKey('2026-02-29')).toBe(false);
    expect(isValidDateKey('2026-11-31')).toBe(false);
    expect(isValidDateKey('2026-11-22')).toBe(true);
  });

  it('adds IST days across month and year boundaries', () => {
    expect(addIstDays('2026-11-30', 1)).toBe('2026-12-01');
    expect(addIstDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addIstDays('2026-03-01', -1)).toBe('2026-02-28');
  });
});
