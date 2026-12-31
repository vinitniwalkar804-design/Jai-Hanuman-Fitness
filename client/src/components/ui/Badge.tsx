import type { ReactNode } from 'react';

export type BadgeTone = 'neutral' | 'brand' | 'success' | 'warning';

interface BadgeProps {
  children: ReactNode;
  tone?: BadgeTone;
}

export function Badge({ children, tone = 'neutral' }: BadgeProps) {
  const className = tone === 'neutral' ? 'badge' : `badge badge--${tone}`;

  return <span className={className}>{children}</span>;
}
