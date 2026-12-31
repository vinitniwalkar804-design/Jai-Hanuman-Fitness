import { render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ErrorBoundary } from './ErrorBoundary';
import { ErrorState } from './ui/ErrorState';
import { LoadingState } from './ui/LoadingState';

function BrokenView(): never {
  throw new Error('Test failure');
}

describe('ErrorBoundary', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('renders an accessible error state instead of a blank screen', () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);

    render(
      <ErrorBoundary>
        <BrokenView />
      </ErrorBoundary>,
    );

    expect(screen.getByRole('alert')).toHaveTextContent(/something went wrong/i);
    expect(screen.getByRole('button', { name: 'Reload page' })).toBeInTheDocument();
  });
});

describe('state components', () => {
  it('announces loading through a status role', () => {
    render(<LoadingState label="Loading page" />);

    expect(screen.getByRole('status')).toHaveTextContent('Loading page');
  });

  it('renders an error message without an action when none is provided', () => {
    render(<ErrorState title="Unavailable" message="Try again later." />);

    expect(screen.getByRole('alert')).toHaveTextContent('Unavailable');
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });
});
