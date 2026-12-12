import {StrictMode} from 'react';
import {createRoot} from 'react-dom/client';
import {BrowserRouter} from 'react-router-dom';
import App from './App.tsx';
import './index.css';
import { installSessionFetchInterceptor } from './lib/sessionTimeout';
import { initCustomDomainContext } from './lib/subdomain';

installSessionFetchInterceptor();

// Resolve the tenant for custom (masked) domains before the first render so
// routing (`/` → public portal) and API calls see the right tenant.
initCustomDomainContext().finally(() => {
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <BrowserRouter>
        <App />
      </BrowserRouter>
    </StrictMode>,
  );
});
