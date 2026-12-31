import { Suspense, useEffect, useRef, useState } from 'react';
import { Outlet } from 'react-router-dom';
import { LoadingState } from '../ui/LoadingState';
import { Sidebar } from './Sidebar';
import { TopBar } from './TopBar';

export function AdminLayout() {
  const [navOpen, setNavOpen] = useState(false);
  const menuButtonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!navOpen) {
      return;
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setNavOpen(false);
        menuButtonRef.current?.focus();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [navOpen]);

  return (
    <div className="admin-shell">
      <a className="skip-link" href="#admin-content">
        Skip to main content
      </a>

      <Sidebar open={navOpen} onClose={() => setNavOpen(false)} />

      {navOpen ? (
        <button
          type="button"
          className="sidebar-scrim"
          aria-label="Close navigation"
          onClick={() => setNavOpen(false)}
        />
      ) : null}

      <div className="admin-main">
        <TopBar
          navOpen={navOpen}
          onToggleNav={() => setNavOpen((open) => !open)}
          menuButtonRef={menuButtonRef}
        />

        <main id="admin-content" className="admin-content" tabIndex={-1}>
          <Suspense fallback={<LoadingState label="Loading module" />}>
            <Outlet />
          </Suspense>
        </main>

        <footer className="admin-footer">
          <p>Administrator console for Jai Hanuman Fitness.</p>
        </footer>
      </div>
    </div>
  );
}
