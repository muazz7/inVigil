import type { User } from '@invigil/db';
import type { PublicUser, Role } from '@invigil/protocol';

/** The only shape of a user that ever leaves the API. Never the hash. */
export function toPublicUser(user: User): PublicUser {
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    role: user.role as Role,
    rollNumber: user.rollNumber,
    disabled: user.disabled,
    createdAt: user.createdAt.toISOString(),
  };
}
