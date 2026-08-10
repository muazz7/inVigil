import { z } from 'zod';

/**
 * Primitive shapes shared by every other module in this package.
 *
 * Time rule (§4): everything is UTC. On the wire we use ISO-8601 strings for
 * absolute instants and integer milliseconds for durations and session-relative
 * offsets. The client clock is display-only and is never trusted.
 */

export const IdSchema = z.string().uuid();
export type Id = z.infer<typeof IdSchema>;

/** ISO-8601 instant in UTC, e.g. `2026-08-10T10:02:11.482Z`. */
export const IsoDateTimeSchema = z.string().datetime({ offset: false });
export type IsoDateTime = z.infer<typeof IsoDateTimeSchema>;

/** Non-negative whole milliseconds. */
export const DurationMsSchema = z.number().int().nonnegative();

/** Lowercase hex SHA-256. */
export const Sha256Schema = z.string().regex(/^[0-9a-f]{64}$/, 'expected lowercase hex sha256');
export type Sha256 = z.infer<typeof Sha256Schema>;

export const RoleSchema = z.enum(['ADMIN', 'TEACHER', 'INVIGILATOR', 'STUDENT']);
export type Role = z.infer<typeof RoleSchema>;

export const ROLES = RoleSchema.options;

export const PaginationQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(200).default(50),
});
export type PaginationQuery = z.infer<typeof PaginationQuerySchema>;

export function paginatedSchema<T extends z.ZodTypeAny>(item: T) {
  return z.object({
    items: z.array(item),
    total: z.number().int().nonnegative(),
    page: z.number().int().min(1),
    pageSize: z.number().int().min(1),
  });
}

export interface Paginated<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
}
