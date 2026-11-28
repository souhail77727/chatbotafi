import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { AuthService } from './auth.service';
import { IS_PUBLIC_KEY, Role, ROLES_KEY } from './auth.decorators';

/** Global guard: every route needs a valid session unless marked @Public. */
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly authService: AuthService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const targets = [context.getHandler(), context.getClass()];

    if (this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, targets)) {
      return true;
    }

    const request = context.switchToHttp().getRequest();
    const header: string | undefined = request.headers?.authorization;
    if (!header?.startsWith('Bearer ')) {
      throw new UnauthorizedException('Authentification requise.');
    }

    request.user = await this.authService.verifyToken(header.slice(7));

    const roles = this.reflector.getAllAndOverride<Role[]>(ROLES_KEY, targets);
    if (roles?.length && !roles.includes(request.user.role)) {
      throw new ForbiddenException(
        roles.length === 1 && roles[0] === 'ADMIN'
          ? 'Accès réservé aux administrateurs.'
          : 'Vous n’avez pas les droits nécessaires pour cette opération.',
      );
    }
    return true;
  }
}
