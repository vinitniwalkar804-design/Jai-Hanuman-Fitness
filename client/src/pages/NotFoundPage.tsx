import { Link } from 'react-router-dom';
import { useDocumentTitle } from '../lib/useDocumentTitle';

export default function NotFoundPage() {
  useDocumentTitle('Page not found');

  return (
    <div className="container">
      <div className="not-found">
        <p className="not-found__code">Error 404</p>
        <h1>This page isn&apos;t in the program.</h1>
        <p className="lede">
          The address may have changed, or the page has not been built yet. Head back to the home
          page or get in touch with the gym.
        </p>
        <div className="button-row">
          <Link to="/" className="button button--primary">
            Back to home
          </Link>
          <Link to="/contact" className="button button--ghost">
            Contact the gym
          </Link>
        </div>
      </div>
    </div>
  );
}
