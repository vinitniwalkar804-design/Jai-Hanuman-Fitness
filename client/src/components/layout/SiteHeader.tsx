import { useEffect, useRef, useState } from 'react';
import { Link, NavLink } from 'react-router-dom';
import { useAuth } from '../../lib/AuthContext';
import { useNotifications } from '../../lib/NotificationContext';
import { env } from '../../lib/env';
import { primaryNav } from '../../navigation';

export function SiteHeader() {
  const { status, user } = useAuth();
  const { unreadCount } = useNotifications();
  const [menuOpen, setMenuOpen] = useState(false);
  const toggleRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!menuOpen) {
      return;
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setMenuOpen(false);
        toggleRef.current?.focus();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [menuOpen]);

  return (
    <header className="site-header">
      <div className="container site-header__inner">
        <Link to="/" className="brand" aria-label={`${env.appName} home`}>
          <span className="brand__mark" aria-hidden="true">
            JH
          </span>
          <span className="brand__text">
            <span className="brand__name">Jai Hanuman</span>
            <span className="brand__suffix">Fitness</span>
          </span>
        </Link>

        <button
          ref={toggleRef}
          type="button"
          className="nav-toggle"
          aria-expanded={menuOpen}
          aria-controls="primary-navigation"
          onClick={() => setMenuOpen((open) => !open)}
        >
          {menuOpen ? 'Close' : 'Menu'}
        </button>

        <nav
          id="primary-navigation"
          className={`site-nav${menuOpen ? ' is-open' : ''}`}
          aria-label="Primary"
        >
          <ul className="site-nav__list">
            {primaryNav.map((item) => (
              <li key={item.to}>
                <NavLink
                  to={item.to}
                  end={item.end}
                  onClick={() => setMenuOpen(false)}
                  className={({ isActive }) =>
                    isActive ? 'site-nav__link is-active' : 'site-nav__link'
                  }
                >
                  {item.label}
                </NavLink>
              </li>
            ))}
          </ul>
          {status === 'authenticated' ? (
            <div className="site-nav__member">
              <NavLink
                to="/attendance"
                onClick={() => setMenuOpen(false)}
                className={({ isActive }) =>
                  isActive ? 'site-nav__link is-active' : 'site-nav__link'
                }
              >
                Attendance
              </NavLink>
              <NavLink
                to="/messages"
                onClick={() => setMenuOpen(false)}
                className={({ isActive }) =>
                  isActive ? 'site-nav__link is-active' : 'site-nav__link'
                }
              >
                Messages
              </NavLink>
              <NavLink
                to="/notifications"
                onClick={() => setMenuOpen(false)}
                className={({ isActive }) =>
                  isActive ? 'site-nav__link is-active' : 'site-nav__link'
                }
              >
                Alerts{unreadCount > 0 ? ` (${unreadCount})` : ''}
              </NavLink>
              {user?.role === 'trainer' ? (
                <NavLink
                  to="/trainer"
                  onClick={() => setMenuOpen(false)}
                  className={({ isActive }) =>
                    isActive ? 'site-nav__link is-active' : 'site-nav__link'
                  }
                >
                  Trainer desk
                </NavLink>
              ) : null}
              {user?.role === 'member' ? (
                <NavLink
                  to="/training"
                  onClick={() => setMenuOpen(false)}
                  className={({ isActive }) =>
                    isActive ? 'site-nav__link is-active' : 'site-nav__link'
                  }
                >
                  Training
                </NavLink>
              ) : null}
              <NavLink
                to="/billing"
                onClick={() => setMenuOpen(false)}
                className={({ isActive }) =>
                  isActive ? 'site-nav__link is-active' : 'site-nav__link'
                }
              >
                Billing
              </NavLink>
              <Link
                to="/account"
                className="button button--ghost site-nav__account"
                onClick={() => setMenuOpen(false)}
              >
                Member area
              </Link>
            </div>
          ) : (
            <Link
              to="/login"
              className="button button--ghost site-nav__account"
              onClick={() => setMenuOpen(false)}
            >
              Sign in
            </Link>
          )}
          <Link
            to="/membership"
            className="button button--primary site-nav__cta"
            onClick={() => setMenuOpen(false)}
          >
            Become a member
          </Link>
        </nav>
      </div>
    </header>
  );
}
