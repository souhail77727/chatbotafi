import {
  Body,
  Controller,
  Get,
  Param,
  ParseIntPipe,
  Patch,
  Post,
} from '@nestjs/common';
import { AuthService } from './auth.service';
import { CurrentUser, Public, Roles } from './auth.decorators';
import type { AuthUser, Role } from './auth.decorators';

@Controller('auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Public()
  @Post('login')
  login(@Body() body: { email: string; password: string }) {
    return this.authService.login(body?.email, body?.password);
  }

  @Get('me')
  me(@CurrentUser() user: AuthUser) {
    return user;
  }

  @Roles('ADMIN')
  @Get('users')
  listUsers() {
    return this.authService.listUsers();
  }

  @Roles('ADMIN')
  @Post('users')
  createUser(
    @Body()
    body: {
      email: string;
      name: string;
      password: string;
      role?: Role;
      direction?: string;
    },
  ) {
    return this.authService.createUser(body);
  }

  @Roles('ADMIN')
  @Patch('users/:id')
  setActive(
    @Param('id', ParseIntPipe) id: number,
    @Body() body: { active: boolean },
  ) {
    return this.authService.setActive(id, !!body?.active);
  }
}
