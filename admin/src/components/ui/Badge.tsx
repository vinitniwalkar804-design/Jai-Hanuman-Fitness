import type { ReactNode } from 'react';

export type BadgeTone = 'neutral' | 'brand';

interface BadgeProps {
  children: ReactNode;
  tone?: BadgeTone;
}

export function Badge({ children, tone = 'neutral' }: BadgeProps) {
  const className = tone === 'brand' ? 'badge badge--brand' : 'badge';

  return <span className={className}>{children}</span>;
}
