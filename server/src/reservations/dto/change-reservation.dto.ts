import { Transform } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsISO8601,
  IsOptional,
  IsEnum,
  MaxLength,
  IsString,
  MinLength,
} from 'class-validator';
export class ChangeReservationDto {
  @IsString() @MinLength(1) roomId!: string;
  @IsISO8601({ strict: true }) startsAt!: string;
  @IsISO8601({ strict: true }) endsAt!: string;
  @Transform(({ value }: { value: unknown }) => {
    if (typeof value !== 'string') return value;
    try {
      return JSON.parse(value);
    } catch {
      return value;
    }
  })
  @IsArray()
  @ArrayMaxSize(50)
  @IsString({ each: true })
  facilityIds: string[] = [];
}

export class ListChangesDto {
  @IsOptional() @IsString() @MaxLength(100) reservationId?: string;
  @IsOptional() @IsString() @MaxLength(100) cursor?: string;
  @IsOptional() @IsEnum({ PENDING: 'PENDING', APPROVED: 'APPROVED', REJECTED: 'REJECTED', WITHDRAWN: 'WITHDRAWN', EXPIRED: 'EXPIRED' }) status?: 'PENDING' | 'APPROVED' | 'REJECTED' | 'WITHDRAWN' | 'EXPIRED';
}
