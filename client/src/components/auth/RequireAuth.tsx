import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { useAuth } from '../../lib/AuthContext';
import { LoadingState } from '../ui/LoadingState';

export function RequireAuth() {
  const { status } = useAuth();
  const location = useLocation();
  const from = `${location.pathname}${location.search}`;

  if (status === 'restoring') {
    return <LoadingState label="Restoring your session" />;
  }

  if (status !== 'authenticated') {
    return <Navigate to="/login" replace state={{ from }} />;
  }

  return <Outlet />;
}
