import { useState, type FormEvent } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { AuthLayout } from '../components/auth/AuthLayout';
import { FormField } from '../components/auth/FormField';
import { LoadingState } from '../components/ui/LoadingState';
import { useAuth } from '../lib/AuthContext';
import { getErrorCode, getErrorMessage } from '../lib/errors';

interface LoginLocationState {
  from?: string;
  notice?: string;
  email?: string;
}

export default function LoginPage() {
  const { login, status } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const state = location.state as LoginLocationState | null;
  const redirectTo = typeof state?.from === 'string' ? state.from : '/account';
  const [email, setEmail] = useState(typeof state?.email === 'string' ? state.email : '');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [errorCode, setErrorCode] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  if (status === 'restoring') {
    return <LoadingState label="Checking your session" />;
  }

  if (status === 'authenticated') {
    return <Navigate to={redirectTo} replace />;
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setErrorCode(null);
    setSubmitting(true);

    try {
      await login({ email: email.trim(), password });
      navigate(redirectTo, { replace: true });
    } catch (caught) {
      setError(getErrorMessage(caught, 'Sign-in failed. Please try again.'));
      setErrorCode(getErrorCode(caught) ?? null);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <AuthLayout
      title="Sign in"
      documentTitle="Sign in"
      lede="Access your member account to manage your profile and keep your training details current."
      aside={
        <>
          <h2>Member portal</h2>
          <p>
            The portal is the secure front door for member features. Plans, payments, attendance and
            personal training are available after sign-in and are always authorised by the server.
          </p>
          <p className="placeholder-note">
            Your access token stays in memory. The refresh credential is an HttpOnly cookie that
            JavaScript cannot read.
          </p>
        </>
      }
    >
      <h2>Welcome back</h2>

      {typeof state?.notice === 'string' ? (
        <p className="form-notice" role="status">
          {state.notice}
        </p>
      ) : null}

      {error ? (
        <div className="form-error" role="alert">
          <p>{error}</p>
          {errorCode === 'EMAIL_NOT_VERIFIED' ? (
            <Link to={`/verify-email?email=${encodeURIComponent(email.trim())}`}>
              Verify your email address
            </Link>
          ) : null}
        </div>
      ) : null}

      <form className="auth-form" onSubmit={handleSubmit} noValidate>
        <FormField
          label="Email address"
          type="email"
          name="email"
          autoComplete="email"
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          required
        />
        <FormField
          label="Password"
          type="password"
          name="password"
          autoComplete="current-password"
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          required
        />

        <div className="auth-form__meta">
          <Link to="/forgot-password">Forgot your password?</Link>
        </div>

        <button type="submit" className="button button--primary" disabled={submitting}>
          {submitting ? 'Signing in...' : 'Sign in'}
        </button>
      </form>

      <p className="auth-links">
        <span>New to Jai Hanuman Fitness?</span>
        <Link to="/register">Create an account</Link>
      </p>
    </AuthLayout>
  );
}
