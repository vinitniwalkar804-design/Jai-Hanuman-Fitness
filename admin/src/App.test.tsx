import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import App from './App';

describe('App', () => {
  it('renders the admin application name as the page heading', () => {
    render(<App />);

    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(
      /jai hanuman fitness admin/i,
    );
  });

  it('states that business features are not implemented yet', () => {
    render(<App />);

    expect(screen.getByText(/business features are not implemented/i)).toBeInTheDocument();
  });
});
