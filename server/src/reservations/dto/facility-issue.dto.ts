import { Transform } from 'class-transformer';
import {
  IsEnum,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
} from 'class-validator';
import { FacilityIssueStatus } from '../../generated/prisma/client.js';
export class CreateFacilityIssueDto {
  @IsString() @MinLength(1) roomId!: string;
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString()
  @MinLength(3)
  @MaxLength(2000)
  description!: string;
}
export class UpdateFacilityIssueDto {
  @IsEnum(FacilityIssueStatus) status!: FacilityIssueStatus;
  @IsOptional()
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString()
  @MaxLength(1000)
  note?: string;
}
export class ListFacilityIssuesDto {
  @IsOptional() @IsString() @MaxLength(100) cursor?: string;
  @IsOptional() @IsEnum(FacilityIssueStatus) status?: FacilityIssueStatus;
}
