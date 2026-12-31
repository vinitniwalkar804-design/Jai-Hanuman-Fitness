import { useState, type FormEvent } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { AuthLayout } from '../components/auth/AuthLayout';
import { FormField } from '../components/auth/FormField';
import { useAuth } from '../lib/AuthContext';
import { getErrorMessage } from '../lib/errors';

export default function ForgotPasswordPage() {
  const { api } = useAuth();
  const location = useLocation();
  const initialEmail = new URLSearchParams(location.search).get('email') ?? '';
  const [email, setEmail] = useState(initialEmail);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setNotice(null);
    setSubmitting(true);

    try {
      await api.requestPasswordReset({ email: email.trim() });
      setNotice('If an account exists for that email, a password reset link has been sent.');
    } catch (caught) {
      setError(getErrorMessage(caught, 'The request could not be sent. Please try again.'));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <AuthLayout
      title="Forgot password"
      documentTitle="Forgot password"
      lede="Request a single-use reset link for the email address on your account."
      aside={
        <>
          <h2>Reset safely</h2>
          <p>
            Reset links are single-use, expire quickly, and invalidate other active sessions when
            used.
          </p>
          <p className="placeholder-note">
            For privacy, this page gives the same response whether or not an account exists.
          </p>
        </>
      }
    >
      <h2>Request a reset link</h2>

      {notice ? (
        <p className="form-notice" role="status">
          {notice}
        </p>
      ) : null}

      {error ? (
        <p className="form-error" role="alert">
          {error}
        </p>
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

        <button type="submit" className="button button--primary" disabled={submitting}>
          {submitting ? 'Sending...' : 'Send reset link'}
        </button>
      </form>

      <p className="auth-links">
        <span>Remembered your password?</span>
        <Link to="/login">Sign in</Link>
      </p>
    </AuthLayout>
  );
}
