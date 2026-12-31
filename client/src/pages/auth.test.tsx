import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import App from '../App';
import { ApiError } from '../lib/apiClient';
import { authApi, type AuthUser } from '../lib/auth';

const member: AuthUser = {
  id: 'user-1',
  fullName: 'Asha Rao',
  email: 'asha@example.com',
  phone: '+919876543210',
  role: 'member',
  isActive: true,
  isEmailVerified: true,
  lastLoginAt: null,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
};

function renderApp(initialEntries: string[] = ['/'], restoreOnMount = false) {
  return render(
    <MemoryRouter initialEntries={initialEntries}>
      <App auth={authApi} restoreOnMount={restoreOnMount} />
    </MemoryRouter>,
  );
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('authentication flows', () => {
  it('redirects a protected route to sign-in and returns after login', async () => {
    const user = userEvent.setup();
    const login = vi.spyOn(authApi, 'login').mockResolvedValue({
      accessToken: 'memory-token',
      expiresIn: 900,
      user: member,
    });

    renderApp(['/account']);

    expect(await screen.findByRole('heading', { level: 1, name: 'Sign in' })).toBeInTheDocument();

    await user.type(screen.getByLabelText('Email address'), ' asha@example.com ');
    await user.type(screen.getByLabelText('Password'), 'Strong123');
    await user.click(screen.getByRole('button', { name: 'Sign in' }));

    expect(
      await screen.findByRole('heading', { level: 1, name: 'My account' }),
    ).toBeInTheDocument();
    expect(login).toHaveBeenCalledWith({ email: 'asha@example.com', password: 'Strong123' });
    expect(screen.getByRole('link', { name: 'Member area' })).toHaveAttribute('href', '/account');
  });

  it('links to email verification when sign-in reports an unverified address', async () => {
    const user = userEvent.setup();
    vi.spyOn(authApi, 'login').mockRejectedValue(
      new ApiError('Verify your email before signing in.', {
        status: 403,
        code: 'EMAIL_NOT_VERIFIED',
      }),
    );

    renderApp(['/login']);

    await screen.findByRole('heading', { level: 1, name: 'Sign in' });
    await user.type(screen.getByLabelText('Email address'), 'asha@example.com');
    await user.type(screen.getByLabelText('Password'), 'Strong123');
    await user.click(screen.getByRole('button', { name: 'Sign in' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Verify your email before signing in.',
    );
    expect(screen.getByRole('link', { name: 'Verify your email address' })).toHaveAttribute(
      'href',
      '/verify-email?email=asha%40example.com',
    );
  });

  it('validates password confirmation before registering', async () => {
    const user = userEvent.setup();
    const register = vi.spyOn(authApi, 'register');

    renderApp(['/register']);

    await screen.findByRole('heading', { level: 1, name: 'Create your account' });
    await user.type(screen.getByLabelText('Full name'), 'Asha Rao');
    await user.type(screen.getByLabelText('Email address'), 'asha@example.com');
    await user.type(screen.getByLabelText('Password'), 'Strong123');
    await user.type(screen.getByLabelText('Confirm password'), 'Different123');
    await user.click(screen.getByRole('button', { name: 'Create account' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'The password confirmation does not match.',
    );
    expect(register).not.toHaveBeenCalled();
  });

  it('registers an account and moves to email verification', async () => {
    const user = userEvent.setup();
    const register = vi.spyOn(authApi, 'register').mockResolvedValue({
      user: { ...member, isEmailVerified: false },
      emailVerificationSent: true,
      message: 'Account created.',
      devCode: '123456',
    });

    renderApp(['/register']);

    await screen.findByRole('heading', { level: 1, name: 'Create your account' });
    await user.type(screen.getByLabelText('Full name'), 'Asha Rao');
    await user.type(screen.getByLabelText('Email address'), 'asha@example.com');
    await user.type(screen.getByLabelText('Phone number'), '+919876543210');
    await user.type(screen.getByLabelText('Password'), 'Strong123');
    await user.type(screen.getByLabelText('Confirm password'), 'Strong123');
    await user.click(screen.getByRole('button', { name: 'Create account' }));

    expect(
      await screen.findByRole('heading', { level: 1, name: 'Verify your email' }),
    ).toBeInTheDocument();
    expect(screen.getByText('123456')).toBeInTheDocument();
    expect(register).toHaveBeenCalledWith({
      fullName: 'Asha Rao',
      email: 'asha@example.com',
      phone: '+919876543210',
      password: 'Strong123',
    });
  });

  it('verifies an email code and returns to sign-in', async () => {
    const user = userEvent.setup();
    const verifyEmail = vi.spyOn(authApi, 'verifyEmail').mockResolvedValue(member);

    renderApp(['/verify-email?email=asha%40example.com']);

    await screen.findByRole('heading', { level: 1, name: 'Verify your email' });
    await user.type(screen.getByLabelText('Verification code'), '654321');
    await user.click(screen.getByRole('button', { name: 'Verify email' }));

    expect(await screen.findByRole('heading', { level: 1, name: 'Sign in' })).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent(
      'Email verified. Sign in with your new account.',
    );
    expect(verifyEmail).toHaveBeenCalledWith({
      email: 'asha@example.com',
      code: '654321',
    });
  });

  it('restores an existing session before rendering a protected page', async () => {
    const restore = vi.spyOn(authApi, 'restoreSession').mockResolvedValue(member);

    renderApp(['/account'], true);

    expect(
      await screen.findByRole('heading', { level: 1, name: 'My account' }),
    ).toBeInTheDocument();
    expect(restore).toHaveBeenCalledTimes(1);
  });
});
