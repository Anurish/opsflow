import { type CanActivate, createParamDecorator, type ExecutionContext, Injectable, ParseUUIDPipe } from '@nestjs/common';
import type { Request } from 'express';
import { AuthService } from './auth';

type AuthenticatedRequest = Request & { tenantActor: string };
export const tenantUuid = new ParseUUIDPipe();

@Injectable()
export class TenantSession implements CanActivate {
  constructor(private readonly auth: AuthService) {}

  async canActivate(context: ExecutionContext) {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    request.tenantActor = (await this.auth.identify(request)).userId;
    return true;
  }
}

export const Actor = createParamDecorator((_: unknown, context: ExecutionContext) =>
  context.switchToHttp().getRequest<AuthenticatedRequest>().tenantActor);
