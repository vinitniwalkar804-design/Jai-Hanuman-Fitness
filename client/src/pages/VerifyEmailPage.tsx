import { useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { AuthLayout } from '../components/auth/AuthLayout';
import { FormField } from '../components/auth/FormField';
import { useAuth } from '../lib/AuthContext';
import { getErrorMessage } from '../lib/errors';

interface VerifyLocationState {
  devCode?: string;
  verificationSent?: boolean;
}

export default function VerifyEmailPage() {
  const { api } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const state = location.state as VerifyLocationState | null;
  const initialEmail = new URLSearchParams(location.search).get('email') ?? '';
  const [email, setEmail] = useState(initialEmail);
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(
    state?.verificationSent === false
      ? 'Your account was created, but the verification email could not be sent. Use resend below.'
      : null,
  );
  const [submitting, setSubmitting] = useState(false);
  const [resending, setResending] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setNotice(null);
    setSubmitting(true);

    try {
      await api.verifyEmail({ email: email.trim(), code: code.trim() });
      navigate('/login', {
        replace: true,
        state: {
          email: email.trim(),
          notice: 'Email verified. Sign in with your new account.',
        },
      });
    } catch (caught) {
      setError(getErrorMessage(caught, 'Verification failed. Please try again.'));
    } finally {
      setSubmitting(false);
    }
  }

  async function handleResend() {
    setError(null);
    setNotice(null);
    setResending(true);

    try {
      await api.resendVerification({ email: email.trim() });
      setNotice('If this account needs verification, a new code has been sent.');
    } catch (caught) {
      setError(getErrorMessage(caught, 'The code could not be resent. Please try again.'));
    } finally {
      setResending(false);
    }
  }

  return (
    <AuthLayout
      title="Verify your email"
      documentTitle="Verify email"
      lede="Enter the verification code from your inbox. Codes are single-use and expire."
      aside={
        <>
          <h2>Check the inbox</h2>
          <p>
            The code is sent to the email address on the account. If it does not arrive, check the
            spam folder before requesting another code.
          </p>
          <p className="placeholder-note">
            Resends are rate limited and cool down after each request. The response never confirms
            whether an email is registered.
          </p>
        </>
      }
    >
      <h2>Enter your code</h2>

      {state?.devCode ? (
        <p className="form-notice" role="status">
          Development code: <strong>{state.devCode}</strong>
        </p>
      ) : null}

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
        <FormField
          label="Verification code"
          name="code"
          inputMode="numeric"
          autoComplete="one-time-code"
          pattern="[0-9]*"
          maxLength={8}
          hint="Enter the numeric code from the verification email."
          value={code}
          onChange={(event) => setCode(event.target.value)}
          required
        />

        <div className="auth-actions">
          <button type="submit" className="button button--primary" disabled={submitting}>
            {submitting ? 'Verifying...' : 'Verify email'}
          </button>
          <button
            type="button"
            className="button button--ghost"
            onClick={handleResend}
            disabled={resending || email.trim().length === 0}
          >
            {resending ? 'Sending...' : 'Resend code'}
          </button>
        </div>
      </form>

      <p className="auth-links">
        <span>Already verified?</span>
        <Link to="/login">Sign in</Link>
      </p>
    </AuthLayout>
  );
}
