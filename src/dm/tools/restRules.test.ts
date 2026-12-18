import { describe, expect, it } from 'vitest';
import { LONG_REST_COOLDOWN_MS, formatRestLabel, hoursUntilLongRest } from './restRules';
import { natural } from './dice';

describe('rest rules', () => {
  it('labels a rest time in 12-hour form', () => {
    expect(formatRestLabel('22:30')).toBe('10:30 PM');
    expect(formatRestLabel('00:05')).toBe('12:05 AM');
    expect(formatRestLabel('12:00')).toBe('12:00 PM');
  });

  it('counts whole hours until the 24 h long-rest cooldown ends', () => {
    const last = Date.UTC(2026, 0, 1, 22, 0);
    expect(hoursUntilLongRest({ lastLongRestTimestamp: null }, last)).toBe(0);
    expect(hoursUntilLongRest({ lastLongRestTimestamp: last }, last + 9.5 * 3600000)).toBe(15);
    expect(hoursUntilLongRest({ lastLongRestTimestamp: last }, last + LONG_REST_COOLDOWN_MS)).toBe(0);
  });
});

describe('dice', () => {
  it('calls naturals only on a d20', () => {
    expect(natural(20, 20)).toBe('nat20');
    expect(natural(20, 1)).toBe('nat1');
    expect(natural(20, 7)).toBeNull();
    expect(natural(6, 1)).toBeNull();
  });
});
