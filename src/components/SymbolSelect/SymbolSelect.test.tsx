import { render, screen } from '@testing-library/react';
import { SymbolSelect } from './SymbolSelect';

describe('SymbolSelect', () => {
  it('shows a symbol outside the standard list instead of a different one', () => {
    render(<SymbolSelect value="LTCUSDT" label="Symbol" onChange={() => undefined} />);
    expect(screen.getByRole('combobox', { name: 'Symbol' })).toHaveDisplayValue('LTCUSDT');
  });

  it('does not duplicate standard symbols', () => {
    render(<SymbolSelect value="BTCUSDT" label="Symbol" onChange={() => undefined} />);
    expect(screen.getAllByRole('option', { name: 'BTCUSDT' })).toHaveLength(1);
  });
});
