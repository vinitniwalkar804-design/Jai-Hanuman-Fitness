import type { QueryFilter } from 'mongoose';

/** Escapes regular-expression metacharacters before a search term is used in a query. */
export function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function buildSearchFilter<T>(
  fields: ReadonlyArray<string>,
  search: string | undefined,
): QueryFilter<T> | undefined {
  const term = search?.trim();

  if (!term) {
    return undefined;
  }

  const expression = new RegExp(escapeRegex(term), 'i');
  return { $or: fields.map((field) => ({ [field]: expression })) } as QueryFilter<T>;
}
