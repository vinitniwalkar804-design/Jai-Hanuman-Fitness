import { useState, type FormEvent } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { AuthLayout } from '../components/auth/AuthLayout';
import { FormField } from '../components/auth/FormField';
import { LoadingState } from '../components/ui/LoadingState';
import { useAuth } from '../lib/AuthContext';
import { getErrorMessage } from '../lib/errors';
import { passwordProblem } from '../lib/password';

export default function RegisterPage() {
  const { register, status } = useAuth();
  const navigate = useNavigate();
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  if (status === 'restoring') {
    return <LoadingState label="Checking your session" />;
  }

  if (status === 'authenticated') {
    return <Navigate to="/account" replace />;
  }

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
      const trimmedPhone = phone.trim();
      const result = await register({
        fullName: fullName.trim(),
        email: email.trim(),
        password,
        ...(trimmedPhone ? { phone: trimmedPhone } : {}),
      });

      navigate(`/verify-email?email=${encodeURIComponent(email.trim())}`, {
        replace: true,
        state: {
          devCode: result.devCode,
          verificationSent: result.emailVerificationSent,
        },
      });
    } catch (caught) {
      setError(getErrorMessage(caught, 'Account creation failed. Please try again.'));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <AuthLayout
      title="Create your account"
      documentTitle="Create account"
      lede="Create a member account, verify your email, then sign in to the member portal."
      aside={
        <>
          <h2>What happens next</h2>
          <ol className="auth-steps">
            <li>Create your account with a valid email address.</li>
            <li>Enter the verification code sent to that inbox.</li>
            <li>Sign in and keep your contact details up to date.</li>
          </ol>
          <p className="placeholder-note">
            Membership plans and payments are not collected here. After verification and sign-in,
            those modules are managed in the member portal with server-side pricing and payment
            verification.
          </p>
        </>
      }
    >
      <h2>Your details</h2>

      {error ? (
        <p className="form-error" role="alert">
          {error}
        </p>
      ) : null}

      <form className="auth-form" onSubmit={handleSubmit} noValidate>
        <FormField
          label="Full name"
          name="fullName"
          autoComplete="name"
          minLength={2}
          maxLength={80}
          value={fullName}
          onChange={(event) => setFullName(event.target.value)}
          required
        />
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
          label="Phone number"
          type="tel"
          name="phone"
          autoComplete="tel"
          hint="Optional. Use an international format such as +919876543210."
          value={phone}
          onChange={(event) => setPhone(event.target.value)}
        />
        <FormField
          label="Password"
          type="password"
          name="password"
          autoComplete="new-password"
          hint="8-72 characters with at least one letter and one number."
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          required
        />
        <FormField
          label="Confirm password"
          type="password"
          name="confirmPassword"
          autoComplete="new-password"
          value={confirmPassword}
          onChange={(event) => setConfirmPassword(event.target.value)}
          required
        />

        <button type="submit" className="button button--primary" disabled={submitting}>
          {submitting ? 'Creating account...' : 'Create account'}
        </button>
      </form>

      <p className="auth-links">
        <span>Already have an account?</span>
        <Link to="/login">Sign in</Link>
      </p>
    </AuthLayout>
  );
}
