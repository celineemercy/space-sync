import { Transform } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsISO8601,
  IsInt,
  IsOptional,
  IsString,
  Max,
  Min,
} from 'class-validator';
import { MAX_FACILITY_IDS } from '../../rooms/dto/list-rooms.dto.js';

function parseFacilityIds(value: unknown): unknown {
  if (value === undefined || value === '') return undefined;
  if (Array.isArray(value)) return value;
  if (typeof value !== 'string') return value;
  return value
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
}

export class AvailabilityQueryDto {
  @IsISO8601({ strict: true })
  startsAt!: string;

  @IsISO8601({ strict: true })
  endsAt!: string;

  @IsOptional()
  @Transform(({ value }) => Number(value))
  @IsInt()
  @Min(1)
  @Max(10_000)
  minCapacity?: number;

  @IsOptional()
  @Transform(({ value }) => parseFacilityIds(value))
  @IsArray()
  @ArrayMaxSize(MAX_FACILITY_IDS)
  @IsString({ each: true })
  facilityIds?: string[];
}

export class AvailabilityPagedQueryDto extends AvailabilityQueryDto {
  @IsOptional()
  @Transform(({ value }) => Number(value))
  @IsInt()
  @Min(1)
  @Max(100)
  page?: number;

  @IsOptional()
  @Transform(({ value }) => Number(value))
  @IsInt()
  @Min(1)
  @Max(50)
  limit?: number;
}

export class AlternativeQueryDto extends AvailabilityQueryDto {
  @IsOptional() @IsString() roomId?: string;
  @IsOptional() @IsString() reservationId?: string;
}
