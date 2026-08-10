import { SetMetadata } from '@nestjs/common';
import { type Role } from '@invigil/protocol';

export const IS_PUBLIC_KEY = 'invigil:isPublic';
export const ROLES_KEY = 'invigil:roles';

/** Opt a route out of the global JWT guard. Everything else requires a token. */
export const Public = () => SetMetadata(IS_PUBLIC_KEY, true);

/** Restrict a route to the listed roles. Enforced by RolesGuard. */
export const Roles = (...roles: Role[]) => SetMetadata(ROLES_KEY, roles);
