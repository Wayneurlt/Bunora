import { z } from 'zod';

export const listQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(200).default(25),
  search: z.string().trim().max(120).optional().transform((v) => v || undefined),
  sort: z.string().trim().max(60).optional(),
  order: z.enum(['asc', 'desc']).default('asc'),
});
export type ListQuery = z.infer<typeof listQuerySchema>;

export interface Page<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
  pageCount: number;
}

export function paginate(q: Pick<ListQuery, 'page' | 'pageSize'>) {
  return { skip: (q.page - 1) * q.pageSize, take: q.pageSize };
}

export function toPage<T>(items: T[], total: number, q: Pick<ListQuery, 'page' | 'pageSize'>): Page<T> {
  return { items, total, page: q.page, pageSize: q.pageSize, pageCount: Math.max(1, Math.ceil(total / q.pageSize)) };
}

/** Whitelisted sort helper: only fields in `allowed` may be sorted on. */
export function orderBy<T extends string>(q: Pick<ListQuery, 'sort' | 'order'>, allowed: readonly T[], fallback: T) {
  const field = (allowed as readonly string[]).includes(q.sort ?? '') ? (q.sort as T) : fallback;
  return { [field]: q.order } as Record<T, 'asc' | 'desc'>;
}
