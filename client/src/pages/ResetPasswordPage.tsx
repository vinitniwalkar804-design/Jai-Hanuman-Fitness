import { useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { AuthLayout } from '../components/auth/AuthLayout';
import { FormField } from '../components/auth/FormField';
import { useAuth } from '../lib/AuthContext';
import { getErrorMessage } from '../lib/errors';
import { passwordProblem } from '../lib/password';

export default function ResetPasswordPage() {
  const { api, logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const token = new URLSearchParams(location.search).get('token') ?? '';
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);

    const problem = passwordProblem(password);

    if (problem) {
      setError(`Password: ${problem}`);
      return;
    }

    if (password !== confirmPassword) {
      setError('The password confirmation does not match.');
      return;
    }

    setSubmitting(true);

    try {
      await api.resetPassword({ token, password });

      try {
        await logout();
      } catch {
        // The reset already revoked server sessions; the local session is cleared regardless.
      }

      navigate('/login', {
        replace: true,
        state: {
          notice: 'Password reset. Sign in with your new password.',
        },
      });
    } catch (caught) {
      setError(getErrorMessage(caught, 'The password could not be reset. Request a new link.'));
    } finally {
      setSubmitting(false);
    }
  }

  if (!token) {
    return (
      <AuthLayout
        title="Reset password"
        documentTitle="Reset password"
        lede="This reset link is missing its token."
      >
        <h2>Link not valid</h2>
        <p className="form-error" role="alert">
          Request a new password reset link to continue.
        </p>
        <p className="auth-links">
          <Link to="/forgot-password">Request a new link</Link>
        </p>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout
      title="Choose a new password"
      documentTitle="Reset password"
      lede="Set a new password for your account. Existing sessions are signed out when it changes."
      aside={
        <>
          <h2>Make it strong</h2>
          <p>Use 8-72 characters with at least one letter and one number, and no spaces.</p>
          <p className="placeholder-note">
            Reset links are single-use. If this one has expired, request a fresh link from the
            forgot-password page.
          </p>
        </>
      }
    >
      <h2>New password</h2>

      {error ? (
        <p className="form-error" role="alert">
          {error}
        </p>
      ) : null}

      <form className="auth-form" onSubmit={handleSubmit} noValidate>
        <FormField
          label="New password"
          type="password"
          name="password"
          autoComplete="new-password"
          hint="8-72 characters with at least one letter and one number."
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          required
        />
        <FormField
          label="Confirm new password"
          type="password"
          name="confirmPassword"
          autoComplete="new-password"
          value={confirmPassword}
          onChange={(event) => setConfirmPassword(event.target.value)}
          required
        />

        <button type="submit" className="button button--primary" disabled={submitting}>
          {submitting ? 'Resetting...' : 'Reset password'}
        </button>
      </form>

      <p className="auth-links">
        <span>Need a new link?</span>
        <Link to="/forgot-password">Request one</Link>
      </p>
    </AuthLayout>
  );
}
