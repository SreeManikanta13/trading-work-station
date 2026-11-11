/** Props every panel body receives. The symbol comes from the panel's cluster. */
export interface PanelProps {
  symbol: string;
  /** Sets the symbol of the panel's cluster (and therefore every panel in it). */
  onSymbolSelect: (symbol: string) => void;
}
