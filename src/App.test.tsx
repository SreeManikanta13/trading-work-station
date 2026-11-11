import { render, screen } from '@testing-library/react';
import { App } from './App';

describe('App', () => {
  it('renders the application shell', () => {
    render(<App />);

    expect(screen.getByRole('banner')).toHaveTextContent('Market Workstation');
    expect(screen.getByRole('main')).toHaveTextContent('Workspace is empty');
    expect(screen.getByRole('contentinfo')).toHaveTextContent('Not connected');
  });

  it('shows a UTC clock in the status bar', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-01-02T09:30:15Z'));

    render(<App />);
    expect(screen.getByText('09:30:15 UTC')).toBeInTheDocument();

    vi.useRealTimers();
  });
});
