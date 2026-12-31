const DURATION_PATTERN = /^(\d+)([smhd])$/;

const UNIT_TO_MS = {
  s: 1_000,
  m: 60_000,
  h: 3_600_000,
  d: 86_400_000,
} as const;

/** Parses a compact duration such as `15m`, `12h` or `7d` into milliseconds. */
export function parseDurationMs(value: string): number {
  const match = DURATION_PATTERN.exec(value.trim());

  if (!match) {
    throw new Error(`Invalid duration: ${value}`);
  }

  const amount = Number(match[1]);
  const unit = match[2] as keyof typeof UNIT_TO_MS;

  return amount * UNIT_TO_MS[unit];
}

export function parseDurationSeconds(value: string): number {
  return Math.floor(parseDurationMs(value) / 1_000);
}
