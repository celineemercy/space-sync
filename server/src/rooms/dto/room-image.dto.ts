import { Transform } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
} from 'class-validator';

export const MAX_IMAGES_PER_ROOM = 8;

const parseOptionalBoolean = ({ value }: { value: unknown }) => {
  if (typeof value === 'boolean') return value;
  if (value === 'true' || value === '1') return true;
  if (value === 'false' || value === '0') return false;
  return value;
};

export class UploadRoomImageDto {
  @IsOptional()
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString()
  @MaxLength(120)
  caption?: string;

  @IsOptional()
  @Transform(parseOptionalBoolean)
  @IsBoolean()
  isCover?: boolean;
}

export class UpdateRoomImageDto {
  @IsOptional()
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString()
  @MaxLength(120)
  caption?: string | null;

  @IsOptional()
  @IsBoolean()
  isCover?: boolean;
}

export class ReorderRoomImagesDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(MAX_IMAGES_PER_ROOM)
  @IsString({ each: true })
  @MinLength(1, { each: true })
  imageIds!: string[];
}
