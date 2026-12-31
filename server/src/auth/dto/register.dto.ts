import {
  IsEmail,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  MinLength,
  ValidateIf,
} from 'class-validator';

export class RequestRegistrationCodeDto {
  @IsEmail()
  @MaxLength(254)
  email!: string;
}

export class RegisterDto extends RequestRegistrationCodeDto {
  @IsString()
  @MinLength(10)
  @MaxLength(128)
  password!: string;

  @ValidateIf((_, value) => value !== undefined)
  @Matches(/^\d{6}$/)
  code?: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  fullName?: string;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  studentId?: string;
}
