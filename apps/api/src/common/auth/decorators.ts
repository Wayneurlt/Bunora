import { createParamDecorator, ExecutionContext, SetMetadata } from '@nestjs/common';
import type { Permission } from '@bunora/shared';
import type { AuthContext } from './auth-context';

export const IS_PUBLIC = 'bunora:public';
export const PERMISSIONS = 'bunora:permissions';
export const ANY_PERMISSIONS = 'bunora:any-permissions';
export const PLATFORM_ADMIN = 'bunora:platform-admin';
export const ALLOW_PENDING_PASSWORD = 'bunora:allow-pending-password';

/** Route needs no session. */
export const Public = () => SetMetadata(IS_PUBLIC, true);
/** Route requires ALL listed permissions. */
export const RequirePermissions = (...permissions: Permission[]) => SetMetadata(PERMISSIONS, permissions);
/** Route requires AT LEAST ONE of the listed permissions. */
export const RequireAnyPermission = (...permissions: Permission[]) => SetMetadata(ANY_PERMISSIONS, permissions);
/** Route is restricted to platform (super) administrators. */
export const PlatformAdminOnly = () => SetMetadata(PLATFORM_ADMIN, true);
/** Route stays reachable while the user must change a temporary password. */
export const AllowPendingPasswordChange = () => SetMetadata(ALLOW_PENDING_PASSWORD, true);

/** Injects the AuthContext of the current request. */
export const Ctx = createParamDecorator((_: unknown, ctx: ExecutionContext): AuthContext => {
  return ctx.switchToHttp().getRequest().auth;
});
