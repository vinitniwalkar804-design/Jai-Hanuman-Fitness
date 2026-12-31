import { useState, type RefObject } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useAdminAuth } from '../../lib/AdminAuthContext';
import { findNavGroup, findNavItem } from '../../navigation';

interface TopBarProps {
  navOpen: boolean;
  onToggleNav: () => void;
  menuButtonRef: RefObject<HTMLButtonElement | null>;
}

export function TopBar({ navOpen, onToggleNav, menuButtonRef }: TopBarProps) {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const { user, logout } = useAdminAuth();
  const [signingOut, setSigningOut] = useState(false);
  const currentItem = findNavItem(pathname);
  const currentGroup = findNavGroup(pathname);
  const heading = currentItem?.label ?? 'Admin console';

  async function handleSignOut() {
    setSigningOut(true);

    try {
      await logout();
    } catch {
      // Local credentials are cleared even if the server call fails.
    }

    navigate('/login', { replace: true });
  }

  return (
    <header className="topbar">
      <div className="topbar__inner">
        <button
          ref={menuButtonRef}
          type="button"
          className="topbar__menu"
          aria-expanded={navOpen}
          aria-controls="admin-sidebar"
          onClick={onToggleNav}
        >
          {navOpen ? 'Close' : 'Menu'}
        </button>

        <div className="topbar__context">
          <p className="topbar__group">{currentGroup?.label ?? 'Admin'}</p>
          <p className="topbar__title">{heading}</p>
        </div>

        <div className="topbar__session">
          <span className="topbar__admin">{user?.fullName ?? 'Administrator'}</span>
          <button
            type="button"
            className="topbar__signout"
            onClick={() => void handleSignOut()}
            disabled={signingOut}
          >
            {signingOut ? 'Signing out...' : 'Sign out'}
          </button>
        </div>

        <p className="topbar__environment">
          <span className="topbar__status-dot" aria-hidden="true" />
          Secure session
        </p>
      </div>
    </header>
  );
}
