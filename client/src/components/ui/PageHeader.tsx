import type { ReactNode } from 'react';

interface PageHeaderProps {
  title: string;
  eyebrow?: string;
  lede?: string;
  actions?: ReactNode;
}

export function PageHeader({ title, eyebrow, lede, actions }: PageHeaderProps) {
  return (
    <header className="page-header">
      <div className="container">
        {eyebrow ? <p className="eyebrow">{eyebrow}</p> : null}
        <div className="page-header__row">
          <div>
            <h1>{title}</h1>
            {lede ? <p className="lede">{lede}</p> : null}
          </div>
          {actions ? <div className="page-header__actions">{actions}</div> : null}
        </div>
      </div>
    </header>
  );
}
