import {
  createParamDecorator,
  ExecutionContext,
  SetMetadata,
} from '@nestjs/common';

// ADMIN: administrateur juridique; AGENT: consultation juridique;
// DIRECTION: Direction Générale; MARCHES: service des marchés (passation);
// EXECUTION: direction technique; FINANCE: direction financière.
export type Role =
  'ADMIN' | 'AGENT' | 'DIRECTION' | 'MARCHES' | 'EXECUTION' | 'FINANCE';

export const ALL_ROLES: Role[] = [
  'ADMIN',
  'AGENT',
  'DIRECTION',
  'MARCHES',
  'EXECUTION',
  'FINANCE',
];

export interface AuthUser {
  id: number;
  email: string;
  name: string;
  role: Role;
  direction?: string | null;
}

export const IS_PUBLIC_KEY = 'isPublic';
export const ROLES_KEY = 'roles';

/** Route reachable without a session (login, health). */
export const Public = () => SetMetadata(IS_PUBLIC_KEY, true);

/** Route restricted to the given roles. */
export const Roles = (...roles: Role[]) => SetMetadata(ROLES_KEY, roles);

export const CurrentUser = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): AuthUser =>
    ctx.switchToHttp().getRequest().user,
);
