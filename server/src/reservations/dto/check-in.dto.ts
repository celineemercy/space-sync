import { Transform } from 'class-transformer';
import { IsOptional, IsString, MaxLength, MinLength } from 'class-validator';

export class CheckInDto {
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim().toUpperCase() : value,
  )
  @IsString()
  @MinLength(1)
  @MaxLength(32)
  roomCode!: string;

  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(128)
  checkInToken?: string;
}
