import { CanActivate, ExecutionContext, ForbiddenException, Injectable, SetMetadata, UnauthorizedException, createParamDecorator } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Role } from '@prisma/client';
import type { AppRequest, AuthContext } from './request';

const AUTH_KEY = 'fm:auth';
/** Administrators may do everything: they pass every role check. */
export const hasRole = (roles: readonly Role[], role: Role) => roles.includes('ADMIN') || roles.includes(role);
/** The route needs a signed-in, active account; with roles, at least one of them. */
export const RequireAuth = (...roles: Role[]) => SetMetadata(AUTH_KEY, { roles });

@Injectable()
export class AuthGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(ctx: ExecutionContext): boolean {
    const rule = this.reflector.getAllAndOverride<{ roles: Role[] } | undefined>(AUTH_KEY, [ctx.getHandler(), ctx.getClass()]);
    if (!rule) return true;
    const auth = ctx.switchToHttp().getRequest<AppRequest>().auth;
    if (!auth) throw new UnauthorizedException('Sign in to continue.');
    if (auth.user.status !== 'ACTIVE') throw new ForbiddenException('This account is not active.');
    if (rule.roles.length && !rule.roles.some((r) => hasRole(auth.user.roles, r))) throw new ForbiddenException('You do not have permission to do this.');
    return true;
  }
}

/**
 * Creator Hub and uploads are for creators, except ad videos: any signed-in account with a Space can upload, list and
 * delete the videos it advertises with (Ad Studio), without being approved as a creator.
 */
export function requireCreatorUnlessAd(auth: AuthContext, isAd: boolean): void {
  if (!isAd && !hasRole(auth.user.roles, 'CREATOR')) throw new ForbiddenException('Only creators can do this. Ads can be made from Ad Studio by any account.');
}

/** The signed-in account (routes with @RequireAuth), or null on public routes. */
export const CurrentAuth = createParamDecorator((_: unknown, ctx: ExecutionContext): AuthContext | null => ctx.switchToHttp().getRequest<AppRequest>().auth ?? null);
