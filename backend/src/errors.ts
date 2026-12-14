export class AppError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}
export const bad = (m: string) => new AppError(400, m);
export const notFound = (m = 'Not found') => new AppError(404, m);

import { z } from 'zod';
export function parse<T extends z.ZodTypeAny>(schema: T, data: unknown): z.infer<T> {
  const r = schema.safeParse(data ?? {});
  if (!r.success) throw bad(r.error.issues[0]?.message ?? 'Invalid input');
  return r.data;
}
