import { ApiException } from './api-exception.js';
import { parseTimeRange } from './time-range.js';

describe('time range rules', () => {
  it('parses a valid ISO range', () => {
    const parsed = parseTimeRange(
      '2026-09-21T08:00:00.000Z',
      '2026-09-21T10:00:00.000Z',
    );
    expect(parsed.startsAt.toISOString()).toBe('2026-09-21T08:00:00.000Z');
  });

  it.each([
    ['invalid', '2026-09-21T10:00:00.000Z'],
    ['2026-09-21T10:00:00.000Z', '2026-09-21T10:00:00.000Z'],
    ['2026-09-21T11:00:00.000Z', '2026-09-21T10:00:00.000Z'],
  ])('rejects invalid ranges', (startsAt, endsAt) => {
    expect(() => parseTimeRange(startsAt, endsAt)).toThrow(ApiException);
  });
});
