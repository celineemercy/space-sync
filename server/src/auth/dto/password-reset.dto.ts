import { IsEmail, IsString, Matches, MaxLength, MinLength } from 'class-validator';

export class RequestPasswordResetCodeDto {
  @IsEmail()
  email!: string;
}

export class ConfirmPasswordResetDto {
  @IsEmail()
  email!: string;

  @Matches(/^\d{6}$/, { message: 'Enter the six-digit verification code.' })
  code!: string;

  @IsString()
  @MinLength(10)
  @MaxLength(128)
  newPassword!: string;
}
