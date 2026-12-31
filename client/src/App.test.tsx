import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import App from './App';
import { authApi } from './lib/auth';

function renderApp(initialEntries: string[] = ['/']) {
  return render(
    <MemoryRouter initialEntries={initialEntries}>
      <App auth={authApi} restoreOnMount={false} />
    </MemoryRouter>,
  );
}

describe('public application shell', () => {
  it('renders the home page inside semantic landmarks', async () => {
    renderApp();

    expect(
      await screen.findByRole('heading', { level: 1, name: /strength is built/i }),
    ).toBeInTheDocument();
    expect(screen.getByRole('banner')).toBeInTheDocument();
    expect(screen.getByRole('navigation', { name: 'Primary' })).toBeInTheDocument();
    expect(screen.getByRole('main')).toHaveAttribute('id', 'main-content');
    expect(screen.getByRole('contentinfo')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Skip to main content' })).toHaveAttribute(
      'href',
      '#main-content',
    );
  });

  it('navigates between public pages through the primary navigation', async () => {
    const user = userEvent.setup();
    renderApp();
    await screen.findByRole('heading', { level: 1 });

    const primaryNav = screen.getByRole('navigation', { name: 'Primary' });
    await user.click(within(primaryNav).getByRole('link', { name: 'About' }));

    expect(
      await screen.findByRole('heading', { level: 1, name: /about jai hanuman fitness/i }),
    ).toBeInTheDocument();
    expect(within(primaryNav).getByRole('link', { name: 'About' })).toHaveAttribute(
      'aria-current',
      'page',
    );
  });

  it('toggles the mobile navigation with an accessible expanded state', async () => {
    const user = userEvent.setup();
    renderApp();
    await screen.findByRole('heading', { level: 1 });

    const menuButton = screen.getByRole('button', { name: 'Menu' });
    expect(menuButton).toHaveAttribute('aria-expanded', 'false');

    await user.click(menuButton);
    expect(screen.getByRole('button', { name: 'Close' })).toHaveAttribute('aria-expanded', 'true');

    await user.keyboard('{Escape}');
    expect(screen.getByRole('button', { name: 'Menu' })).toHaveAttribute('aria-expanded', 'false');
  });

  it('shows the not-found state for unknown routes', async () => {
    renderApp(['/does-not-exist']);

    expect(
      await screen.findByRole('heading', { level: 1, name: /isn't in the program/i }),
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Back to home' })).toHaveAttribute('href', '/');
  });

  it('updates the document title for the active page', async () => {
    renderApp(['/membership']);
    await screen.findByRole('heading', { level: 1, name: /membership plans/i });

    await waitFor(() => expect(document.title).toBe('Membership | Jai Hanuman Fitness'));
  });
});
