export function isDuplicateKeyError(error: unknown): error is { code: number } {
  return (
    typeof error === 'object' && error !== null && (error as { code?: unknown }).code === 11000
  );
}
