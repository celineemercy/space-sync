import { Injectable } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { hash, verify } from '@node-rs/argon2';
import { ApiException } from '../common/api-exception.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type { LoginDto } from './dto/login.dto.js';
import type { RegisterDto } from './dto/register.dto.js';

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
  ) {}

  async verifyCredentials(input: LoginDto) {
    const email = input.email.trim().toLowerCase();
    const user = await this.prisma.user.findUnique({ where: { email } });
    const valid = user
      ? await verify(user.passwordHash, input.password)
      : false;

    if (!user || !valid) {
      throw new ApiException(
        401,
        'INVALID_CREDENTIALS',
        'The email or password is incorrect.',
      );
    }

    return { id: user.id, email: user.email, role: user.role };
  }

  async createStudent(input: RegisterDto) {
    const email = input.email.trim().toLowerCase();
    const passwordHash = await hash(input.password);
    try {
      const user = await this.prisma.user.create({
        data: { email, passwordHash, role: 'STUDENT' },
      });
      return { id: user.id, email: user.email, role: user.role };
    } catch (error) {
      if (error && typeof error === 'object' && 'code' in error && error.code === 'P2002') {
        throw new ApiException(409, 'EMAIL_IN_USE', 'An account with this email already exists.');
      }
      throw error;
    }
  }

  async login(input: LoginDto) {
    return this.sessionFor(await this.verifyCredentials(input));
  }

  async register(input: RegisterDto) {
    return this.sessionFor(await this.createStudent(input));
  }

  private async sessionFor(user: { id: string; email: string; role: 'STUDENT' | 'ADMIN' }) {
    const accessToken = await this.jwt.signAsync({
      sub: user.id,
      email: user.email,
    });
    return {
      accessToken,
      user: { id: user.id, email: user.email, role: user.role },
    };
  }
}
