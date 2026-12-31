import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { useAdminAuth } from '../../lib/AdminAuthContext';
import { LoadingState } from '../ui/LoadingState';

export function RequireAdmin() {
  const { status } = useAdminAuth();
  const location = useLocation();
  const from = `${location.pathname}${location.search}`;

  if (status === 'restoring') {
    return <LoadingState label="Restoring admin session" />;
  }

  if (status !== 'authenticated') {
    return <Navigate to="/login" replace state={{ from }} />;
  }

  return <Outlet />;
}
