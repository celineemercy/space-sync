import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { describe, expect, it } from 'vitest';
import { ListReservationsPagedDto } from './list-reservations-paged.dto.js';

describe('student reservation pagination validation', () => {
  it.each(['ACTIVE', 'HISTORY', 'NO_SHOW'])('accepts %s and pages beyond 100', async (status) => {
    const query = plainToInstance(ListReservationsPagedDto, { page: '101', limit: '50', status });
    expect(await validate(query)).toEqual([]);
    expect(query.page).toBe(101);
  });

  it.each(['-1', '1.5', 'Infinity', '9007199254740991'])('rejects invalid or overflowing page %s', async (page) => {
    expect(await validate(plainToInstance(ListReservationsPagedDto, { page }))).not.toHaveLength(0);
  });
});
