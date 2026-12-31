import { NavLink } from 'react-router-dom';
import { useNotifications } from '../../lib/NotificationContext';
import { env } from '../../lib/env';
import { adminNavGroups } from '../../navigation';
import { Badge } from '../ui/Badge';

interface SidebarProps {
  open: boolean;
  onClose: () => void;
}

export function Sidebar({ open, onClose }: SidebarProps) {
  const { unreadCount } = useNotifications();

  return (
    <aside
      id="admin-sidebar"
      className={`admin-sidebar${open ? ' is-open' : ''}`}
      aria-label="Admin sidebar"
    >
      <div className="sidebar__brand">
        <NavLink to="/dashboard" className="brand" aria-label={`${env.appName} admin dashboard`}>
          <span className="brand__mark" aria-hidden="true">
            JH
          </span>
          <span className="brand__text">
            <span className="brand__name">Jai Hanuman</span>
            <span className="brand__suffix">Admin console</span>
          </span>
        </NavLink>
        <button type="button" className="sidebar__close" onClick={onClose}>
          Close
        </button>
      </div>

      <nav className="sidebar__nav" aria-label="Admin sections">
        {adminNavGroups.map((group) => (
          <div key={group.label} className="sidebar__group">
            <p className="sidebar__heading">{group.label}</p>
            <ul>
              {group.items.map((item) => (
                <li key={item.to}>
                  {item.status === 'planned' ? (
                    <span className="sidebar__link sidebar__link--planned" aria-disabled="true">
                      <span>{item.label}</span>
                      <Badge>Planned</Badge>
                    </span>
                  ) : (
                    <NavLink
                      to={item.to}
                      end={item.end}
                      onClick={onClose}
                      className={({ isActive }) =>
                        isActive ? 'sidebar__link is-active' : 'sidebar__link'
                      }
                    >
                      <span>{item.label}</span>
                      {item.badge === 'notifications' && unreadCount > 0 ? (
                        <Badge tone="brand">{unreadCount}</Badge>
                      ) : null}
                    </NavLink>
                  )}
                </li>
              ))}
            </ul>
          </div>
        ))}
      </nav>
    </aside>
  );
}
