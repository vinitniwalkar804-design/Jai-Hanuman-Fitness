import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import App from './App';
import { ApiError } from './lib/apiClient';
import { adminAuthApi, type AuthUser } from './lib/auth';

const admin: AuthUser = {
  id: 'admin-1',
  fullName: 'Site Admin',
  email: 'admin@example.com',
  phone: null,
  role: 'admin',
  isActive: true,
  isEmailVerified: true,
  lastLoginAt: null,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
};

function renderApp(initialEntries: string[] = ['/dashboard']) {
  return render(
    <MemoryRouter initialEntries={initialEntries}>
      <App auth={adminAuthApi} />
    </MemoryRouter>,
  );
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('admin authentication flows', () => {
  it('redirects an anonymous visit to the login screen and opens the dashboard after login', async () => {
    const user = userEvent.setup();
    vi.spyOn(adminAuthApi, 'restoreSession').mockResolvedValue(null);
    const login = vi.spyOn(adminAuthApi, 'login').mockResolvedValue({
      accessToken: 'admin-token',
      expiresIn: 900,
      user: admin,
    });

    renderApp();

    expect(
      await screen.findByRole('heading', { level: 1, name: 'Admin sign in' }),
    ).toBeInTheDocument();
    await waitFor(() => expect(document.title).toBe('Admin sign in | Jai Hanuman Fitness Admin'));

    await user.type(screen.getByLabelText('Email address'), ' admin@example.com ');
    await user.type(screen.getByLabelText('Password'), 'Strong123');
    await user.click(screen.getByRole('button', { name: 'Sign in' }));

    expect(await screen.findByRole('heading', { level: 1, name: 'Dashboard' })).toBeInTheDocument();
    expect(login).toHaveBeenCalledWith({ email: 'admin@example.com', password: 'Strong123' });
    expect(screen.getByText('Site Admin')).toBeInTheDocument();
  });

  it('shows inline validation and does not sign in with incomplete credentials', async () => {
    const user = userEvent.setup();
    vi.spyOn(adminAuthApi, 'restoreSession').mockResolvedValue(null);
    const login = vi.spyOn(adminAuthApi, 'login');

    renderApp();

    await screen.findByRole('heading', { level: 1, name: 'Admin sign in' });
    await user.click(screen.getByRole('button', { name: 'Sign in' }));

    expect(await screen.findByText('Enter your email address.')).toBeInTheDocument();
    expect(screen.getByText('Enter your password.')).toBeInTheDocument();
    expect(login).not.toHaveBeenCalled();
  });

  it('shows the server rejection when an account cannot use the admin console', async () => {
    const user = userEvent.setup();
    vi.spyOn(adminAuthApi, 'restoreSession').mockResolvedValue(null);
    vi.spyOn(adminAuthApi, 'login').mockRejectedValue(
      new ApiError('This account is not allowed to use the admin console.', {
        status: 403,
        code: 'ADMIN_ACCESS_REQUIRED',
      }),
    );

    renderApp();

    await screen.findByRole('heading', { level: 1, name: 'Admin sign in' });
    await user.type(screen.getByLabelText('Email address'), 'member@example.com');
    await user.type(screen.getByLabelText('Password'), 'Strong123');
    await user.click(screen.getByRole('button', { name: 'Sign in' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'This account is not allowed to use the admin console.',
    );
    expect(screen.queryByRole('heading', { name: 'Dashboard' })).not.toBeInTheDocument();
  });

  it('signs out from the top bar and returns to the login screen', async () => {
    const user = userEvent.setup();
    vi.spyOn(adminAuthApi, 'restoreSession').mockResolvedValue(admin);
    const logout = vi.spyOn(adminAuthApi, 'logout').mockResolvedValue();

    renderApp();

    await screen.findByRole('heading', { level: 1, name: 'Dashboard' });
    await user.click(screen.getByRole('button', { name: 'Sign out' }));

    expect(
      await screen.findByRole('heading', { level: 1, name: 'Admin sign in' }),
    ).toBeInTheDocument();
    expect(logout).toHaveBeenCalledTimes(1);
  });
});
