import type { ReactNode } from 'react';

interface PanelProps {
  children: ReactNode;
  className?: string;
  as?: 'section' | 'div' | 'article';
}

export function Panel({ children, className, as: Element = 'section' }: PanelProps) {
  const classes = className ? `panel ${className}` : 'panel';

  return <Element className={classes}>{children}</Element>;
}
