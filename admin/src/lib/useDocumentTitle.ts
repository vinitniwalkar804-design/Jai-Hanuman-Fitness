import { useEffect } from 'react';
import { env } from './env';

/**
 * Keeps the document title in sync with the active route.
 * SEO metadata beyond the title is added in the public-site phase.
 */
export function useDocumentTitle(title: string): void {
  useEffect(() => {
    const previousTitle = document.title;
    document.title = `${title} | ${env.appName}`;

    return () => {
      document.title = previousTitle;
    };
  }, [title]);
}
