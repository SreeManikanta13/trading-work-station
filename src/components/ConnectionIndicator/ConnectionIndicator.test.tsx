import { render, screen } from '@testing-library/react';
import { useMarketDataStore } from '../../market/store';
import { ConnectionIndicator } from './ConnectionIndicator';

const setConnection = (status: 'connecting' | 'open' | 'reconnecting', attempt: number) => {
  useMarketDataStore.setState({ connection: { status, host: 'wss://stream.binance.com:9443', streamCount: 4, attempt } });
};

describe('ConnectionIndicator', () => {
  it('shows connected with host and stream count', () => {
    setConnection('open', 0);
    render(<ConnectionIndicator />);
    expect(screen.getByText('Connected · stream.binance.com · 4 streams')).toBeInTheDocument();
  });

  it('shows the attempt count while the first connection is being retried', () => {
    setConnection('connecting', 2);
    render(<ConnectionIndicator />);
    expect(screen.getByText('Connecting (attempt 2) · stream.binance.com')).toBeInTheDocument();
  });

  it('says the stream cannot be reached after repeated failures', () => {
    setConnection('connecting', 3);
    render(<ConnectionIndicator />);
    expect(screen.getByText("Can't reach stream.binance.com — retrying (attempt 3)")).toBeInTheDocument();
  });
});
