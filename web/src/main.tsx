import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import { App } from './App';
import { FiletOrganisation } from './organisation';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <FiletOrganisation />
    <App />
  </StrictMode>,
);
