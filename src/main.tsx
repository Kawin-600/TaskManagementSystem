import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import DraftsPage from './pages/DraftsPage';
import './index.css';

const rootEl = document.getElementById('root');
if (rootEl) {
  createRoot(rootEl).render(
    <StrictMode>
      {location.pathname==='/drafts'?<DraftsPage/>:<App />}
    </StrictMode>,
  );
}
