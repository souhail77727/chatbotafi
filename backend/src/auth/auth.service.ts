import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHmac, randomBytes, timingSafeEqual } from 'crypto';
import { DatabaseService } from '../database/database.service';
import { ALL_ROLES, AuthUser, Role } from './auth.decorators';
import { hashPassword, verifyPassword } from './password';

const TOKEN_TTL_SECONDS = 12 * 60 * 60;

/**
 * Minimal signed-token session (HMAC-SHA256), so the MVP has real
 * authentication and roles without adding a JWT dependency.
 */
@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);
  private readonly secret: string;

  constructor(
    private readonly db: DatabaseService,
    config: ConfigService,
  ) {
    const secret = config.get<string>('AUTH_SECRET');
    if (secret && secret.length >= 32) {
      this.secret = secret;
    } else {
      this.secret = randomBytes(32).toString('hex');
      this.logger.warn(
        'AUTH_SECRET missing or shorter than 32 characters: using a random secret. Sessions will end when the server restarts.',
      );
    }
  }

  private sign(data: string): string {
    return createHmac('sha256', this.secret).update(data).digest('base64url');
  }

  issueToken(user: AuthUser): string {
    const payload = Buffer.from(
      JSON.stringify({
        sub: user.id,
        role: user.role,
        exp: Math.floor(Date.now() / 1000) + TOKEN_TTL_SECONDS,
      }),
    ).toString('base64url');
    return `${payload}.${this.sign(payload)}`;
  }

  async verifyToken(token: string): Promise<AuthUser> {
    const [payload, signature] = token.split('.');
    if (!payload || !signature) throw new UnauthorizedException();

    const expected = Buffer.from(this.sign(payload));
    const actual = Buffer.from(signature);
    if (
      expected.length !== actual.length ||
      !timingSafeEqual(expected, actual)
    ) {
      throw new UnauthorizedException();
    }

    let data: { sub: number; exp: number };
    try {
      data = JSON.parse(Buffer.from(payload, 'base64url').toString());
    } catch {
      throw new UnauthorizedException();
    }
    if (!data.exp || data.exp < Date.now() / 1000) {
      throw new UnauthorizedException('Session expirée');
    }

    const user = await this.db.user.findUnique({ where: { id: data.sub } });
    if (!user || !user.active) throw new UnauthorizedException();
    return this.toAuthUser(user);
  }

  async login(email: string, password: string) {
    if (!email || !password) {
      throw new BadRequestException('Email et mot de passe requis.');
    }
    const user = await this.db.user.findUnique({
      where: { email: email.trim().toLowerCase() },
    });
    if (!user || !user.active || !verifyPassword(password, user.passwordHash)) {
      throw new UnauthorizedException('Identifiants incorrects.');
    }
    const authUser = this.toAuthUser(user);
    return { token: this.issueToken(authUser), user: authUser };
  }

  async createUser(input: {
    email: string;
    name: string;
    password: string;
    role?: Role;
    direction?: string | null;
  }) {
    const email = input.email?.trim().toLowerCase();
    if (!email || !input.name || !input.password) {
      throw new BadRequestException('Email, nom et mot de passe requis.');
    }
    if (input.password.length < 10) {
      throw new BadRequestException(
        'Le mot de passe doit contenir au moins 10 caractères.',
      );
    }
    const role: Role = ALL_ROLES.includes(input.role as Role)
      ? (input.role as Role)
      : 'AGENT';
    const exists = await this.db.user.findUnique({ where: { email } });
    if (exists) throw new ConflictException('Cet utilisateur existe déjà.');

    const user = await this.db.user.create({
      data: {
        email,
        name: input.name,
        role,
        direction: input.direction?.trim() || null,
        passwordHash: hashPassword(input.password),
      },
    });
    return this.toAuthUser(user);
  }

  listUsers() {
    return this.db.user.findMany({
      orderBy: { createdAt: 'asc' },
      select: {
        id: true,
        email: true,
        name: true,
        role: true,
        direction: true,
        active: true,
        createdAt: true,
      },
    });
  }

  async setActive(id: number, active: boolean) {
    const user = await this.db.user.update({ where: { id }, data: { active } });
    return this.toAuthUser(user);
  }

  private toAuthUser(user: {
    id: number;
    email: string;
    name: string;
    role: string;
    direction?: string | null;
  }): AuthUser {
    return {
      id: user.id,
      email: user.email,
      name: user.name,
      // Unknown roles fall back to the least privileged one.
      role: ALL_ROLES.includes(user.role as Role)
        ? (user.role as Role)
        : 'AGENT',
      direction: user.direction ?? null,
    };
  }
}
