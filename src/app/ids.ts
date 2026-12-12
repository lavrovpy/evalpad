// The two impure inputs of the review reducer, kept in one place: the time and new ids.

export const now = (): string => new Date().toISOString();

export const newId = (): string => crypto.randomUUID().replaceAll("-", "").slice(0, 12);
