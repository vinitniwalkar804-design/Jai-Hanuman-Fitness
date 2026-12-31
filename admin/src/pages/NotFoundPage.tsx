import { Link } from 'react-router-dom';
import { useDocumentTitle } from '../lib/useDocumentTitle';

export default function NotFoundPage() {
  useDocumentTitle('Page not found');

  return (
    <div className="not-found">
      <p className="not-found__code">Error 404</p>
      <h1>No admin module at this address.</h1>
      <p>
        The route is not part of the console navigation. Return to the dashboard to continue, or
        check the path against the module map.
      </p>
      <Link to="/dashboard" className="button button--primary">
        Back to dashboard
      </Link>
    </div>
  );
}
