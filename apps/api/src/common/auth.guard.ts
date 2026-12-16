import { CanActivate, ExecutionContext, ForbiddenException, Injectable, SetMetadata, UnauthorizedException, createParamDecorator } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Role, User } from '@prisma/client';
import type { AppRequest, AuthContext } from './request';

const AUTH_KEY = 'fm:auth';
/**
 * Whether this account has a role. Administrators pass every role check. The creator role comes from an invitation or
 * an approved application, or with an upgrade: an active Creator pass or Premium counts as it.
 */
export const hasRole = (user: Pick<User, 'roles'> & Partial<Pick<User, 'creatorPassUntil' | 'premiumUntil'>>, role: Role, now = new Date()) =>
  user.roles.includes('ADMIN') || user.roles.includes(role)
  || (role === 'CREATOR' && ((!!user.creatorPassUntil && user.creatorPassUntil > now) || (!!user.premiumUntil && user.premiumUntil > now)));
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
    if (rule.roles.length && !rule.roles.some((r) => hasRole(auth.user, r))) throw new ForbiddenException('You do not have permission to do this.');
    return true;
  }
}

export const LONG_VIDEO_RULE = 'Moments (vertical, up to 3 minutes) are free for every Space. Longer videos need an upgrade (Creator pass or Premium), an invitation, or an approved application for free uploads.';

/**
 * What any account with a Space may upload and manage without being a creator: its Moments (free, like short-video
 * apps) and its ads (Ad Studio). Everything else (longer videos, the rest of Creator Hub) needs the creator role.
 */
export function requireCreatorUnless(auth: AuthContext, free: boolean): void {
  if (!free && !hasRole(auth.user, 'CREATOR')) throw new ForbiddenException(LONG_VIDEO_RULE);
}

/** The signed-in account (routes with @RequireAuth), or null on public routes. */
export const CurrentAuth = createParamDecorator((_: unknown, ctx: ExecutionContext): AuthContext | null => ctx.switchToHttp().getRequest<AppRequest>().auth ?? null);
