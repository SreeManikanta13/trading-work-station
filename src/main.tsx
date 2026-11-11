import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { startCrossWindowSync } from './workspace/store';
import './styles/global.css';

const rootElement = document.getElementById('root');
if (!rootElement) {
  throw new Error('Root element #root not found');
}

startCrossWindowSync();

createRoot(rootElement).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
