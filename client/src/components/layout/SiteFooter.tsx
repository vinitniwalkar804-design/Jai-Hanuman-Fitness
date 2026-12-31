import { Link } from 'react-router-dom';
import { env } from '../../lib/env';
import { primaryNav } from '../../navigation';
import { Badge } from '../ui/Badge';

export function SiteFooter() {
  const year = new Date().getFullYear();

  return (
    <footer className="site-footer">
      <div className="container site-footer__grid">
        <div className="site-footer__brand">
          <p className="brand__name">{env.appName}</p>
          <p>
            A strength-first gym built around coaching, consistency and community. The public
            website, member portal and admin console share one connected platform.
          </p>
          <Badge tone="success">Member platform live</Badge>
        </div>

        <nav aria-label="Footer">
          <h2 className="footer__heading">Explore</h2>
          <ul className="site-footer__links">
            {primaryNav.map((item) => (
              <li key={item.to}>
                <Link to={item.to}>{item.label}</Link>
              </li>
            ))}
          </ul>
        </nav>

        <div>
          <h2 className="footer__heading">Visit</h2>
          <p className="site-footer__links">
            Address, phone and opening hours will be published before launch.
          </p>
          <p className="site-footer__links">
            <Link to="/contact">Contact the gym</Link>
          </p>
        </div>
      </div>

      <div className="container site-footer__legal">
        <p>© {year} Jai Hanuman Fitness. All rights reserved.</p>
        <p>Memberships, attendance, payments and personal training online.</p>
      </div>
    </footer>
  );
}
