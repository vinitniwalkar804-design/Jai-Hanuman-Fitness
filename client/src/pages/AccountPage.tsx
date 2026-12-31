import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { Badge } from '../components/ui/Badge';
import { Card } from '../components/ui/Card';
import { LoadingState } from '../components/ui/LoadingState';
import { PageHeader } from '../components/ui/PageHeader';
import { useAuth } from '../lib/AuthContext';
import { getErrorMessage } from '../lib/errors';
import { useDocumentTitle } from '../lib/useDocumentTitle';

function formatDate(value: string | null): string {
  if (!value) {
    return 'Not yet';
  }

  return new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' }).format(new Date(value));
}

export default function AccountPage() {
  const { user, status, updateProfile, logout, logoutAll } = useAuth();
  const navigate = useNavigate();
  const [fullName, setFullName] = useState(user?.fullName ?? '');
  const [phone, setPhone] = useState(user?.phone ?? '');
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [signingOut, setSigningOut] = useState<'one' | 'all' | null>(null);

  useDocumentTitle('My account');

  if (status === 'restoring' || !user) {
    return <LoadingState label="Loading your account" />;
  }

  async function handleSave(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setNotice(null);
    setSaving(true);

    try {
      const updated = await updateProfile({
        fullName: fullName.trim(),
        phone: phone.trim() ? phone.trim() : null,
      });
      setFullName(updated.fullName);
      setPhone(updated.phone ?? '');
      setNotice('Profile updated.');
    } catch (caught) {
      setError(getErrorMessage(caught, 'Your profile could not be updated. Please try again.'));
    } finally {
      setSaving(false);
    }
  }

  async function handleSignOut(allDevices: boolean) {
    setSigningOut(allDevices ? 'all' : 'one');

    try {
      await (allDevices ? logoutAll() : logout());
    } catch {
      // Local credentials are cleared even if the server call fails.
    }

    navigate('/login', {
      replace: true,
      state: {
        notice: allDevices
          ? 'You have been signed out on all devices.'
          : 'You have been signed out.',
      },
    });
  }

  return (
    <>
      <PageHeader
        eyebrow="Member portal"
        title="My account"
        lede="Keep your contact details current. Email changes and password resets have their own verification flows."
      />

      <div className="page-body">
        <div className="container account-grid">
          <Card className="account-summary">
            <div className="account-summary__head">
              <div className="account-avatar" aria-hidden="true">
                {user.fullName.slice(0, 1).toUpperCase()}
              </div>
              <div>
                <h2>{user.fullName}</h2>
                <p>{user.email}</p>
              </div>
            </div>

            <dl className="account-facts">
              <div>
                <dt>Role</dt>
                <dd>
                  <Badge>{user.role}</Badge>
                </dd>
              </div>
              <div>
                <dt>Email status</dt>
                <dd>
                  <Badge tone={user.isEmailVerified ? 'success' : 'warning'}>
                    {user.isEmailVerified ? 'Verified' : 'Not verified'}
                  </Badge>
                </dd>
              </div>
              <div>
                <dt>Member since</dt>
                <dd>{formatDate(user.createdAt)}</dd>
              </div>
              <div>
                <dt>Last sign-in</dt>
                <dd>{formatDate(user.lastLoginAt)}</dd>
              </div>
            </dl>
          </Card>

          <Card className="account-profile">
            <h2>Profile details</h2>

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

            <form className="auth-form" onSubmit={handleSave} noValidate>
              <div className="form-field">
                <label htmlFor="account-email">Email address</label>
                <input id="account-email" type="email" value={user.email} disabled />
                <p className="form-field__hint">
                  Email changes are not enabled in this phase. Contact the gym to update it.
                </p>
              </div>

              <div className="form-field">
                <label htmlFor="account-full-name">Full name</label>
                <input
                  id="account-full-name"
                  name="fullName"
                  autoComplete="name"
                  minLength={2}
                  maxLength={80}
                  value={fullName}
                  onChange={(event) => setFullName(event.target.value)}
                  required
                />
              </div>

              <div className="form-field">
                <label htmlFor="account-phone">Phone number</label>
                <input
                  id="account-phone"
                  type="tel"
                  name="phone"
                  autoComplete="tel"
                  value={phone}
                  onChange={(event) => setPhone(event.target.value)}
                />
              </div>

              <button type="submit" className="button button--primary" disabled={saving}>
                {saving ? 'Saving...' : 'Save changes'}
              </button>
            </form>
          </Card>

          <Card className="account-sessions">
            <h2>Signed-in devices</h2>
            <p>
              Sign out of this device, or sign out everywhere. Signing out everywhere revokes
              refresh access on every device.
            </p>
            <div className="auth-actions">
              <button
                type="button"
                className="button button--ghost"
                onClick={() => void handleSignOut(false)}
                disabled={signingOut !== null}
              >
                {signingOut === 'one' ? 'Signing out...' : 'Sign out'}
              </button>
              <button
                type="button"
                className="button button--ghost"
                onClick={() => void handleSignOut(true)}
                disabled={signingOut !== null}
              >
                {signingOut === 'all' ? 'Signing out...' : 'Sign out of all devices'}
              </button>
            </div>
          </Card>
        </div>
      </div>
    </>
  );
}
