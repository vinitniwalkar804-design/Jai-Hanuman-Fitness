import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from './App';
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

function renderApp(initialEntries: string[] = ['/dashboard'], restoreOnMount = true) {
  return render(
    <MemoryRouter initialEntries={initialEntries}>
      <App auth={adminAuthApi} restoreOnMount={restoreOnMount} />
    </MemoryRouter>,
  );
}

beforeEach(() => {
  vi.spyOn(adminAuthApi, 'restoreSession').mockResolvedValue(admin);
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('admin application shell', () => {
  it('renders the dashboard inside the console layout', async () => {
    renderApp();

    expect(await screen.findByRole('heading', { level: 1, name: 'Dashboard' })).toBeInTheDocument();
    expect(screen.getByRole('complementary', { name: 'Admin sidebar' })).toBeInTheDocument();
    expect(screen.getByRole('navigation', { name: 'Admin sections' })).toBeInTheDocument();
    expect(screen.getByRole('main')).toHaveAttribute('id', 'admin-content');
    expect(screen.getByRole('link', { name: 'Skip to main content' })).toHaveAttribute(
      'href',
      '#admin-content',
    );
    expect(screen.getByText(/administrator console for jai hanuman fitness/i)).toBeInTheDocument();
  });

  it('redirects the root route to the dashboard', async () => {
    renderApp(['/']);

    expect(await screen.findByRole('heading', { level: 1, name: 'Dashboard' })).toBeInTheDocument();
  });

  it('navigates to the members module from the sidebar', async () => {
    const user = userEvent.setup();
    renderApp();
    await screen.findByRole('heading', { level: 1, name: 'Dashboard' });

    const sidebarNav = screen.getByRole('navigation', { name: 'Admin sections' });
    await user.click(screen.getByRole('link', { name: 'Members' }));

    expect(await screen.findByRole('heading', { level: 1, name: 'Members' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Members' })).toHaveAttribute('aria-current', 'page');
    await waitFor(() => expect(document.title).toBe('Members | Jai Hanuman Fitness Admin'));
    expect(sidebarNav).toBeInTheDocument();
  });

  it('toggles the mobile sidebar with an accessible expanded state', async () => {
    const user = userEvent.setup();
    renderApp();
    await screen.findByRole('heading', { level: 1, name: 'Dashboard' });

    const menuButton = screen.getByRole('button', { name: 'Menu' });
    expect(menuButton).toHaveAttribute('aria-expanded', 'false');

    await user.click(menuButton);
    expect(screen.getByRole('button', { name: 'Close', expanded: true })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Close navigation' })).toBeInTheDocument();

    await user.keyboard('{Escape}');
    expect(screen.getByRole('button', { name: 'Menu' })).toHaveAttribute('aria-expanded', 'false');
  });

  it('shows the not-found state for unknown admin routes', async () => {
    renderApp(['/not-a-module']);

    expect(
      await screen.findByRole('heading', { level: 1, name: /no admin module at this address/i }),
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Back to dashboard' })).toHaveAttribute(
      'href',
      '/dashboard',
    );
  });
});
