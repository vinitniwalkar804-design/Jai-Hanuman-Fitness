import { useState, type FormEvent } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { FormField } from '../components/auth/FormField';
import { LoadingState } from '../components/ui/LoadingState';
import { useAdminAuth } from '../lib/AdminAuthContext';
import { getErrorMessage } from '../lib/errors';
import { useDocumentTitle } from '../lib/useDocumentTitle';

interface AdminLoginLocationState {
  from?: string;
}

export default function AdminLoginPage() {
  const { login, status } = useAdminAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const state = location.state as AdminLoginLocationState | null;
  const redirectTo = typeof state?.from === 'string' ? state.from : '/dashboard';
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<{ email?: string; password?: string }>({});
  const [submitting, setSubmitting] = useState(false);

  useDocumentTitle('Admin sign in');

  if (status === 'restoring') {
    return (
      <main className="admin-auth">
        <div className="admin-auth__panel">
          <LoadingState label="Checking your session" />
        </div>
      </main>
    );
  }

  if (status === 'authenticated') {
    return <Navigate to={redirectTo} replace />;
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    const trimmedEmail = email.trim();
    const nextErrors: { email?: string; password?: string } = {};

    if (!trimmedEmail) {
      nextErrors.email = 'Enter your email address.';
    } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      nextErrors.email = 'Enter a valid email address.';
    }
    if (!password) {
      nextErrors.password = 'Enter your password.';
    }

    setFieldErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) {
      return;
    }

    setError(null);
    setSubmitting(true);

    try {
      await login({ email: trimmedEmail, password });
      navigate(redirectTo, { replace: true });
    } catch (caught) {
      setError(getErrorMessage(caught, 'Sign-in failed. Please try again.'));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <main className="admin-auth">
      <div className="admin-auth__panel">
        <div className="admin-auth__brand">
          <span className="brand__mark" aria-hidden="true">
            JH
          </span>
          <div>
            <p className="admin-auth__eyebrow">Jai Hanuman Fitness</p>
            <h1>Admin sign in</h1>
          </div>
        </div>

        <p className="admin-auth__lede">
          Sign in to manage members, schedules and daily operations.
        </p>

        {error ? (
          <p className="form-error" role="alert">
            {error}
          </p>
        ) : null}

        <form className="admin-auth__form" onSubmit={handleSubmit} noValidate>
          <FormField
            label="Email address"
            type="email"
            name="email"
            autoComplete="username"
            value={email}
            onChange={(event) => {
              setEmail(event.target.value);
              setFieldErrors((current) => ({ ...current, email: undefined }));
            }}
            error={fieldErrors.email}
            required
          />
          <FormField
            label="Password"
            type="password"
            name="password"
            autoComplete="current-password"
            value={password}
            onChange={(event) => {
              setPassword(event.target.value);
              setFieldErrors((current) => ({ ...current, password: undefined }));
            }}
            error={fieldErrors.password}
            required
          />

          <button type="submit" className="button button--primary" disabled={submitting}>
            {submitting ? 'Signing in...' : 'Sign in'}
          </button>
        </form>

        <p className="admin-auth__note">Need access? Contact your gym administrator.</p>
      </div>
    </main>
  );
}
