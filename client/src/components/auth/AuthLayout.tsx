import type { ReactNode } from 'react';
import { Card } from '../ui/Card';
import { PageHeader } from '../ui/PageHeader';
import { useDocumentTitle } from '../../lib/useDocumentTitle';

interface AuthLayoutProps {
  title: string;
  eyebrow?: string;
  lede?: string;
  documentTitle: string;
  children: ReactNode;
  aside?: ReactNode;
}

export function AuthLayout({
  title,
  eyebrow = 'Member access',
  lede,
  documentTitle,
  children,
  aside,
}: AuthLayoutProps) {
  useDocumentTitle(documentTitle);

  return (
    <>
      <PageHeader eyebrow={eyebrow} title={title} lede={lede} />

      <div className="page-body">
        <div className={`container auth-shell${aside ? ' auth-shell--split' : ''}`}>
          <Card className="auth-card">{children}</Card>
          {aside ? <aside className="auth-aside">{aside}</aside> : null}
        </div>
      </div>
    </>
  );
}
