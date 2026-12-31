import type { ReactNode } from 'react';

interface CardProps {
  children: ReactNode;
  className?: string;
  as?: 'div' | 'section' | 'article';
}

export function Card({ children, className, as: Element = 'section' }: CardProps) {
  const classes = className ? `card ${className}` : 'card';

  return <Element className={classes}>{children}</Element>;
}
